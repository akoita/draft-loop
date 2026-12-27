import {
  listModelProfileRouteSupport,
  type RunProviderAuthModeConfiguration,
} from "@draft-loop/application/model-profile-selection";

import type { ModelProfileSupportResult } from "./bridge.js";

/** The model support answer for the catalogue's profiles under these sign-in modes. */
export function modelProfileSupport(
  workspaceId: string,
  authModes: RunProviderAuthModeConfiguration,
): ModelProfileSupportResult {
  return { workspaceId, authModes, profiles: listModelProfileRouteSupport(authModes) };
}
