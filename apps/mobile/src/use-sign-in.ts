import { useCallback, useEffect, useRef, useState } from "react";
import { phoneNotices, type SignInFlow, type SignInState } from "./sign-in-flow";

/** Loads the server's sign-in once and keeps the screen's sign-in state. */
export function useSignIn(load: () => Promise<{ flow?: SignInFlow; state: SignInState }>) {
  const [state, setState] = useState<SignInState>({ kind: "checking" });
  const flow = useRef<SignInFlow | undefined>(undefined);

  const start = useCallback(() => {
    setState({ kind: "checking" });
    load().then(
      (loaded) => {
        flow.current = loaded.flow;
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

  return { state, signIn, signOut, retry: start };
}
