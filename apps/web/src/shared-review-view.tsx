import type { ApiSchemas } from "@draft-loop/client-core/api-client";
import { findingTitle } from "@draft-loop/ui/finding-title";
import { t } from "@lingui/core/macro";
import { useId, useState } from "react";

export type SharedReview = ApiSchemas["SharedReview"];
type SharedFinding = SharedReview["findings"][number];
type SharedSection = SharedReview["sections"][number];

/** What the person decided on a finding, as a reader reads it. */
function decisionText(decision: string): string {
  switch (decision) {
    case "accepted":
      return t`Accepted`;
    case "rejected":
      return t`Rejected`;
    case "deferred":
      return t`Left for later`;
    case "overridden":
      return t`Kept as it is`;
    default:
      return t`Not decided yet`;
  }
}

/** Blocking findings first, each group in the reviewer's order. */
export function orderedFindings(findings: readonly SharedFinding[]): readonly SharedFinding[] {
  const blocking = (finding: SharedFinding) => finding.severity === "error";
  return [...findings.filter(blocking), ...findings.filter((finding) => !blocking(finding))];
}

function PaperSection({
  section,
  contactHidden,
}: {
  readonly section: SharedSection;
  readonly contactHidden: boolean;
}) {
  const header = section.kind === "header";
  return (
    <section className={header ? "shared-review-header" : undefined}>
      {header ? null : <h3>{section.title}</h3>}
      {section.blocks.map((block, index) => (
        <div key={block.id}>
          {header && index === 0 ? (
            <h3 className="shared-review-name">{block.text}</h3>
          ) : (
            <p className={block.type === "bullet" ? "shared-review-bullet" : undefined}>
              {block.text}
            </p>
          )}
          {block.quotes === undefined ? null : (
            <details className="shared-review-quotes">
              <summary>{t`From their documents`}</summary>
              {block.quotes.map((quote) => (
                <blockquote key={quote}>{quote}</blockquote>
              ))}
            </details>
          )}
        </div>
      ))}
      {header && contactHidden ? (
        <p className="shared-review-hidden">{t`Contact details hidden`}</p>
      ) : null}
    </section>
  );
}

function FindingCard({
  finding,
  section,
}: {
  readonly finding: SharedFinding;
  readonly section: string | undefined;
}) {
  const { requirement } = finding;
  const title = findingTitle({
    code: finding.code,
    message: finding.message,
    ...(finding.severity === "error" || finding.severity === "warning"
      ? { severity: finding.severity }
      : {}),
    ...(requirement === undefined ? {} : { requirement: { id: finding.id, text: requirement } }),
  });
  const blocking = finding.severity === "error";
  return (
    <li className="shared-review-finding">
      <span className={`shared-review-chip ${blocking ? "is-blocking" : "is-warning"}`}>
        {blocking ? t`Blocking` : t`Warning`}
      </span>
      <p className="shared-review-finding-title">{title}</p>
      {section === undefined ? null : <p className="muted">{t`In: ${section}`}</p>}
      {requirement === undefined || title.includes(requirement) ? null : (
        <p className="muted">{t`The job asks for: ${requirement}`}</p>
      )}
      {finding.decision === undefined ? null : (
        <p className="shared-review-decision">
          <strong>{decisionText(finding.decision)}</strong>
          {finding.reason === undefined ? null : <> · {finding.reason}</>}
        </p>
      )}
    </li>
  );
}

/**
 * A shared review as its reader sees it: the CV on its sheet and the reviewer's findings beside
 * it, or one at a time where there is no room for both. It holds no control that changes anything.
 * The Share window's preview shows this same view.
 */
export function SharedReviewView({ review }: { readonly review: SharedReview }) {
  const id = useId();
  const [part, setPart] = useState<"cv" | "findings">("cv");
  const findings = orderedFindings(review.findings);
  const count = findings.length;
  const titles = new Map(review.sections.map((section) => [section.id, section.title]));
  return (
    <div className="shared-review" data-part={part}>
      <fieldset className="shared-review-parts">
        <legend className="sr-only">{t`Show`}</legend>
        <button type="button" aria-pressed={part === "cv"} onClick={() => setPart("cv")}>
          {t`CV`}
        </button>
        <button
          type="button"
          aria-pressed={part === "findings"}
          onClick={() => setPart("findings")}
        >
          {t`Findings · ${count}`}
        </button>
      </fieldset>
      <div className="shared-review-columns">
        <article className="shared-review-paper" aria-label={t`CV`}>
          {review.sections.map((section) => (
            <PaperSection
              key={section.id}
              section={section}
              contactHidden={!review.shows.contactDetails}
            />
          ))}
        </article>
        <section className="shared-review-findings" aria-labelledby={`${id}-findings`}>
          <h2 id={`${id}-findings`}>{t`Findings · ${count}`}</h2>
          {count === 0 ? (
            <p className="muted">{t`The reviewer found nothing to change.`}</p>
          ) : (
            <ul>
              {findings.map((finding) => (
                <FindingCard
                  key={finding.id}
                  finding={finding}
                  section={
                    finding.sectionId === undefined ? undefined : titles.get(finding.sectionId)
                  }
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
