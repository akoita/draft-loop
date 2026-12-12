import { plural, t } from "@lingui/core/macro";

import type { ApplicationSummaryView } from "./application-contract.js";
import type { NextForYouView } from "./next-for-you-model.js";
import { applicationCardStatus, applicationStageAction } from "./next-step.js";

type Strip = Extract<NextForYouView, { kind: "strip" }>;

/** The applications the strip leaves out, in one line, so the person knows none is lost. */
function notListed(view: Strip): string | null {
  const parts: string[] = [];
  if (view.writing > 0) {
    parts.push(
      plural(view.writing, {
        one: "# draft being written",
        other: "# drafts being written",
      }),
    );
  }
  if (view.downloaded > 0) {
    parts.push(plural(view.downloaded, { one: "# downloaded", other: "# downloaded" }));
  }
  if (parts.length === 0) return null;
  const list = parts.join(", ");
  return t`Not listed, nothing to do there: ${list}.`;
}

/**
 * Next for you on Home (#3821): one row per application that waits for the person, with the same
 * status chip as its card and the same sentence as every other guidance surface.
 */
export function NextForYou({
  view,
  onOpenApplication,
  onShowNeedsYou,
}: {
  readonly view: Strip;
  readonly onOpenApplication: (application: ApplicationSummaryView) => void;
  /** Opens the Applications list on its Needs you filter; absent hides the link. */
  readonly onShowNeedsYou?: (() => void) | undefined;
}) {
  const count = plural(view.waiting, { one: "# application", other: "# applications" });
  const rest = notListed(view);
  return (
    <section className="getting-started next-for-you" aria-labelledby="next-for-you-title">
      <div className="getting-started-head">
        <h2 id="next-for-you-title">{t`Next for you`}</h2>
        <span className="meta-chip">{count}</span>
        {onShowNeedsYou === undefined ? null : (
          <button type="button" className="link-action" onClick={onShowNeedsYou}>
            {t`Show all in Applications`}
          </button>
        )}
      </div>
      <ul className="getting-started-steps">
        {view.rows.map(({ application, stage }, index) => {
          const status = applicationCardStatus(application);
          const { name } = application;
          return (
            <li
              key={application.id}
              className={`getting-started-step next-for-you-row${index === 0 ? " is-current" : ""}`}
            >
              <span className={`home-chip home-chip-${status.tone}`}>{status.label}</span>
              <div className="getting-started-text">
                <strong>{name}</strong>
                <p>{applicationStageAction(stage)}</p>
              </div>
              <button
                type="button"
                className={index === 0 ? "button button-primary" : "button button-outline"}
                aria-label={t`Open ${name}`}
                onClick={() => onOpenApplication(application)}
              >
                {t`Open`}
              </button>
            </li>
          );
        })}
      </ul>
      {rest === null ? null : <p className="next-for-you-rest">{rest}</p>}
    </section>
  );
}
