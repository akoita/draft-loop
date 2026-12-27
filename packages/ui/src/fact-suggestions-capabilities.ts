/**
 * What the profile can do with suggested updates (#3069). A host without them gets no Suggested
 * updates box.
 */
import type {
  FactSuggestionAcceptItem,
  FactSuggestionAcceptResult,
  FactSuggestionListResult,
} from "./fact-suggestions-contract.js";
import type { ProjectNameAnswerResult, ProjectNamesResult } from "./project-names-contract.js";

export interface FactSuggestionCapabilities {
  readonly listFactSuggestions: (
    workspaceId: string,
    profileId: string,
  ) => Promise<FactSuggestionListResult>;
  readonly acceptFactSuggestions: (
    workspaceId: string,
    profileId: string,
    items: readonly FactSuggestionAcceptItem[],
  ) => Promise<FactSuggestionAcceptResult>;
  readonly rejectFactSuggestion: (
    workspaceId: string,
    profileId: string,
    suggestionId: string,
  ) => Promise<void>;
  /** One pass that suggests a name for each unnamed project; absent on a host without it. */
  readonly suggestProjectNames?: (
    workspaceId: string,
    profileId: string,
  ) => Promise<ProjectNamesResult>;
  /** Files the name the person types for one unnamed project; absent on a host without it. */
  readonly answerProjectName?: (
    workspaceId: string,
    profileId: string,
    subjectId: string,
    name: string,
  ) => Promise<ProjectNameAnswerResult>;
}
