// Every command there is (#745): the built-in ones, then the user's own from
// commands.json, read again whenever the file changes. A job keeps the
// definition it was queued with, so an edit applies to the next run.
import type { Command, CommandsState } from "../../../shared/commands.js";
import { BUILTIN_COMMANDS } from "./builtins.js";
import {
  readUserCommands,
  watchUserCommands,
  type ParseOptions,
  type UserCommands,
} from "./userCommands.js";

export class CommandRegistry {
  private user: UserCommands;

  constructor(
    /** <userData>/commands.json. */
    readonly file: string,
    private readonly options: ParseOptions,
    private readonly builtIns: readonly Command[] = BUILTIN_COMMANDS,
  ) {
    this.user = readUserCommands(file, options);
  }

  /** The command with this id, built-in or the user's, or undefined. */
  get(id: string): Command | undefined {
    return (
      this.builtIns.find((command) => command.id === id) ??
      this.user.commands.find((command) => command.id === id)
    );
  }

  /** What the renderer is told: the commands' names and kinds, not what
   *  they run, and what is wrong with the file. */
  state(): CommandsState {
    const info = (command: Command, builtIn: boolean) => ({
      id: command.id,
      name: command.name,
      kinds: command.kinds,
      builtIn,
    });
    return {
      commands: [
        ...this.builtIns.map((command) => info(command, true)),
        ...this.user.commands.map((command) => info(command, false)),
      ],
      file: this.file,
      problems: this.user.problems,
    };
  }

  reload(): void {
    this.user = readUserCommands(this.file, this.options);
  }

  /** Reloads the file whenever it changes and calls `onChange` after.
   *  Returns a function that stops watching. */
  watch(onChange: () => void): () => void {
    return watchUserCommands(this.file, () => {
      this.reload();
      onChange();
    });
  }
}
