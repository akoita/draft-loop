import { type ApiClient, type ApiSchemas, describeError } from "@draft-loop/client-core/api-client";
import { t } from "@lingui/core/macro";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  basisLabel,
  type ConsentBasis,
  type ConsentKind,
  type ConsentProvider,
  type Consents,
  consentBases,
  consentHistory,
  consentSummary,
  type GrantInput,
  grantRequest,
  historyLine,
  isGranted,
  maximumConsentNoteLength,
  providerList,
  type RunModels,
  unconsentedProviders,
  withdrawRequest,
  workspaceProviders,
} from "./consent-model.js";
import { useRecordId } from "./record-context.js";

export interface ConsentStepProps {
  readonly client: ApiClient;
  readonly kind: ConsentKind;
  /** The workspace whose author and critic name the providers; the default pair until read. */
  readonly workspace: ApiSchemas["Workspace"] | undefined;
  /** Once granted, read as one short line with a way to withdraw, for pages that only remind. */
  readonly compact?: boolean;
  /** Says whether the consent is recorded, once it is read and on each change. */
  readonly onGranted?: ((granted: boolean) => void) | undefined;
}

export interface ConsentState {
  /** The record's consents; undefined until read. */
  readonly consents: Consents | undefined;
  readonly messages: readonly string[];
  readonly busy: boolean;
  /** The providers runs send material to. */
  readonly providers: readonly ConsentProvider[];
  readonly grant: (input: Omit<GrantInput, "providers">) => void;
  readonly withdraw: () => void;
}

/** Reads the candidate record's consents and records a grant or a withdrawal of one kind. */
export function useConsents(
  client: ApiClient,
  kind: ConsentKind,
  workspace: RunModels | undefined,
): ConsentState {
  const workspaceId = useRecordId();
  const [consents, setConsents] = useState<Consents | undefined>(undefined);
  const [messages, setMessages] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const providers = workspaceProviders(workspace);

  const load = useCallback(async () => {
    try {
      setConsents(
        await client.call("GET /v1/workspaces/{workspaceId}/consents", { path: { workspaceId } }),
      );
    } catch (error) {
      setMessages([describeError(error)]);
    }
  }, [client, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function record(request: ReturnType<typeof grantRequest>) {
    if ("problem" in request) {
      setMessages([request.problem]);
      return;
    }
    setBusy(true);
    try {
      await client.call("POST /v1/workspaces/{workspaceId}/consents", {
        path: { workspaceId },
        body: request.body,
      });
      setMessages([]);
      await load();
    } catch (error) {
      setMessages([describeError(error)]);
    } finally {
      setBusy(false);
    }
  }

  return {
    consents,
    messages,
    busy,
    providers,
    grant: (input) => void record(grantRequest(kind, { ...input, providers })),
    withdraw: () => {
      if (consents !== undefined) void record(withdrawRequest(kind, consents));
    },
  };
}

/** Reads the candidate record's consents and records a grant or a withdrawal of one kind. */
export function ConsentStep({ client, kind, workspace, compact, onGranted }: ConsentStepProps) {
  const state = useConsents(client, kind, workspace);
  const granted = state.consents === undefined ? undefined : isGranted(state.consents, kind);
  useEffect(() => {
    if (granted !== undefined) onGranted?.(granted);
  }, [granted, onGranted]);
  return <ConsentView kind={kind} state={state} {...(compact === undefined ? {} : { compact })} />;
}

/** One kind of consent over a state read by `useConsents`. */
export function ConsentView({
  kind,
  state,
  compact,
}: {
  readonly kind: ConsentKind;
  readonly state: ConsentState;
  readonly compact?: boolean;
}) {
  const { consents, messages, busy, providers } = state;
  if (consents === undefined)
    return messages.length === 0 ? (
      <p role="status">{t`Reading the candidate's consents…`}</p>
    ) : (
      <Alerts messages={messages} />
    );

  return (
    <ConsentPanel
      kind={kind}
      consents={consents}
      providers={providers}
      messages={messages}
      busy={busy}
      {...(compact === undefined ? {} : { compact })}
      onGrant={state.grant}
      onWithdraw={state.withdraw}
    />
  );
}

function Alerts({ messages }: { readonly messages: readonly string[] }) {
  return (
    <>
      {messages.map((message) => (
        <p key={message} className="problem" role="alert">
          {message}
        </p>
      ))}
    </>
  );
}

export interface ConsentPanelProps {
  readonly kind: ConsentKind;
  readonly consents: Consents;
  /** The providers runs send material to. */
  readonly providers: readonly ConsentProvider[];
  readonly messages: readonly string[];
  readonly busy: boolean;
  readonly onGrant: (input: Omit<GrantInput, "providers">) => void;
  readonly onWithdraw: () => void;
  /** Dates in this locale; the browser's when left out. */
  readonly locale?: string;
  /** Once granted, shows one short line and the withdrawal instead of the full panel. */
  readonly compact?: boolean;
}

const titles = (): Readonly<Record<ConsentKind, string>> => ({
  "material-storage": t`Consent to store the candidate's material`,
  "provider-transmission": t`Consent to send material to model providers`,
});

const compactTitles = (): Readonly<Record<ConsentKind, string>> => ({
  "material-storage": t`Permission to store this material`,
  "provider-transmission": t`Permission to send material to model providers`,
});

const firstSteps = (): Readonly<Record<ConsentKind, string>> => ({
  "material-storage": t`Record this before the first upload.`,
  "provider-transmission": t`Record this before the first run.`,
});

/** One kind of consent: what it covers, its current state, the form or withdrawal, and history. */
export function ConsentPanel(props: ConsentPanelProps) {
  const { kind, consents, providers, busy, locale, compact } = props;
  const granted = isGranted(consents, kind);
  const history = consentHistory(consents, kind);
  const missing = kind === "provider-transmission" ? unconsentedProviders(consents, providers) : [];
  const headingId = `consent-${kind}`;

  if (compact === true && granted && missing.length === 0)
    return (
      <section className="consent consent-compact" aria-labelledby={headingId}>
        <div className="consent-compact-row">
          <span className="consent-granted-mark" aria-hidden="true" />
          <p className="consent-compact-text">
            <strong id={headingId}>{compactTitles()[kind]}</strong>{" "}
            <span className="consent-summary">{consentSummary(consents, kind, locale)}</span>
          </p>
          <button
            type="button"
            className="button button-outline"
            disabled={busy}
            onClick={props.onWithdraw}
          >{t`Withdraw consent`}</button>
        </div>
        <Alerts messages={props.messages} />
      </section>
    );

  return (
    <section className="consent" aria-labelledby={headingId}>
      <h3 id={headingId} className="consent-title">
        {compact === true ? compactTitles()[kind] : titles()[kind]}
      </h3>
      <p className="consent-copy">
        {kind === "material-storage"
          ? t`Redakloop stores the CVs, notes and records you upload for this candidate, in the EU.`
          : t`Runs send the approved parts of the candidate's material to ${providerList(providers)} to draft and review the CV. The providers do not keep it.`}
      </p>
      <p className={granted ? "consent-status muted" : "consent-status notice"}>
        {consentSummary(consents, kind, locale)}
        {granted ? null : ` ${firstSteps()[kind]}`}
      </p>
      {missing.length === 0 ? null : (
        <p className="consent-status notice">
          {t`The consent does not name`} {providerList(missing)}
          {t`. Record it again below for`} {providerList(providers)}
          {t`; the new consent replaces the old one, and nothing needs to be withdrawn.`}
        </p>
      )}
      <Alerts messages={props.messages} />
      {granted && missing.length === 0 ? null : (
        <GrantForm kind={kind} providers={providers} busy={busy} onGrant={props.onGrant} />
      )}
      {granted ? (
        <div className="consent-actions">
          <button
            type="button"
            className="button button-outline"
            disabled={busy}
            onClick={props.onWithdraw}
          >{t`Withdraw consent`}</button>
        </div>
      ) : null}
      {history.length === 0 ? null : (
        <details className="consent-history">
          <summary>
            {t`History (`}
            {history.length})
          </summary>
          <ul>
            {history.map((entry) => (
              <li key={entry.id}>{historyLine(entry, locale)}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

interface GrantFormProps {
  readonly kind: ConsentKind;
  readonly providers: readonly ConsentProvider[];
  readonly busy: boolean;
  readonly onGrant: ConsentPanelProps["onGrant"];
}

function GrantForm({ kind, providers, busy, onGrant }: GrantFormProps) {
  const bases = consentBases[kind];
  const [basis, setBasis] = useState<ConsentBasis | undefined>(
    bases.length === 1 ? bases[0] : undefined,
  );
  const [confirmed, setConfirmed] = useState(false);
  const [note, setNote] = useState("");
  const noteId = `consent-${kind}-note`;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onGrant({ basis, confirmed, note });
  }

  return (
    <form className="consent-form" onSubmit={submit}>
      {kind === "material-storage" ? (
        <fieldset className="consent-bases">
          <legend className="consent-label">{t`Basis for storing the material`}</legend>
          <div className="consent-choices">
            {bases.map((item) => (
              <label key={item} className="consent-choice">
                <input
                  type="radio"
                  name={`consent-${kind}-basis`}
                  value={item}
                  checked={basis === item}
                  onChange={() => setBasis(item)}
                />
                <span>{basisLabel(item)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <label className="consent-choice consent-confirm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          <span>
            {t`The candidate agreed that runs send their material to`} {providerList(providers)}
          </span>
        </label>
      )}
      <div className="consent-note">
        <label className="consent-label" htmlFor={noteId}>{t`Note (optional)`}</label>
        <input
          id={noteId}
          type="text"
          maxLength={maximumConsentNoteLength}
          placeholder={t`Where the agreement is kept`}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      <div className="consent-actions">
        <button type="submit" className="button button-primary" disabled={busy}>
          {t`Record consent`}
        </button>
      </div>
    </form>
  );
}
