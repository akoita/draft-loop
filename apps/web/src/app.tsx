import {
  type ApiClient,
  ApiRequestError,
  type ApiSchemas,
} from "@draft-loop/client-core/api-client";
import { DisplayPreferenceProvider } from "@draft-loop/ui/display-preference";
import { type HostPanels, HostPanelsContext } from "@draft-loop/ui/host-panels";
import { ScreenLanguageMenu } from "@draft-loop/ui/screen-language";
import { HeaderThemeToggle } from "@draft-loop/ui/theme";
import { t } from "@lingui/core/macro";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { forgetDrafts } from "./certification-drafts.js";
import { useDisplayPreference } from "./display-preference.js";
import { type ServerRelease, WebHelpMenu } from "./help-menu.js";
import { browserEvery, onBrowserFocus } from "./new-release.js";
import { SERVICE_DOWN_RECHECK_MS, watchServerHealth } from "./new-release-model.js";
import { OperatorButton, OperatorPage } from "./operator.js";
import { operatorTarget } from "./operator-model.js";
import { RecordContext } from "./record-context.js";
import { Records } from "./records.js";
import { type RecordMemory, recordMemory } from "./records-model.js";
import type { TokenStore } from "./session.js";
import { SharedReviewPage, useSharedReview } from "./shared-review-page.js";
import { SharedScreens } from "./shared-screens.js";
import {
  type Health,
  PageActions,
  ServiceDown,
  ServiceStatus,
  ShellActionsContext,
  SignOutButton,
} from "./shell-actions.js";
import { SignIn } from "./sign-in.js";
import { HeaderCredits } from "./start-panels.js";
import { webHostPanels } from "./web-host-panels.js";
import { WorkspaceStep } from "./workspace.js";
import { ownerWorkspaceId } from "./workspace-model.js";

export interface AppProps {
  readonly tokens: TokenStore;
  readonly createClient: (token: string) => ApiClient;
}

/**
 * The owner's client: a refused token ends the session, so the owner signs in again instead of
 * seeing errors. Sockets go straight through, since the live interview opens one.
 */
export function ownerClient(inner: ApiClient, onRefused: () => void): ApiClient {
  return {
    async call(operation, input) {
      try {
        return await inner.call(operation, input);
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 401) onRefused();
        throw error;
      }
    },
    ...(inner.openSocket === undefined ? {} : { openSocket: inner.openSocket.bind(inner) }),
  };
}

/** The owner's web screen over the hosted API. */
export function App({ tokens, createClient }: AppProps) {
  const [token, setToken] = useState<string | null>(() => tokens.read());
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const client = useMemo(() => {
    if (token === null) return undefined;
    return ownerClient(createClient(token), () => {
      tokens.clear();
      setNotice(t`The API refused the owner token. Sign in again.`);
      setToken(null);
    });
  }, [token, tokens, createClient]);

  if (client === undefined)
    return (
      <SignIn
        {...(notice === undefined ? {} : { notice })}
        onSignIn={(value) => {
          tokens.write(value);
          setNotice(undefined);
          setToken(value);
        }}
      />
    );

  return (
    <Shell
      client={client}
      onSignOut={() => {
        forgetDrafts();
        tokens.clear();
        setToken(null);
      }}
    />
  );
}

export interface ShellProps {
  readonly client: ApiClient;
  readonly onSignOut: () => void;
  /** Sign-in mode: leaves for the signed-out screen with this notice once the account is deleted. */
  readonly onAccountDeleted?: (notice: string) => void;
  /** Sign-in mode: the provider's page where a person sets up a passkey or an authenticator app. */
  readonly signInSecurity?: string;
  /**
   * Asks for the sign-in again, second step included, for a person who holds the operator role
   * but whose second step is too old for operator routes. Rejects when the provider is unreachable.
   */
  readonly onConfirmOperator?: (() => Promise<void>) | undefined;
  /**
   * Sign-in mode lists the caller's candidate records and switches between them; owner-token
   * mode keeps the owner's single workspace.
   */
  readonly mode?: "owner" | "sign-in";
  /** Where sign-in mode remembers the tab's record; the browser tab's by default. */
  readonly memory?: RecordMemory;
}

/** The page's fragment, or nothing outside a browser. */
function currentHash(): string {
  return typeof window === "undefined" ? "" : window.location.hash;
}

export function Shell({
  client,
  onSignOut,
  onAccountDeleted,
  signInSecurity,
  onConfirmOperator,
  mode = "owner",
  memory = recordMemory,
}: ShellProps) {
  const [health, setHealth] = useState<Health>("checking");
  const [serverRelease, setServerRelease] = useState<ServerRelease>();
  const display = useDisplayPreference({ client, mode });
  // The operator page (#2829) covers the screens without closing them, so work in progress stays.
  // The alert email links to `#operator/feedback/<noteId>` (#3002), which opens it on that note.
  const [operating, setOperating] = useState(() => operatorTarget(currentHash()) !== undefined);
  const [focusNoteId, setFocusNoteId] = useState(() => operatorTarget(currentHash())?.noteId);
  const openOperator = useCallback(() => setOperating(true), []);
  const closeOperator = useCallback(() => {
    setOperating(false);
    setFocusNoteId(undefined);
    if (operatorTarget(currentHash()) !== undefined) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, []);

  useEffect(() => {
    const follow = () => {
      const target = operatorTarget(currentHash());
      if (target === undefined) return;
      setFocusNoteId(target.noteId);
      setOperating(true);
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  // A review someone shared covers the person's own screens the same way, in sign-in mode only.
  const sharedReview = useSharedReview(mode === "sign-in");
  const covered = operating || sharedReview.token !== undefined;

  const readHealth = useRef<() => void>(() => undefined);
  useEffect(() => {
    let current = true;
    readHealth.current = () =>
      void client.call("GET /v1/health", {}).then(
        (served) => {
          if (!current) return;
          setHealth("serving");
          if (served.version !== undefined) {
            setServerRelease({ version: served.version, releasedOn: served.releasedOn });
          }
        },
        () => current && setHealth("unreachable"),
      );
    const stop = watchServerHealth({
      read: () => readHealth.current(),
      onFocus: onBrowserFocus,
      every: browserEvery,
    });
    return () => {
      current = false;
      stop();
    };
  }, [client]);

  // While the service is down, look again often so the strip clears soon after it is back (#3832).
  useEffect(() => {
    if (health !== "unreachable") return;
    return browserEvery(SERVICE_DOWN_RECHECK_MS, () => readHealth.current());
  }, [health]);

  // Send feedback sits in the Help menu, in sign-in mode only (#2828).
  const help = <WebHelpMenu client={client} mode={mode} release={serverRelease} />;
  const common = (
    <>
      <ServiceStatus health={health} />
      <ScreenLanguageMenu />
      {help}
    </>
  );
  // Sign-in mode signs out from the account menu, which also says who is signed in. The owner
  // token reaches the operator routes, so owner-token mode offers the operator page here.
  const actions = (
    <>
      {help}
      <OperatorButton onOpen={openOperator} />
      <SignOutButton onSignOut={onSignOut} />
    </>
  );
  // Over an open record the shell's actions sit at the foot of the app's menu, where Settings holds
  // the language and the strip above says when the service is down. Before that they stay on top.
  return (
    <DisplayPreferenceProvider value={display}>
      <div className="shell">
        {health === "unreachable" ? <ServiceDown /> : null}
        {sharedReview.token !== undefined ? (
          <SharedReviewPage
            key={sharedReview.token}
            client={client}
            token={sharedReview.token}
            onClose={sharedReview.close}
            release={serverRelease}
          />
        ) : operating ? (
          <OperatorPage client={client} onClose={closeOperator} focusNoteId={focusNoteId} />
        ) : null}
        <div className="shell-screens" hidden={covered}>
          {mode === "sign-in" ? (
            <>
              <Records
                client={client}
                memory={memory}
                shellActions={common}
                menuActions={help}
                onSignOut={onSignOut}
                {...(onAccountDeleted === undefined ? {} : { onAccountDeleted })}
                {...(signInSecurity === undefined ? {} : { signInSecurity })}
                onOperator={openOperator}
                {...(onConfirmOperator === undefined ? {} : { onConfirmOperator })}
              >
                {(recordId, onSaved, automaticSetup, recordName) => (
                  <RecordScreens
                    key={recordId}
                    client={client}
                    recordId={recordId}
                    recordName={recordName}
                    mode="sign-in"
                    onSaved={onSaved}
                    automaticSetup={automaticSetup}
                  />
                )}
              </Records>
            </>
          ) : (
            <ShellActionsContext.Provider value={actions}>
              <RecordScreens client={client} recordId={ownerWorkspaceId} />
            </ShellActionsContext.Provider>
          )}
        </div>
      </div>
    </DisplayPreferenceProvider>
  );
}

export interface RecordScreensProps {
  readonly client: ApiClient;
  /** The workspace id of the candidate record every step works on. */
  readonly recordId: string;
  /** The record's name, which the screens show as their title. */
  readonly recordName?: string;
  /** Called with the record's id once the workspace is read or created. */
  readonly onSaved?: (recordId: string) => void;
  /** Sign-in mode asks for the permission to store material, which only that mode enforces. */
  readonly mode?: "owner" | "sign-in";
  /** Creates a new record with the defaults instead of showing the setup screen. */
  readonly automaticSetup?: boolean;
}

/**
 * One candidate record: its workspace is read first, and a first run creates it on the shared
 * setup screen, or with the defaults on a one-person plan. The shared screens then open on it, from Home to the run's review, approval and
 * export, with the web's own panels (consent, credits, file checks, private sections) in them.
 */
export function RecordScreens({
  client,
  recordId,
  recordName,
  onSaved,
  mode = "owner",
  automaticSetup = false,
}: RecordScreensProps) {
  const [workspace, setWorkspace] = useState<ApiSchemas["Workspace"] | undefined>(undefined);
  const shellActions = useContext(ShellActionsContext);
  const onWorkspace = useCallback(
    (workspace: ApiSchemas["Workspace"]) => {
      setWorkspace(workspace);
      onSaved?.(workspace.id);
    },
    [onSaved],
  );

  const hostPanels = useMemo<HostPanels>(
    () => webHostPanels(client, mode, workspace),
    [client, mode, workspace],
  );

  // A first run shows only the shared setup screen, then lands on Home.
  if (workspace === undefined) {
    return (
      <RecordContext.Provider value={recordId}>
        <PageActions>
          <HeaderThemeToggle />
          <ScreenLanguageMenu />
        </PageActions>
        <WorkspaceStep client={client} onWorkspace={onWorkspace} automatic={automaticSetup} />
      </RecordContext.Provider>
    );
  }

  return (
    <RecordContext.Provider value={recordId}>
      <HostPanelsContext.Provider value={hostPanels}>
        <SharedScreens
          client={client}
          workspaceId={recordId}
          {...(recordName === undefined ? {} : { workspaceName: recordName })}
          hostActions={
            <>
              <HeaderCredits client={client} mode={mode} />
              {shellActions}
            </>
          }
        />
      </HostPanelsContext.Provider>
    </RecordContext.Provider>
  );
}
