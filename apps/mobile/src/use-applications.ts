import type { ApiClient } from "@draft-loop/client-core/api-client";
import { useCallback, useEffect, useState } from "react";
import { loadApplications } from "./applications-data";
import type { ApplicationsState } from "./applications-screen";

/** Reads the member's applications when signed in, and again on each pull to refresh. */
export function useApplications(client: ApiClient | undefined) {
  const [state, setState] = useState<ApplicationsState>({ kind: "loading" });
  const [refreshing, setRefreshing] = useState(false);

  const read = useCallback(
    (pulled: boolean) => {
      if (client === undefined) return;
      if (pulled) setRefreshing(true);
      loadApplications(client)
        .then(
          (workspaces) => setState({ kind: "ready", workspaces }),
          // An ended sign-in returns to the sign-in screen through the client; anything else is
          // a list that can be read again later.
          () =>
            setState((current) => (current.kind === "ready" ? current : { kind: "unavailable" })),
        )
        .finally(() => setRefreshing(false));
    },
    [client],
  );

  useEffect(() => read(false), [read]);
  return { state, refreshing, refresh: () => read(true) };
}
