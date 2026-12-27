import type {
  FactSuggestionChange,
  FactSuggestionOriginKind,
  FactSuggestionSpeaker,
  FactSuggestionStatus,
} from "@draft-loop/domain/fact-suggestion";

export interface FactSuggestionView {
  readonly id: string;
  readonly profileId: string;
  readonly change: FactSuggestionChange;
  readonly target?: { readonly factId: string; readonly factKey: string } | undefined;
  readonly quote: string;
  readonly speaker: FactSuggestionSpeaker;
  readonly origin: {
    readonly kind: FactSuggestionOriginKind;
    readonly applicationId?: string | undefined;
    readonly round?: number | undefined;
  };
  readonly status: FactSuggestionStatus;
  readonly createdAt: string;
}

export interface FactSuggestionListInput {
  readonly workspaceId: string;
  readonly profileId: string;
}

export interface FactSuggestionListResult {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly suggestions: readonly FactSuggestionView[];
  /** Pending suggestions of the profile. */
  readonly pending: number;
}

export interface FactSuggestionAcceptItem {
  readonly id: string;
  /** The change as the person edited it; it keeps the suggestion's kind. */
  readonly edit?: FactSuggestionChange | undefined;
}

export interface FactSuggestionAcceptInput {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly items: readonly FactSuggestionAcceptItem[];
}

export interface FactSuggestionAcceptResult {
  readonly applied: readonly string[];
  /** Suggestions whose fact changed first; they were not applied. */
  readonly stale: readonly string[];
  /** The saved profile version, when an accepted change touched its facts. */
  readonly profile?:
    | { readonly version: number; readonly status: "draft" | "reviewed" }
    | undefined;
}

export interface FactSuggestionRejectInput {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly suggestionId: string;
}

export interface FactSuggestionRejectResult {
  readonly suggestionId: string;
}
