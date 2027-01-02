import { useCallback, useEffect, useRef, useState } from "react";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
// Before ./bridge, which replaces window.api: the tests stub it first.
import "@/ipc/client";
import type { FileRow, SearchQuery } from "@/ipc/types";
import { I18nProvider, useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/utils";
import type { HomeQueryId } from "@/home/modules";
import { homeQueryOf } from "@/home/useHomeQuery";
import { resolveStartAt } from "@shared/resume";
import { ALL_ID, HOME_ID } from "@shared/workspaceIds";
import { selectedWorkspace } from "./bridge";
import { PhoneDiscover } from "./discover/PhoneDiscover";
import { PhoneHome } from "./home/PhoneHome";
import { useHostHome } from "./home/useHostHome";
import { visit } from "./home/visit";
import { holdLists, refreshAfterRecords } from "./recording";
import { createPhoneQueryClient } from "./queryClient";
import { PhoneToaster } from "./PhoneToaster";
import { PairPage } from "./PairPage";
import { NotPaired } from "./NotPaired";
import { LibraryPage } from "./LibraryPage";
import type { OpenFile } from "./ResultList";
import { FileView } from "./FileView";
import { AudioBar } from "./player/AudioBar";
import { AudioProvider } from "./player/AudioProvider";
import { RemoteMiniBar } from "./remote/RemoteMiniBar";
import { RemoteProvider } from "./remote/RemoteProvider";
import { useAudioActions } from "./player/audioContext";
import {
  neighborOf,
  rowOf,
  type ResultsHandle,
  type StepDir,
} from "./neighbors";
import { PANEL_SURFACE, PhoneFrame, ScreenPanel } from "./Frame";
import { useHostTheme } from "./theme";
import { useWide } from "./useWide";
import { WorkspaceRail } from "./WorkspaceRail";
import {
  Loading,
  LoadFailed,
  WorkspacePicker,
  entryLabel,
  useEntries,
  usePeerEntries,
} from "./WorkspacePicker";

// An old link has only ?f=, which meant a file of the selected workspace.
function openFromUrl(): OpenFile | null {
  const params = new URLSearchParams(location.search);
  const f = Number(params.get("f"));
  const workspaceId = params.get("w") ?? selectedWorkspace.scope();
  return Number.isInteger(f) && f > 0 && workspaceId
    ? { workspaceId, id: f }
    : null;
}

// The open file's layers. The same elements at either width, with only their
// classes changing, so rotating the tablet does not remount the player.
// The phone page is a browser tab with no title bar to leave room for.
// scroll-pt-14 keeps what focus scrolls into view below FileView's sticky
// top bar (44px) instead of under it.
/* eslint-disable no-restricted-syntax -- see above */
const FILE_SCREEN =
  "fixed inset-0 z-10 overflow-y-auto scroll-pt-14 bg-chrome text-fg";
const FILE_BACKDROP = "fixed inset-0 z-10 bg-black/50";
/* eslint-enable no-restricted-syntax */
const FILE_PANEL = `${PANEL_SURFACE} fixed inset-6 overflow-y-auto scroll-pt-14 text-fg`;

/** What the page keeps in a history entry: the open file ({@link openFromUrl}
 *  reads the URL), a file's menu, the module whose See all is shown, or what
 *  Discovery was opened on. */
type HistoryState = {
  f?: number;
  menu?: true;
  seeAll?: HomeQueryId;
  discover?: Discovery;
} | null;
/** The selected workspace (or Home) it was opened from, and the conditions. */
interface Discovery {
  workspace: string;
  filter: SearchQuery;
}
/** On a view that only the page's own state can show again. */
const onSubview = () => {
  const entry = history.state as HistoryState;
  return !!(entry?.seeAll || entry?.discover);
};

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

// workspaces_list is not bound to the workspace, so the host never answers
// 404 for it: a workspace that is no longer shared is just missing here.
// Runs whichever view is shown.
function Library({
  workspace,
  onSwitch,
  onSelect,
}: {
  workspace: string;
  onSwitch: () => void;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const wide = useWide();
  const { open: openAudio } = useAudioActions();
  // `at`, in seconds, is where Discovery's feed had its video, to carry on from.
  const [openId, setOpenId] = useState<(OpenFile & { at?: number }) | null>(
    openFromUrl,
  );
  // The open file's result row, for its thumbnail while it loads. Set when the
  // list or a step opens it; a file opened by a link has none.
  const [openRow, setOpenRow] = useState<FileRow | null>(null);
  const row =
    openRow &&
    openId &&
    openRow.workspaceId === openId.workspaceId &&
    openRow.id === openId.id
      ? openRow
      : undefined;
  // The video a step from the OS media controls opened while playing, which
  // carries on playing.
  const [playOnOpen, setPlayOnOpen] = useState<OpenFile | null>(null);
  // The module of Home whose files fill the library, in Home's place.
  const [seeAll, setSeeAll] = useState<HomeQueryId | null>(null);
  // Discovery, over the library or Home; a file opened from it lies over it.
  const [discovery, setDiscovery] = useState<Discovery | null>(null);
  const q = useEntries();
  const peers = usePeerEntries().data;
  // The host's entries, then the other PCs'.
  const entries = q.data && [
    ...q.data,
    ...(peers ?? []).flatMap((p) => p.entries),
  ];
  const current = entries?.find((w) => w.id === workspace);
  // The PC the selected entry is on, when it is not the host's own.
  const peer = peers?.find((p) =>
    p.entries.some((w) => w.id === workspace),
  )?.peer;
  // The open file's own workspace: under All, or for a link or a history
  // entry from another workspace, it is not the selected one.
  const fileWorkspace = openId
    ? entries?.find((w) => w.id === openId.workspaceId)
    : current;

  // Home is listed once its settings are here.
  const hostHome = useHostHome();
  const homeUnknown = workspace === HOME_ID && !hostHome.data;
  useEffect(() => {
    if (q.data && !current && !homeUnknown) onSwitch();
  }, [q.data, current, homeUnknown, onSwitch]);

  const all =
    seeAll && homeQueryOf(seeAll, hostHome.data?.collections ?? [], t);
  const preset =
    all && all.filter
      ? {
          title: all.title,
          query: all.filter,
        }
      : undefined;
  // A smart collection can leave Home on the desktop while its See all is shown
  // here. Home takes its place, and the entry goes once nothing lies over it: a
  // Back from there would change nothing.
  const gone = seeAll !== null && hostHome.data !== undefined && !preset;
  useEffect(() => {
    if (
      gone &&
      !openId &&
      !discovery &&
      (history.state as HistoryState)?.seeAll
    )
      history.back();
  }, [gone, openId, discovery]);

  // The phone's back button returns from a file to the grid.
  useEffect(() => {
    const onPop = () => {
      setPlayOnOpen(null);
      const file = openFromUrl();
      setOpenId(file);
      const entry = history.state as HistoryState;
      // A file and a menu lie over whichever of these is shown, and Discovery
      // over the others. Forward can reach one from another workspace, which
      // has none.
      if (file || entry?.menu) return;
      const discover = entry?.discover;
      setDiscovery(
        discover?.workspace === selectedWorkspace.get() ? discover : null,
      );
      if (!discover)
        setSeeAll(
          selectedWorkspace.get() === HOME_ID ? (entry?.seeAll ?? null) : null,
        );
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Read again as a file closes: what was opened here or on the desktop moves
  // on.
  const queryClient = useQueryClient();
  const wasOpen = useRef(false);
  useEffect(() => {
    const open = openId !== null;
    holdLists(open);
    if (wasOpen.current && !open)
      void refreshAfterRecords(queryClient).then((refreshed) => {
        if (refreshed && workspace === HOME_ID)
          void queryClient.invalidateQueries({
            queryKey: ["files_search", HOME_ID],
            // The others are being read already.
            predicate: (query) => !query.state.isInvalidated,
          });
      });
    wasOpen.current = open;
    return () => holdLists(false);
  }, [openId, workspace, queryClient]);

  const resultsRef = useRef<ResultsHandle | null>(null);
  // The file screen's scroller: the screen on the phone, the dialog on the tablet.
  const scrollerRef = useRef<HTMLDivElement>(null);
  // One step at a time, whether from a swipe or a key.
  const stepping = useRef(false);
  // The open file as of the last commit, to see a step was not overtaken.
  const openRef = useRef(openId);
  useEffect(() => {
    openRef.current = openId;
  });

  // On until the host says otherwise, as on the desktop: a file played from the
  // start loses where it was left.
  const resumePlayback = hostHome.data?.resumePlayback ?? true;
  // Where audio starts, which plays before its file view has loaded it.
  const startOf = useCallback(
    (file: FileRow | null) =>
      resolveStartAt({
        explicit: null,
        resume: file?.resumePosition,
        enabled: resumePlayback,
      }).startAt,
    [resumePlayback],
  );

  // `origin` is the file a swipe started on: the slide before the step gives
  // a key, back or popstate time to open another, and stepping then would
  // skip past it. Without `play`, audio plays and a video waits, as when the
  // list opens them.
  const step = useCallback(
    async (dir: StepDir, origin?: OpenFile, play?: boolean) => {
      const from = openRef.current;
      const results = resultsRef.current;
      if (!from || !results || stepping.current) return false;
      if (
        origin &&
        (origin.workspaceId !== from.workspaceId || origin.id !== from.id)
      )
        return false;
      stepping.current = true;
      try {
        let next = neighborOf(results.files, from, dir, results.hasMore);
        if (next === "more") {
          const files = await results.loadMore();
          // Closed or changed while the page loaded.
          if (openRef.current !== from) return false;
          // Without hasMore, so a page that added nothing ends the step.
          next = neighborOf(files, from, dir, false);
        }
        if (!next || next === "more") return false;
        // Replaced, not pushed, and with the same kind of state: back() tells a
        // file opened from the list ({ f }) from one opened by a link (null).
        const fromList = (history.state as { f?: number } | null)?.f;
        history.replaceState(
          fromList ? { f: next.id } : null,
          "",
          `?w=${encodeURIComponent(next.workspaceId)}&f=${next.id}`,
        );
        const opened = { workspaceId: next.workspaceId, id: next.id };
        setOpenId(opened);
        setOpenRow(next);
        setPlayOnOpen(play ? opened : null);
        if (next.kind === "audio") openAudio(next, play, startOf(next));
        // Now, not after the commit: a held key's next press may come first.
        openRef.current = opened;
        if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
        return true;
      } finally {
        stepping.current = false;
      }
    },
    [openAudio, startOf],
  );

  // What a swipe would bring in: read when a gesture starts, never in render.
  const peek = useCallback((dir: StepDir) => {
    const from = openRef.current;
    const results = resultsRef.current;
    if (!from || !results) return null;
    return neighborOf(results.files, from, dir, results.hasMore);
  }, []);

  const openFromList = useCallback(
    (file: OpenFile) => {
      const opened = rowOf(resultsRef.current?.files ?? [], file);
      setPlayOnOpen(null);
      setOpenId(file);
      setOpenRow(opened);
      // Here, inside the tap, rather than once the file view has loaded it.
      if (opened?.kind === "audio") openAudio(opened, true, startOf(opened));
    },
    [openAudio, startOf],
  );

  const openFromHome = (file: FileRow, files: FileRow[]) => {
    // As they are now: a step keeps to what was on screen, whatever the module
    // lists by then.
    resultsRef.current = {
      files,
      hasMore: false,
      loadMore: () => Promise.resolve(files),
    };
    history.pushState(
      { f: file.id },
      "",
      `?w=${encodeURIComponent(file.workspaceId)}&f=${file.id}`,
    );
    openFromList(file);
  };

  const openSeeAll = (query: HomeQueryId) => {
    history.pushState({ seeAll: query }, "");
    setSeeAll(query);
  };

  const openDiscovery = (query: SearchQuery) => {
    // Discovery has an order of its own.
    const filter = { ...query };
    delete filter.sort;
    delete filter.sortDir;
    const opened = { workspace, filter };
    history.pushState({ discover: opened }, "");
    setDiscovery(opened);
  };

  // Not through resultsRef: the library under Discovery keeps its own rows
  // there. So a swipe does not step from the file, and back is to its place.
  const openFromDiscovery = (file: FileRow, at?: number) => {
    const opened = { workspaceId: file.workspaceId, id: file.id, at };
    history.pushState(
      { f: file.id },
      "",
      `?w=${encodeURIComponent(file.workspaceId)}&f=${file.id}`,
    );
    setPlayOnOpen(opened);
    setOpenId(opened);
    setOpenRow(file);
    if (file.kind === "audio") openAudio(file, true, startOf(file));
  };
  const closeDiscovery = useCallback(() => history.back(), []);

  const openPlaying = useCallback((file: FileRow) => {
    const { workspaceId, id } = file;
    history.pushState(
      { f: id },
      "",
      `?w=${encodeURIComponent(workspaceId)}&f=${id}`,
    );
    setPlayOnOpen(null);
    setOpenId({ workspaceId, id });
    setOpenRow(file);
  }, []);

  const back = useCallback(() => {
    // Opened by a link, so there is no grid entry to go back to.
    if ((history.state as { f?: number } | null)?.f) history.back();
    else {
      history.replaceState(null, "", location.pathname);
      setOpenId(null);
    }
  }, []);

  // On the tablet the file is a dialog over the library, so Escape closes it
  // like the desktop's file details.
  const overlay = wide && openId !== null;
  const canStep = discovery === null;
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => {
      // A sheet open over the file uses the Escape that closes it.
      if (e.key === "Escape" && !e.repeat && !e.defaultPrevented) back();
      else if (
        canStep &&
        (e.key === "ArrowRight" || e.key === "ArrowLeft") &&
        // Held down steps on, one file at a time. Not a key a control (the
        // seek bar) already used, nor Alt+Left, the browser's back.
        !e.defaultPrevented &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !isTyping(e.target) &&
        // The scene strip's own buttons scroll it with the arrows.
        !(e.target as Element | null)?.closest?.("[data-no-swipe]")
      )
        void step(e.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay, back, step, canStep]);

  const homeScrollTop = useRef(0);

  // A failed recheck (on return to the page) keeps what is on screen.
  const failed =
    q.isError && !q.data
      ? q
      : homeUnknown && hostHome.isError
        ? hostHome
        : null;
  if (failed)
    return (
      <ScreenPanel>
        <LoadFailed onRetry={() => void failed.refetch()} />
      </ScreenPanel>
    );
  if (!current)
    return (
      <ScreenPanel>
        <Loading />
      </ScreenPanel>
    );
  // The open file has the controls, as on the desktop.
  const nowPlaying = openId === null && (
    <>
      <RemoteMiniBar />
      <AudioBar wide={wide} onOpen={openPlaying} />
    </>
  );
  // Home's See all is the library its searches go to.
  const library =
    (workspace === HOME_ID &&
      entries?.find((w) => w.id === selectedWorkspace.scope())) ||
    current;
  const switchWorkspace = (entries?.length ?? 0) > 1 ? onSwitch : undefined;
  return (
    <>
      {/* Kept mounted and laid out under the file, so the search and the
          results' scroll position survive: a display: none scroll container
          loses its position. Inert so focus and screen readers stay in the
          file. */}
      <div
        data-library
        // Passes the page's height down to the frame (see PhoneFrame).
        // Hidden under the phone's file screen, whose background (the frame's)
        // a theme may clear. visibility keeps the scroll position.
        className={cn("h-full", openId !== null && !wide && "invisible")}
        inert={openId !== null || discovery !== null}
        aria-hidden={openId !== null || discovery !== null || undefined}
      >
        {/* The rail stays out of the keyed page, so a switch keeps its
            scroll position. */}
        <PhoneFrame row={wide}>
          {wide && (
            <WorkspaceRail
              workspaces={q.data ?? []}
              peers={peers?.map((p) => p.peer) ?? []}
              current={workspace}
              onSelect={(id) => {
                setSeeAll(null);
                onSelect(id);
              }}
            />
          )}
          {workspace === HOME_ID && !preset && hostHome.data ? (
            <PhoneHome
              home={hostHome.data}
              onOpen={openFromHome}
              onSeeAll={openSeeAll}
              onDiscover={() => openDiscovery({})}
              nowPlaying={nowPlaying}
              onSwitchWorkspace={switchWorkspace}
              scrollTop={homeScrollTop}
            />
          ) : (
            <LibraryPage
              key={seeAll ?? workspace}
              workspaceId={library.id}
              label={
                library.id === ALL_ID ? t("workspace.all") : entryLabel(library)
              }
              preset={preset}
              peer={peer}
              onOpen={openFromList}
              onDiscover={openDiscovery}
              resultsRef={resultsRef}
              nowPlaying={nowPlaying}
              onSwitchWorkspace={switchWorkspace}
            />
          )}
        </PhoneFrame>
      </div>
      {discovery && (
        <PhoneDiscover
          workspaceId={library.id}
          filter={discovery.filter}
          covered={openId !== null}
          onOpen={openFromDiscovery}
          onClose={closeDiscovery}
        />
      )}
      {openId !== null && (
        // A tap on the dimmed library closes the file, as on the desktop.
        <div
          ref={wide ? undefined : scrollerRef}
          className={wide ? FILE_BACKDROP : FILE_SCREEN}
          onClick={(e) => {
            if (wide && e.target === e.currentTarget) back();
          }}
        >
          <div
            ref={wide ? scrollerRef : undefined}
            data-panel={wide || undefined}
            data-slot={wide ? "modal-panel" : undefined}
            // On the phone, passes the screen's background to the file's top bar.
            className={wide ? FILE_PANEL : "bg-inherit"}
          >
            <FileView
              // A fresh player for each file a step opens.
              key={`${openId.workspaceId}:${openId.id}`}
              workspaceId={openId.workspaceId}
              fileId={openId.id}
              onBack={back}
              label={entryLabel(fileWorkspace ?? current)}
              onStep={canStep ? step : undefined}
              row={row}
              peek={peek}
              autoPlay={playOnOpen === openId}
              startAt={openId.at}
              resume={resumePlayback}
            />
          </div>
        </div>
      )}
    </>
  );
}

// The first screen of a visit: whether the desktop starts on Home decides what
// it opens. Without an answer it opens what it would have.
function StartScreen({ onDecided }: { onDecided: (home: boolean) => void }) {
  const { data, failureCount } = useHostHome();
  const home = data
    ? data.show && data.startOnHome
    : failureCount > 0
      ? false
      : null;
  useEffect(() => {
    if (home !== null) onDecided(home);
  }, [home, onDecided]);
  return (
    <ScreenPanel>
      <Loading />
    </ScreenPanel>
  );
}

// Under the providers, since the query needs the client.
function HostTheme({ enabled }: { enabled: boolean }) {
  useHostTheme(enabled);
  return null;
}

export function App() {
  // A tab loaded again on a See all or Discovery shows what was under it, so
  // its entry is that one's.
  useEffect(() => {
    if (onSubview()) history.replaceState(null, "", location.pathname);
  }, []);

  const [pairing, setPairing] = useState(location.pathname === "/pair");
  const [notPaired, setNotPaired] = useState(false);
  const [workspace, setWorkspace] = useState(selectedWorkspace.get());
  const wide = useWide();

  const choose = useCallback((id: string | null) => {
    // A file id means nothing in another workspace. Not when there was none
    // before: a link opened on a fresh phone picks its workspace first. Nor
    // does a See all or Discovery, which back from a file would bring up again.
    if (selectedWorkspace.get() && (location.search || onSubview()))
      history.replaceState(null, "", location.pathname);
    selectedWorkspace.set(id);
    setWorkspace(id);
  }, []);

  // A link is to its file, not to Home.
  const [starting, setStarting] = useState(
    () => visit.isNew() && !openFromUrl(),
  );
  useEffect(() => {
    if (!starting) visit.begin();
  }, [starting]);
  const startOn = useCallback(
    (home: boolean) => {
      if (home) choose(HOME_ID);
      setStarting(false);
    },
    [choose],
  );

  const [queryClient] = useState(() =>
    createPhoneQueryClient(() => setNotPaired(true)),
  );

  // Thumbnails, frames and media are loaded by the browser itself, so a 401
  // there (the phone was revoked) never reaches the query cache. On such a
  // failure, ask the host again through a call that does: its 401 switches to
  // the not-paired screen. Simultaneous failures share one request.
  useEffect(() => {
    if (pairing || notPaired) return;
    const onError = (e: Event) => {
      const el = e.target;
      if (
        !(el instanceof HTMLImageElement) &&
        !(el instanceof HTMLMediaElement)
      )
        return;
      const src = el.currentSrc || el.src;
      if (!src || !new URL(src, location.href).pathname.startsWith("/ws/"))
        return;
      void queryClient.refetchQueries({ queryKey: ["workspaces_list"] });
    };
    // Capture: error events do not bubble.
    document.addEventListener("error", onError, true);
    return () => document.removeEventListener("error", onError, true);
  }, [pairing, notPaired, queryClient]);

  let view;
  if (pairing) {
    view = (
      <PairPage
        onPaired={() => {
          setPairing(false);
          setNotPaired(false);
          void queryClient.resetQueries();
        }}
      />
    );
  } else if (notPaired) view = <NotPaired />;
  else
    // Around the picker too, so audio plays on while another workspace is
    // chosen, but not the screens above: losing the pairing stops it.
    view = (
      <AudioProvider>
        <RemoteProvider>
          {starting ? (
            <StartScreen onDecided={startOn} />
          ) : workspace ? (
            <Library
              workspace={workspace}
              onSwitch={() => choose(null)}
              onSelect={choose}
            />
          ) : (
            <WorkspacePicker onSelect={choose} pickFirst={wide} />
          )}
        </RemoteProvider>
      </AudioProvider>
    );

  return (
    <QueryClientProvider client={queryClient}>
      <HostTheme enabled={!pairing && !notPaired} />
      <I18nProvider>
        {view}
        <PhoneToaster />
      </I18nProvider>
    </QueryClientProvider>
  );
}
