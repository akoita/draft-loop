import { t } from "@lingui/core/macro";
import { useEffect, useRef } from "react";

import type { OpportunityLatestBrief, OpportunityRecordResult } from "./bridge.js";
import type { BriefOperations } from "./opportunity-brief-review-model.js";

/** The longest name an application keeps. */
const nameLimit = 120;

/**
 * True for the name Redakloop gives an application made from a job page before it has read the
 * page, "Job at example.com", in either screen language. Every job from one site shares it.
 */
export function isSiteName(name: string): boolean {
  return /^(?:Job at|Offre sur) [^\s.]+(?:\.[^\s.]+)+$/u.test(name.trim());
}

/** "Platform engineer at Acme" from a read job ad, or whichever of the two it names. */
export function nameFromBrief(
  record: Pick<OpportunityRecordResult, "role" | "employer">,
): string | undefined {
  const role = record.role?.value.replace(/\s+/gu, " ").trim() ?? "";
  const employer = record.employer?.value.replace(/\s+/gu, " ").trim() ?? "";
  const name = role !== "" && employer !== "" ? t`${role} at ${employer}` : role || employer;
  if (name === "") return undefined;
  return name.length <= nameLimit ? name : `${name.slice(0, nameLimit - 1).trimEnd()}…`;
}

/** The open application's name and how to change it. */
export interface ApplicationNaming {
  readonly name: string;
  readonly onRename: (name: string) => Promise<void>;
}

/**
 * Gives the application the job's title and employer from one read brief. `current` answers the
 * name at that moment: the person may have typed one while the ad loaded, and theirs stays. A
 * failure keeps the name as it is.
 */
export async function renameFromBrief(
  operations: Pick<BriefOperations, "getOpportunity">,
  brief: Pick<OpportunityLatestBrief, "briefId" | "version">,
  current: () => ApplicationNaming | undefined,
): Promise<void> {
  try {
    const next = nameFromBrief(await operations.getOpportunity(brief.briefId, brief.version));
    const naming = current();
    if (next !== undefined && naming !== undefined && isSiteName(naming.name)) {
      await naming.onRename(next);
    }
  } catch {
    // The site's name stays, and the person can rename it.
  }
}

/**
 * On the simple path (`enabled`), replaces a job page's site name once its ad has been read
 * (#4119), once per brief version. The page is mounted per application, so the brief and the name
 * always belong together.
 */
export function useNameFromReadJob(
  latestBrief: OpportunityLatestBrief | null | undefined,
  operations: Pick<BriefOperations, "getOpportunity"> | undefined,
  naming: ApplicationNaming | undefined,
  enabled: boolean,
): void {
  const tried = useRef<string | null>(null);
  const current = useRef({ operations, naming });
  current.current = { operations, naming };
  const briefId = latestBrief?.briefId;
  const version = latestBrief?.version;
  const wanted =
    enabled &&
    naming !== undefined &&
    isSiteName(naming.name) &&
    latestBrief != null &&
    latestBrief.extraction === undefined;
  useEffect(() => {
    const available = current.current.operations;
    if (!wanted || available === undefined || briefId === undefined || version === undefined)
      return;
    const key = `${briefId}:${version}`;
    if (tried.current === key) return;
    tried.current = key;
    void renameFromBrief(available, { briefId, version }, () => current.current.naming);
  }, [wanted, briefId, version]);
}
