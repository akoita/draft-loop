import type { ApiClient } from "@draft-loop/client-core/api-client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { LoadedSignIn } from "./phone-session";
import { phoneNotices, type SignInFlow, type SignInState } from "./sign-in-flow";

/** Loads the server's sign-in once and keeps the screen's sign-in state. */
export function useSignIn(load: () => Promise<LoadedSignIn>) {
  const [state, setState] = useState<SignInState>({ kind: "checking" });
  const flow = useRef<SignInFlow | undefined>(undefined);
  const [client, setClient] = useState<ApiClient | undefined>(undefined);

  const start = useCallback(() => {
    setState({ kind: "checking" });
    load().then(
      (loaded) => {
        flow.current = loaded.flow;
        const ended = loaded.flow?.ended;
        setClient(
          loaded.client === undefined || ended === undefined
            ? undefined
            : loaded.client((notice) => setState(ended(notice))),
        );
        setState(loaded.state);
      },
      () => setState({ kind: "unavailable", notice: phoneNotices().unavailable }),
    );
  }, [load]);

  useEffect(start, [start]);

  const signIn = useCallback(() => {
    const current = flow.current;
    if (current === undefined) return;
    setState({ kind: "signingIn" });
    void current.signIn().then(setState);
  }, []);

  const signOut = useCallback(() => {
    const current = flow.current;
    if (current === undefined) return;
    void current.signOut().then(setState);
  }, []);

  return { state, client, signIn, signOut, retry: start };
}
