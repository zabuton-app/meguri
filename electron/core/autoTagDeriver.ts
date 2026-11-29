// Where the auto-tagging engine is evaluated. The database side (autoTag.ts)
// only knows the DeriveAutoTags shape; the app hands it the worker-backed one,
// so a rule that never finishes costs a killed thread instead of a frozen app.
import { Worker } from "node:worker_threads";
import {
  AUTO_TAG_ENGINES_HELD,
  type AutoTagWorkerReply,
  type AutoTagWorkerRequest,
} from "./autoTagChunk.js";
import { scopedLog } from "./logger.js";
import {
  AUTO_TAG_CHUNK_TIMEOUT_MS,
  compileEngine,
  ruleBehaviorKey,
  tagsForName,
  type FolderRule,
  type KeywordEntry,
  type TagRule,
} from "../../shared/autoTag.js";

const log = scopedLog("autoTag");

export interface AutoTagEngine {
  rules: readonly TagRule[];
  keywords: readonly KeywordEntry[];
  /**
   * Not for the worker: a folder rule compares paths, which cannot hang, so
   * the caller adds its tags itself (see applyAutoTags).
   */
  folders?: readonly FolderRule[];
  /**
   * Every rule or none: once one of its rules is left out (it did not finish),
   * a request fails with AutoTagRuleDroppedError instead of going on without
   * it. For rules whose silence would be taken for an answer, such as the
   * scan exclusions, where no match lets a file in.
   */
  whole?: boolean;
}

/** Tags for each file name, in the same order. */
export type DeriveAutoTags = (
  engine: AutoTagEngine,
  names: readonly string[],
) => Promise<string[][]>;

/**
 * The worker went silent with no rule to blame — not in a rule (a rule that
 * does not finish is left out, and the rest carry on), so nothing could be
 * done but give up on what was waiting.
 */
export class AutoTagTimeoutError extends Error {
  constructor() {
    super("auto-tagging worker got stuck outside any rule");
    this.name = "AutoTagTimeoutError";
  }
}

/** A rule of a `whole` engine was left out, so the request was not run. */
export class AutoTagRuleDroppedError extends Error {
  constructor() {
    super("a rule did not finish and was left out");
    this.name = "AutoTagRuleDroppedError";
  }
}

/** The worker could not run, so nothing was evaluated. */
export class AutoTagUnavailableError extends Error {
  constructor(cause: unknown) {
    super("auto-tagging worker is unavailable", { cause });
    this.name = "AutoTagUnavailableError";
  }
}

/** Evaluate on the calling thread. Nothing can interrupt it — tests only. */
export const deriveAutoTagsInProcess: DeriveAutoTags = (engine, names) => {
  const compiled = compileEngine(engine);
  return Promise.resolve(names.map((name) => tagsForName(compiled, name)));
};

// How long the worker may be silent (shared with the screen's rule worker).
export { AUTO_TAG_CHUNK_TIMEOUT_MS };

interface Pending {
  engine: AutoTagEngine;
  names: readonly string[];
  resolve: (tags: string[][]) => void;
  reject: (err: Error) => void;
  /** The rules sent with it — what the worker names, by position, as it goes. */
  sent: readonly TagRule[];
  /** Sent again once on "unknownEngine"; a second is a fault, not a race. */
  resent: boolean;
}

/**
 * The version an engine object goes by, with this many rules left out.
 * Engines are not changed in place — a new configuration is a new object — so
 * a pass's chunks, which share one, share a version; and since `dropped` only
 * grows, its size tells whether the rules sent are still the ones to send.
 */
interface EngineVersion {
  dropped: number;
  version: number;
  rules: readonly TagRule[];
}

export class AutoTagWorkerClient {
  private worker: Worker | null = null;
  private disposed = false;
  private seq = 0;
  private readonly pending = new Map<number, Pending>();
  /**
   * Watches the worker, not each request: it runs the requests one after
   * another, and each rule it starts says so. Time a request waits behind
   * others is not counted against it; only a worker that has said nothing
   * for the whole budget is stuck.
   */
  private watchdog: NodeJS.Timeout | null = null;
  /**
   * The request and the rule the worker last said it was on — null for the
   * keywords, which are nobody's fault.
   */
  private running: { id: number; at: number | null } | null = null;
  /**
   * Rules given up on, by what they do (ruleBehaviorKey), with their names.
   * Left out of every later request for the life of the app, so a rule that
   * hangs costs the budget once, not every chunk of every scan.
   */
  private readonly dropped = new Map<string, string>();
  private engineSeq = 0;
  private readonly engineVersions = new WeakMap<AutoTagEngine, EngineVersion>();
  /**
   * The versions the current worker holds, oldest first — counted as the
   * worker counts them (AUTO_TAG_ENGINES_HELD), so an engine is sent exactly
   * when the worker would not have it. A new worker holds none.
   */
  private workerHolds: number[] = [];

  constructor(
    private readonly workerPath: string,
    private readonly timeoutMs = AUTO_TAG_CHUNK_TIMEOUT_MS,
  ) {}

  /**
   * Bound, so it can be handed around as a plain DeriveAutoTags.
   *
   * A rule that does not finish on some name within the budget is left out —
   * the request, and every other waiting, is run again without it on a new
   * worker — so it costs that rule's tags and nothing else.
   *
   * Fails closed: when the worker cannot answer, nothing is evaluated here in
   * its place. Running an arbitrary regular expression on the main thread is
   * the one thing this class exists to prevent, and a worker that will not
   * load is exactly when nobody would notice it happening.
   */
  readonly derive: DeriveAutoTags = async (engine, names) => {
    if (names.length === 0) return [];
    if (this.disposed) throw new AutoTagUnavailableError("disposed");
    try {
      return await this.request(engine, names);
    } catch (err) {
      if (
        err instanceof AutoTagTimeoutError ||
        err instanceof AutoTagRuleDroppedError
      )
        throw err;
      log.warn("auto-tag worker failed:", err);
      throw new AutoTagUnavailableError(err);
    }
  };

  /** Names of the rules left out so far (for tests). */
  droppedRules(): string[] {
    return [...this.dropped.values()];
  }

  private request(
    engine: AutoTagEngine,
    names: readonly string[],
  ): Promise<string[][]> {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, {
        engine,
        names,
        resolve,
        reject,
        sent: [],
        resent: false,
      });
      this.send(id);
    });
  }

  /** Posts request `id` to the worker, without the rules given up on. */
  private send(id: number): void {
    const p = this.pending.get(id);
    if (!p) return;
    const { version, rules } = this.versionOf(p.engine);
    if (p.engine.whole && rules.length < p.engine.rules.length) {
      this.pending.delete(id);
      p.reject(new AutoTagRuleDroppedError());
      return;
    }
    let worker: Worker;
    try {
      worker = this.ensureWorker();
    } catch (err) {
      this.pending.delete(id);
      p.reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    p.sent = rules;
    if (!this.watchdog) this.arm();
    // Posts arrive in order, so the engine is held by the time its chunk is
    // read.
    if (!this.workerHolds.includes(version)) {
      worker.postMessage({
        type: "engine",
        version,
        rules: [...rules],
        keywords: [...p.engine.keywords],
      } satisfies AutoTagWorkerRequest);
      this.workerHolds.push(version);
      if (this.workerHolds.length > AUTO_TAG_ENGINES_HELD) {
        this.workerHolds.shift();
      }
    }
    worker.postMessage({
      type: "derive",
      id,
      version,
      names: [...p.names],
    } satisfies AutoTagWorkerRequest);
  }

  /** The version `engine` goes by now, without the rules given up on. */
  private versionOf(engine: AutoTagEngine): EngineVersion {
    const known = this.engineVersions.get(engine);
    if (known?.dropped === this.dropped.size) return known;
    const rules =
      this.dropped.size === 0
        ? engine.rules
        : engine.rules.filter(
            (rule) => !this.dropped.has(ruleBehaviorKey(rule)),
          );
    const version = {
      dropped: this.dropped.size,
      version: ++this.engineSeq,
      rules,
    };
    this.engineVersions.set(engine, version);
    return version;
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(this.workerPath);
    worker.unref(); // never keep the app alive on its own
    this.workerHolds = [];
    worker.on("message", (reply: AutoTagWorkerReply) => {
      if (worker !== this.worker) return;
      if (reply.type === "start") {
        this.running = { id: reply.id, at: reply.at };
        this.arm();
        return;
      }
      if (reply.type === "unknownEngine") {
        // The two sides counted differently (see the reply): forget what the
        // worker was thought to hold and send again, engine first — once.
        const p = this.pending.get(reply.id);
        if (!p) return;
        this.workerHolds = [];
        if (!p.resent) {
          p.resent = true;
          this.send(reply.id);
          return;
        }
        this.pending.delete(reply.id);
        if (this.pending.size === 0) this.stopWatchdog();
        p.reject(new Error("auto-tag worker does not hold the engine sent"));
        return;
      }
      const p = this.pending.get(reply.id);
      if (this.running?.id === reply.id) this.running = null;
      if (!p) return;
      this.pending.delete(reply.id);
      if (this.pending.size === 0) this.stopWatchdog();
      else this.arm();
      if (reply.type === "done") p.resolve(reply.tags);
      else p.reject(new Error(reply.error));
    });
    // A worker can throw a value that is not an Error.
    worker.on("error", (err: unknown) =>
      this.dropWorker(
        worker,
        err instanceof Error ? err : new Error(String(err)),
      ),
    );
    worker.on("exit", () =>
      this.dropWorker(worker, new Error("auto-tag worker exited")),
    );
    this.worker = worker;
    return worker;
  }

  /**
   * The worker said nothing for the whole budget: it is stuck in the rule it
   * last named. That rule is left out from now on, and everything waiting is
   * sent again to a new worker. With no rule to blame (it never named one),
   * everything waiting fails, as a timeout.
   */
  private stuck(): void {
    this.watchdog = null;
    // The deadline may have passed because this thread was busy, not the
    // worker: let what the worker sent meanwhile be heard first. A message
    // re-arms the watchdog; with nothing left waiting there is nobody to
    // blame either.
    setImmediate(() => {
      if (this.watchdog || this.pending.size === 0) return;
      this.confirmStuck();
    });
  }

  private confirmStuck(): void {
    const worker = this.worker;
    if (!worker) return;
    const at = this.running;
    const rule =
      at && at.at !== null ? this.pending.get(at.id)?.sent[at.at] : undefined;
    if (!rule) {
      this.dropWorker(worker, new AutoTagTimeoutError());
      return;
    }
    const key = ruleBehaviorKey(rule);
    if (!this.dropped.has(key)) {
      this.dropped.set(key, rule.name);
      // The id, and the name escaped and cut short: what a user typed is not
      // let to shape the log.
      log.warn(
        `auto-tagging: rule ${rule.id} ${JSON.stringify(rule.name.slice(0, 64))} left out — it did not finish on a file name within ${this.timeoutMs} ms`,
      );
    }
    this.worker = null;
    this.running = null;
    void worker.terminate();
    for (const id of [...this.pending.keys()]) this.send(id);
  }

  private arm(): void {
    this.stopWatchdog();
    this.watchdog = setTimeout(() => this.stuck(), this.timeoutMs);
  }

  private stopWatchdog(): void {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
  }

  /** Terminate `worker` and fail everything waiting on it. Idempotent. */
  private dropWorker(worker: Worker, reason: Error): void {
    if (this.worker !== worker) return;
    this.worker = null;
    this.running = null;
    this.stopWatchdog();
    void worker.terminate();
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const p of waiting) p.reject(reason);
  }

  dispose(): void {
    this.disposed = true;
    if (this.worker) this.dropWorker(this.worker, new Error("disposed"));
  }
}
