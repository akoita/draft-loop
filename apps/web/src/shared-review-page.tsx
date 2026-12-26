import {
  type ApiClient,
  ApiRequestError,
  type ApiSchemas,
} from "@draft-loop/client-core/api-client";
import { BrandMark } from "@draft-loop/ui/brand-mark";
import { formatDate } from "@draft-loop/ui/locale-format";
import { t } from "@lingui/core/macro";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFeedbackDialog } from "./feedback.js";
import { type ServerRelease, WebHelpMenu } from "./help-menu.js";
import type { ReviewLinkMemory } from "./review-link.js";
import { sharedReviewFromHash, sharedReviewMemory } from "./shared-review-link.js";
import { SharedReviewView } from "./shared-review-view.js";

type Opened = ApiSchemas["OpenedSharedReview"];

export type SharedReviewState =
  | { readonly kind: "loading" }
  | { readonly kind: "open"; readonly opened: Opened }
  /** Stopped, expired, unknown or shared with others: the reader is never told which. */
  | { readonly kind: "unavailable" }
  | { readonly kind: "failed" };

/** Opens a link; only the server's own refusal reads as "not available". */
export async function openSharedReview(
  client: ApiClient,
  token: string,
): Promise<SharedReviewState> {
  try {
    const opened = await client.call("POST /v1/shared-reviews/open", { body: { token } });
    return { kind: "open", opened };
  } catch (error) {
    return error instanceof ApiRequestError && error.status === 404
      ? { kind: "unavailable" }
      : { kind: "failed" };
  }
}

/** The shared review this tab follows: the link it was opened with, or one pasted into it later. */
export function useSharedReview(
  enabled: boolean,
  memory: ReviewLinkMemory = sharedReviewMemory,
): { readonly token: string | undefined; readonly close: () => void } {
  const [token, setToken] = useState(() => (enabled ? memory.read() : undefined));
  useEffect(() => {
    if (!enabled) return;
    const follow = () => {
      const linked = sharedReviewFromHash(window.location.hash);
      if (linked === undefined) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      memory.keep(linked);
      setToken(linked);
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [enabled, memory]);
  const close = useCallback(() => {
    memory.forget();
    setToken(undefined);
  }, [memory]);
  return { token, close };
}

/** One line under the title: whose CV it is, which version and until when. */
export function sharedReviewFacts({ review, copiedAt, expiresAt }: Opened): string {
  const { candidateName, version } = review;
  const copied = formatDate(copiedAt) ?? copiedAt;
  const until = formatDate(expiresAt) ?? expiresAt;
  return candidateName === null
    ? t`Version ${version}, copied ${copied} · available until ${until}`
    : t`Shared by ${candidateName} · Version ${version}, copied ${copied} · available until ${until}`;
}

export interface SharedReviewPageProps {
  readonly client: ApiClient;
  readonly token: string;
  readonly onClose: () => void;
  readonly release?: ServerRelease | undefined;
  /** What the page shows before it reads anything; tests start it elsewhere. */
  readonly initial?: SharedReviewState;
}

/** A review someone shared with this account, over the person's own screens, read-only. */
export function SharedReviewPage({
  client,
  token,
  onClose,
  release,
  initial = { kind: "loading" },
}: SharedReviewPageProps) {
  const [state, setState] = useState<SharedReviewState>(initial);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const feedback = useFeedbackDialog(client, release?.version);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` asks for another read.
  useEffect(() => {
    let current = true;
    setState({ kind: "loading" });
    void openSharedReview(client, token).then((next) => {
      if (current) setState(next);
    });
    return () => {
      current = false;
    };
  }, [client, token, attempt]);
  useEffect(() => {
    if (state.kind !== "loading") heading.current?.focus();
  }, [state.kind]);

  return (
    <main className="shared-review-page">
      <header className="shared-review-bar">
        <p className="shared-review-brand">
          <BrandMark className="entry-brand-mark" />
          <span>{t`Redakloop`}</span>
        </p>
        <div className="shared-review-actions">
          <WebHelpMenu client={client} mode="sign-in" release={release} />
          <button type="button" className="secondary" onClick={onClose}>
            {t`Go to my Redakloop`}
          </button>
        </div>
      </header>
      {state.kind === "loading" ? <p role="status">{t`Opening the shared review…`}</p> : null}
      {state.kind === "unavailable" ? (
        <div className="entry-card shared-review-message">
          <h1 ref={heading} tabIndex={-1}>
            {t`This review is not available.`}
          </h1>
          <p>
            {t`The link may have ended, or it was shared with another account. Check that you signed in with the email it was shared with, or ask the person who sent it.`}
          </p>
        </div>
      ) : null}
      {state.kind === "failed" ? (
        <div className="entry-card shared-review-message">
          <h1 ref={heading} tabIndex={-1}>
            {t`The review could not be opened.`}
          </h1>
          <p>{t`Redakloop did not answer. Try your link again in a moment.`}</p>
          <button type="button" onClick={() => setAttempt((count) => count + 1)}>
            {t`Try again`}
          </button>
        </div>
      ) : null}
      {state.kind === "open" ? (
        <>
          <div className="shared-review-title">
            <p className="shared-review-chip is-shared">{t`Shared with you · read-only`}</p>
            <h1 ref={heading} tabIndex={-1}>
              {state.opened.review.job ?? t`Shared review`}
            </h1>
            <p className="muted">{sharedReviewFacts(state.opened)}</p>
          </div>
          <SharedReviewView review={state.opened.review} />
          <p className="shared-review-report">
            <button type="button" className="link" onClick={feedback.open}>
              {t`Report a problem`}
            </button>
          </p>
          {feedback.dialog}
        </>
      ) : null}
    </main>
  );
}
