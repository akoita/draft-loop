import { t } from "@lingui/core/macro";
import { useState } from "react";

import { countedNouns } from "./counted-nouns.js";
import type { ProviderFailureView } from "./model.js";

/**
 * What a failed step needs from the person: nothing while the host retries it on its own, their
 * action while a retry or another action waits for them, or a new review when nothing can recover
 * the run (#2489).
 */
export type ProviderRecoveryKind = "retrying" | "waiting" | "unrecoverable";

export function providerRecoveryKind(failure: ProviderFailureView): ProviderRecoveryKind {
  if (failure.automaticRetry) return "retrying";
  return failure.availableActions.some((action) => action !== "stop") ? "waiting" : "unrecoverable";
}

/** The failure card's eyebrow: what the person should expect, before what went wrong. */
export function providerRecoveryEyebrow(kind: ProviderRecoveryKind): string {
  switch (kind) {
    case "retrying":
      return t`Retrying on its own`;
    case "waiting":
      return t`Waiting for you`;
    case "unrecoverable":
      return t`Can't recover`;
  }
}

/** What went wrong. The service's own account running out is said as such, never as advice to pay. */
export function providerFailureHeadline(failure: ProviderFailureView): string {
  return failure.serviceCredit === undefined
    ? failure.explanation
    : t`This is a problem on Redakloop's side, and there is nothing for you to fix.`;
}

/** What happened to the member's credits, for a failure of the service's own account. */
export function ServiceCreditLine({ failure }: { readonly failure: ProviderFailureView }) {
  switch (failure.serviceCredit) {
    case undefined:
      return null;
    case "returned":
      return (
        <p>{t`No draft was written, so the credits for this review are returned to your account.`}</p>
      );
    case "used":
      return (
        <p>{t`A draft was already written, so the credits for this review stay used. The draft is kept.`}</p>
      );
    case "extra-round-returned":
      return (
        <p>{t`The credits for the extra round are returned to your account. The first draft was written, so the review's own credits stay used. The draft is kept.`}</p>
      );
  }
}

/** What to do with a run nothing can resume. A new review only helps once the service is fixed. */
export function noRetryLine(failure: ProviderFailureView): string {
  return failure.serviceCredit === undefined
    ? t`This run has no retry left. Stop it, then start a new review.`
    : t`This review can't continue. A new review will fail the same way until we fix this, so please try again later.`;
}

function waitLabel(waitMs: number): string {
  return countedNouns.second(Math.max(1, Math.ceil(waitMs / 1_000)));
}

/**
 * The status line under an automatic retry: which attempt comes next and when, and that waiting is
 * safe. `remainingMs` counts down to the retry the host named; at zero the attempt is starting.
 */
export function automaticRetryLine(failure: ProviderFailureView, remainingMs: number): string {
  const next = Math.min(failure.attempt + 1, failure.maxAttempts);
  const when =
    remainingMs > 0
      ? t`Attempt ${next} of ${failure.maxAttempts} starts in ${waitLabel(remainingMs)}.`
      : t`Attempt ${next} of ${failure.maxAttempts} is starting.`;
  return t`${when} You don't need to do anything: waiting is safe, and Redakloop asks you only if the last attempt also fails.`;
}

/** The Stop control as it stands: one button, or the question with both answers. */
export function ProviderFailureStopView(props: {
  readonly asking: boolean;
  readonly onAsk: () => void;
  readonly onKeepWaiting: () => void;
  readonly onStop: () => void;
}) {
  if (!props.asking) {
    return (
      <button className="button button-quiet" type="button" onClick={props.onAsk}>
        {t`Stop run`}
      </button>
    );
  }
  return (
    <div className="provider-stop-confirm">
      <p className="subtle">{t`Redakloop is still retrying. Stopping ends this review for good; you would start a new one.`}</p>
      <button className="button button-outline" type="button" onClick={props.onKeepWaiting}>
        {t`Keep waiting`}
      </button>
      <button className="button button-quiet" type="button" onClick={props.onStop}>
        {t`Stop for good`}
      </button>
    </div>
  );
}

/**
 * Stop, asked twice while the host is still retrying: a retry often succeeds, and a stopped run
 * never resumes. Without a pending retry one press stops, as before.
 */
export function ProviderFailureStopButton(props: {
  readonly confirm: boolean;
  readonly onStop: () => void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <ProviderFailureStopView
      asking={asking && props.confirm}
      onAsk={() => (props.confirm ? setAsking(true) : props.onStop())}
      onKeepWaiting={() => setAsking(false)}
      onStop={props.onStop}
    />
  );
}
