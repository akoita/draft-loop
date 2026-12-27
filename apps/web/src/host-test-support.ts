import type { ApiClient } from "@draft-loop/client-core/api-client";

import { createHostCall } from "./host-call.js";

type Input = Readonly<Record<string, unknown>>;

/** An API that answers from `handlers` and remembers each request, with a host call over it. */
export function hostOver(handlers: Readonly<Record<string, (input: Input) => unknown>>) {
  const calls: { operation: string; input: Input }[] = [];
  const downloads: { name: string; type: string }[] = [];
  const client: ApiClient = {
    call: async (operation, input) => {
      calls.push({ operation, input: input as Input });
      const handler = handlers[operation];
      if (handler === undefined) throw new Error(`unexpected call: ${operation}`);
      return (await handler(input as Input)) as never;
    },
  };
  return {
    client,
    call: createHostCall({}),
    download: (bytes: Blob, name: string) => {
      downloads.push({ name, type: bytes.type });
    },
    calls,
    downloads,
  };
}
