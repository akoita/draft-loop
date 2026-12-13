import { t } from "@lingui/core/macro";
import { type FormEvent, useState } from "react";

import { ownerTokenProblem } from "./session.js";
import { PreferencesBar } from "./shell-actions.js";

export interface SignInProps {
  /** Why the last session ended, such as a token the API refused. */
  readonly notice?: string;
  readonly onSignIn: (token: string) => void;
}

/** Asks for the owner token in owner mode; `OidcSignIn` takes its place in sign-in mode. */
export function SignIn({ notice, onSignIn }: SignInProps) {
  const [token, setToken] = useState("");
  const [problem, setProblem] = useState<string | undefined>(undefined);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = token.trim();
    const found = ownerTokenProblem(trimmed);
    setProblem(found);
    if (found === undefined) onSignIn(trimmed);
  }

  return (
    <>
      <PreferencesBar />
      <main className="sign-in">
        <h1>{t`Redakloop`}</h1>
        <p>{t`Sign in with the owner token of this deployment. It stays in this tab until you close it.`}</p>
        {notice === undefined ? null : (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        <form onSubmit={submit}>
          <label htmlFor="owner-token">{t`Owner token`}</label>
          <input
            id="owner-token"
            type="password"
            autoComplete="current-password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
          {problem === undefined ? null : (
            <p className="problem" role="alert">
              {problem}
            </p>
          )}
          <button type="submit">{t`Sign in`}</button>
        </form>
      </main>
    </>
  );
}

/** Shown when the API cannot say how to sign in, so the screen cannot start. */
export function ServiceUnreachable() {
  return (
    <>
      <PreferencesBar />
      <main className="sign-in">
        <h1>{t`Redakloop`}</h1>
        <p
          className="problem"
          role="alert"
        >{t`Redakloop cannot be reached right now. If your internet connection works, this is a short update or maintenance: reload the page in a few minutes.`}</p>
      </main>
    </>
  );
}
