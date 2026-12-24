import { t } from "@lingui/core/macro";
/**
 * How the Career profile page shows a fact's text and where it comes from, for both the plain list
 * and the full detail view.
 */
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";
import { humanizeProfileFieldLabel, truncateProfileText } from "./profile-presentation.js";

const absoluteUrlPattern = /\b(?:https?|ftp):\/\/[^\s<>"']+/giu;

/** Keep URL-looking content out of renderer text except approved-link fact values. */
export function safeCanonicalCandidateProfileText(value: string, allowUrl = false): string {
  return allowUrl ? value : value.replace(absoluteUrlPattern, "[link omitted]");
}

export function ProvenanceList({
  label,
  references,
}: {
  readonly label: string;
  readonly references: CanonicalCandidateProfileFactResult["provenance"];
}) {
  return (
    <fieldset className="profile-provenance" aria-label={label}>
      {references.map((reference) => (
        <dl className="profile-provenance-entry" key={JSON.stringify(reference)}>
          <div>
            <dt>{t`Store`}</dt>
            <dd>{safeCanonicalCandidateProfileText(reference.storeId)}</dd>
          </div>
          <div>
            <dt>{t`CKB`}</dt>
            <dd>{safeCanonicalCandidateProfileText(reference.knowledgeBaseId)}</dd>
          </div>
          <div>
            <dt>{t`Source`}</dt>
            <dd>{safeCanonicalCandidateProfileText(reference.sourceId)}</dd>
          </div>
          <div>
            <dt>{t`Version`}</dt>
            <dd>{safeCanonicalCandidateProfileText(reference.versionId)}</dd>
          </div>
          <div>
            <dt>{t`Kind`}</dt>
            <dd>{reference.kind}</dd>
          </div>
        </dl>
      ))}
    </fieldset>
  );
}

export function describeReferencedFact(
  fact: CanonicalCandidateProfileFactResult | undefined,
): string {
  if (fact === undefined) return t`unavailable fact`;
  const label = safeCanonicalCandidateProfileText(humanizeProfileFieldLabel(fact.field));
  const value = safeCanonicalCandidateProfileText(fact.value);
  return `${truncateProfileText(label)}: ${truncateProfileText(value)}`;
}
