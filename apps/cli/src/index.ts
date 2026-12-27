import { type ApplicationIo, safeErrorMessage } from "@draft-loop/application";
import { Command } from "commander";
import packageJson from "../package.json";
import { isEntryPoint } from "./entry-point.js";
import { registerRepositoryFactsCommand } from "./repository-facts-command.js";
import type { ServerDependencies } from "./server-client.js";
import { registerWorkJournalCommands } from "./work-journal-commands.js";

export interface CliDependencies {
  readonly io?: ApplicationIo;
  /** The server commands' HTTP access and environment; replaced in tests. */
  readonly server?: ServerDependencies;
}

/** The commands that work with a Redakloop server and with agents; none opens local storage. */
export function createCli(dependencies: CliDependencies = {}): Command {
  const io = dependencies.io ?? { write: (line: string) => console.log(line) };
  const command = new Command()
    .name("draft-loop")
    .description("Review work notes on a Redakloop server and count a repository's facts")
    .version(packageJson.version)
    .showHelpAfterError();
  registerWorkJournalCommands(command, io, dependencies.server);
  registerRepositoryFactsCommand(command, io);
  return command;
}

export async function runCli(argv: readonly string[] = process.argv): Promise<void> {
  try {
    await createCli().parseAsync(argv);
  } catch (error) {
    console.error(`error: ${safeErrorMessage(error)}`);
    process.exitCode = 1;
  }
}

if (isEntryPoint(import.meta.url, process.argv[1])) {
  await runCli();
}
