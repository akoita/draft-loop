import { type ReactNode, useState } from "react";
import type { OpportunityLatestResult } from "./bridge.js";
import type { JobRequirementsExtractionBinding } from "./job-requirements-extraction.js";
import { extractionPending } from "./start-requirements-model.js";

/** Redakloop at work on the job ad: a page being scanned, beside what it does and for how long. */
export function JobReadingProgress({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="job-reading" role="status">
      <span className="job-reading-page" aria-hidden="true">
        <span className="job-reading-scan" />
      </span>
      <div className="job-reading-text">
        <strong>{title}</strong>
        <p className="setup-note">{children}</p>
      </div>
    </div>
  );
}

/**
 * Whether Redakloop is reading the job now: from the moment an extraction is asked for until the
 * service has filled the brief. The returned binding is the one to extract with.
 */
export function useJobReading(
  binding: JobRequirementsExtractionBinding | undefined,
  latest: OpportunityLatestResult | undefined,
): {
  readonly binding: JobRequirementsExtractionBinding | undefined;
  readonly reading: boolean;
} {
  const [requests, setRequests] = useState(0);
  const reading = requests > 0 || extractionPending(latest);
  const createOpportunity = binding?.createOpportunity;
  if (binding === undefined || createOpportunity === undefined) return { binding, reading };
  return {
    reading,
    binding: {
      ...binding,
      createOpportunity: async (input) => {
        setRequests((count) => count + 1);
        try {
          return await createOpportunity(input);
        } finally {
          setRequests((count) => count - 1);
        }
      },
    },
  };
}
