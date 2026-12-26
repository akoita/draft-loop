import { applicationNameFromJob } from "@draft-loop/domain/application-job-name";
import { useEffect, useRef } from "react";

import type { ApplicationJobResult } from "./application-job-contract.js";
import type { OpportunityLatestBrief, OpportunityRecordResult } from "./bridge.js";
import type { BriefOperations } from "./opportunity-brief-review-model.js";
import { nameFromJobText } from "./simple-path-application.js";

/**
 * True for the name Redakloop gives an application made from a job page before it has read the
 * page, "Job at example.com", in either screen language. Every job from one site shares it.
 */
export function isSiteName(name: string): boolean {
  return /^(?:Job at|Offre sur) [^\s.]+(?:\.[^\s.]+)+$/u.test(name.trim());
}

/** "Acme - Platform engineer" from a read job ad, or whichever of the two it names. */
export function nameFromBrief(
  record: Pick<OpportunityRecordResult, "role" | "employer">,
  location?: string,
): string | undefined {
  return applicationNameFromJob({
    role: record.role?.value,
    employer: record.employer?.value,
    location,
  });
}

/** The open application's name and how to change it. */
export interface ApplicationNaming {
  readonly name: string;
  readonly onRename: (name: string) => Promise<void>;
}

/** Reads the job the open application keeps: whether its ad was pasted, and where the job is. */
export type ReadJob = () => Promise<Pick<ApplicationJobResult, "origin" | "text">>;

/** True when Redakloop gave this name itself: the page's site, or a pasted ad's first line. */
function givenByRedakloop(name: string, job: Awaited<ReturnType<ReadJob>> | undefined): boolean {
  if (isSiteName(name)) return true;
  return job?.origin === "pasted-text" && nameFromJobText(job.text ?? "") === name.trim();
}

/**
 * Gives the application the job's employer and title from one read brief. `current` answers the
 * name at that moment: the person may have typed one while the ad loaded, and theirs stays. A
 * failure keeps the name as it is.
 */
export async function renameFromBrief(
  operations: Pick<BriefOperations, "getOpportunity">,
  brief: Pick<OpportunityLatestBrief, "briefId" | "version">,
  current: () => ApplicationNaming | undefined,
  readJob?: ReadJob,
): Promise<void> {
  try {
    const before = current()?.name;
    if (before === undefined) return;
    const job = await readJob?.().catch(() => undefined);
    if (!givenByRedakloop(before, job)) return;
    // A job page's saved text names the place on its own line, so a title can lose it.
    const location = /^Location: (.+)$/mu.exec(job?.text ?? "")?.[1];
    const next = nameFromBrief(
      await operations.getOpportunity(brief.briefId, brief.version),
      location,
    );
    const naming = current();
    if (next !== undefined && next !== before && naming?.name === before) {
      await naming.onRename(next);
    }
  } catch {
    // The name stays, and the person can change it.
  }
}

/**
 * On the simple path (`enabled`), replaces the name Redakloop gave from the page's site or the
 * ad's first line once the ad has been read (#4119), once per brief version. The page is mounted
 * per application, so the brief and the name always belong together.
 */
export function useNameFromReadJob(
  latestBrief: OpportunityLatestBrief | null | undefined,
  operations: Pick<BriefOperations, "getOpportunity"> | undefined,
  naming: ApplicationNaming | undefined,
  enabled: boolean,
  readJob?: ReadJob,
): void {
  const tried = useRef<string | null>(null);
  const current = useRef({ operations, naming, readJob });
  current.current = { operations, naming, readJob };
  const briefId = latestBrief?.briefId;
  const version = latestBrief?.version;
  const wanted =
    enabled && naming !== undefined && latestBrief != null && latestBrief.extraction === undefined;
  useEffect(() => {
    const available = current.current.operations;
    if (!wanted || available === undefined || briefId === undefined || version === undefined)
      return;
    const key = `${briefId}:${version}`;
    if (tried.current === key) return;
    tried.current = key;
    void renameFromBrief(
      available,
      { briefId, version },
      () => current.current.naming,
      current.current.readJob,
    );
  }, [wanted, briefId, version]);
}
