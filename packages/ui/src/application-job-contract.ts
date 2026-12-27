/**
 * Bridge contract for reading an application's job description back after a run has started.
 *
 * The review screen hides the job inputs once a run exists, so this read-only command is how the
 * reviewer consults the job the draft is written for. It carries the job text the application
 * holds and where it came from; a job added from a web page carries the approved address and the
 * copy of the page saved when it was read, so the job stays readable after the page expires
 * (#2592). No path crosses the bridge.
 */

/**
 * - `workspace-file`: the workspace's own job file, for the default application.
 * - `pasted-text`: the text pasted when the application was created.
 * - `local-file`: the file chosen when the application was created, as it reads now.
 * - `url`: an approved job page: its address, and the copy saved when it was read, if any.
 * - `unavailable`: the job text could not be read.
 */
export const applicationJobOrigins = [
  "workspace-file",
  "pasted-text",
  "local-file",
  "url",
  "unavailable",
] as const;
export type ApplicationJobOrigin = (typeof applicationJobOrigins)[number];

export interface ApplicationJobInput {
  readonly workspaceId: string;
  /** The application whose job to read; omitted means the workspace's default application. */
  readonly applicationId?: string;
}

export type JobPageCopySource = "page" | "pasted";

/**
 * Saves a copy of a URL job's page (#2593): read once more from the approved address, or the
 * text the person pasted when the page can no longer be read.
 */
export interface ApplicationJobCopyInput extends ApplicationJobInput {
  readonly text?: string;
}

/**
 * Replaces the application's job: new text, an approved job page address or an attached file,
 * exactly one of them. The file carries its name, type and bytes, never a path.
 */
export interface ApplicationJobReplaceInput extends ApplicationJobInput {
  readonly jobText?: string;
  /** An approved job page address: the person approved fetching it when they gave it. */
  readonly jobUrl?: string;
  readonly jobFile?: ApplicationJobReplaceFile;
}

export interface ApplicationJobReplaceFile {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

/** An earlier copy of a job page, kept when a later read of the page gave different text. */
export interface SavedJobPageCopy {
  readonly text: string;
  readonly savedAt: string;
}

export interface ApplicationJobResult {
  readonly workspaceId: string;
  readonly origin: ApplicationJobOrigin;
  /** The job text; for a URL job the saved copy, null without one or when it could not be read. */
  readonly text: string | null;
  /** True when the text was cut at `maximumApplicationJobTextLength`. */
  readonly truncated: boolean;
  /** The approved job page address, only for a URL job. */
  readonly url: string | null;
  /** When a URL job's copy was saved; null otherwise. */
  readonly savedAt: string | null;
  /** Whether a URL job's copy was read from the page or pasted by the person; null otherwise. */
  readonly copySource: JobPageCopySource | null;
  /** The first copy of a URL job's page, kept when a later read differed; null otherwise. */
  readonly earlier: SavedJobPageCopy | null;
  /**
   * Sentences in the job ad written for AI tools, which the models never read (#3336); absent or
   * empty when it has none. A host that cannot tell leaves it out.
   */
  readonly aiInstructions?: readonly JobAdInstruction[];
}

/** A sentence in a job ad written for AI tools rather than for the candidate. */
export interface JobAdInstruction {
  readonly text: string;
  /** The words or phrases it asks an AI tool to add; empty when it names none. */
  readonly words: readonly string[];
  /** True when the page hid it from its reader. */
  readonly hidden: boolean;
}

/** The longest job text that crosses the bridge, in UTF-16 code units. */
export const maximumApplicationJobTextLength = 200_000;
