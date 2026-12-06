import { t } from "@lingui/core/macro";
import {
  type JobReadingAspectResult,
  type JobReadingResult,
  jobReadingAspects,
  jobReadingClassLabel,
  jobReadingSentenceGroups,
} from "./opportunity-job-reading.js";

function AspectValue({ aspect }: { readonly aspect: JobReadingAspectResult }) {
  return aspect.basis === "quoted" ? (
    <>
      <p className="brief-item-copy">{aspect.value}</p>
      <figure className="brief-excerpt">
        <figcaption className="brief-excerpt-label">{t`From the job text`}</figcaption>
        <blockquote className="brief-excerpt-quote">{aspect.excerpt}</blockquote>
      </figure>
    </>
  ) : (
    <p className="brief-item-copy">
      {aspect.value} <span className="brief-inferred-tag">{t`Inferred`}</span>
    </p>
  );
}

/** How the brief read the whole posting: the role's aspects, implied expectations, classed sentences. */
export function JobReadingSection({ reading }: { readonly reading: JobReadingResult }) {
  const groups = jobReadingSentenceGroups(reading);
  return (
    <section aria-labelledby="brief-reading-title">
      <h3 className="brief-heading" id="brief-reading-title">
        {t`How Redakloop read the job`}
      </h3>
      <dl className="brief-reading-aspects">
        {jobReadingAspects(reading).map(({ key, label, aspect }) => (
          <div className="brief-reading-aspect" key={key}>
            <dt>{label}</dt>
            <dd>
              <AspectValue aspect={aspect} />
            </dd>
          </div>
        ))}
      </dl>
      {reading.impliedExpectations.length === 0 ? null : (
        <>
          <p className="setup-note">
            {t`Implied by the job text. Guidance only: they never count as requirements.`}
          </p>
          <ul className="brief-list">
            {reading.impliedExpectations.map((expectation) => (
              <li className="brief-item" key={expectation.id}>
                <p className="brief-item-copy">{expectation.text}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      <details className="brief-reading-sentences">
        <summary>
          {t`Every sentence of the job text, by kind (${reading.sentences.length})`}
        </summary>
        {groups.map(({ sentenceClass, sentences }) => (
          <div className="brief-reading-group" key={sentenceClass}>
            <h4 className="brief-excerpt-label">
              {jobReadingClassLabel(sentenceClass)} ({sentences.length})
            </h4>
            <ul className="brief-reading-list">
              {sentences.map((sentence) => (
                <li key={sentence.id}>{sentence.text}</li>
              ))}
            </ul>
          </div>
        ))}
      </details>
    </section>
  );
}
