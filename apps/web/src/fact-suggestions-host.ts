import type { ApiClient } from "@draft-loop/client-core/api-client";
import type { FactSuggestionAcceptItem } from "@draft-loop/ui/fact-suggestions-contract";
import type { FactSuggestionCapabilities } from "@draft-loop/ui/native";

import type { HostCall } from "./host-call.js";

/** The change as the API takes it: an absent subject is left out, never sent as undefined. */
function apiChange(change: NonNullable<FactSuggestionAcceptItem["edit"]>) {
  if (change.kind !== "add") return change;
  const { subjectId, ...rest } = change;
  return subjectId === undefined ? rest : { ...rest, subjectId };
}

/** Suggested profile updates (#3069) over `/profiles/{profileId}/suggestions`. */
export function createFactSuggestions(
  client: ApiClient,
  call: HostCall,
): FactSuggestionCapabilities {
  return {
    listFactSuggestions: (workspaceId, profileId) =>
      call("fact-suggestions.list", async () => {
        const listed = await client.call(
          "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/suggestions",
          { path: { workspaceId, profileId }, query: { status: "pending", limit: 200 } },
        );
        return {
          workspaceId,
          profileId,
          pending: listed.pending,
          suggestions: listed.suggestions.map((suggestion) => ({
            id: suggestion.id,
            profileId: suggestion.profileId,
            change: suggestion.change,
            ...(suggestion.target === undefined ? {} : { target: suggestion.target }),
            quote: suggestion.quote,
            speaker: suggestion.speaker,
            origin: {
              kind: suggestion.origin.kind,
              ...(suggestion.origin.applicationId === undefined
                ? {}
                : { applicationId: suggestion.origin.applicationId }),
              ...(suggestion.origin.round === undefined ? {} : { round: suggestion.origin.round }),
            },
            status: suggestion.status,
            createdAt: suggestion.createdAt,
          })),
        };
      }),
    acceptFactSuggestions: (workspaceId, profileId, items) =>
      call("fact-suggestions.accept", () =>
        client.call("POST /v1/workspaces/{workspaceId}/profiles/{profileId}/suggestions/accept", {
          path: { workspaceId, profileId },
          body: {
            items: items.map(({ id, edit }) =>
              edit === undefined ? { id } : { id, edit: apiChange(edit) },
            ),
          },
        }),
      ),
    rejectFactSuggestion: (workspaceId, profileId, suggestionId) =>
      call("fact-suggestions.reject", async () => {
        await client.call(
          "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/suggestions/{suggestionId}/reject",
          { path: { workspaceId, profileId, suggestionId } },
        );
      }),
    suggestProjectNames: (workspaceId, profileId) =>
      call("project-names.suggest", async () => {
        const { unnamedProjects, suggested, alreadySuggested } = await client.call(
          "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/project-names",
          { path: { workspaceId, profileId } },
        );
        return { unnamedProjects, suggested, alreadySuggested };
      }),
    answerProjectName: (workspaceId, profileId, subjectId, name) =>
      call("project-names.answer", async () => {
        const { suggestionId } = await client.call(
          "POST /v1/workspaces/{workspaceId}/profiles/{profileId}/project-names/answers",
          { path: { workspaceId, profileId }, body: { subjectId, name } },
        );
        return { suggestionId };
      }),
  };
}
