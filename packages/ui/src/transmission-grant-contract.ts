/**
 * Whether the person already agreed to send their documents to a model company (#3599). The
 * simple path rebuilds the Career profile on its own only for a company the current grant names;
 * the host reads the grant, and only the companies' names cross the bridge.
 */

export interface TransmissionGrantInput {
  readonly workspaceId: string;
}

export interface TransmissionGrantResult {
  /** The companies the current grant names; empty when none was given or it was withdrawn. */
  readonly providers: readonly string[];
}
