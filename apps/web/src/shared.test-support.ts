import type { ApiClient } from "@draft-loop/client-core/api-client";

/** Fixtures and helpers the test files of this package share. */

export const unusedClient: ApiClient = {
  call: async () => {
    throw new Error("not called while rendering");
  },
};
