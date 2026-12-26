import type { CanonicalCandidateProfileFact } from "@draft-loop/domain";
import { parseRoleDateRange, type RoleDateRange, roleDateAfter } from "@draft-loop/validation";
import type { SectionFact } from "./author-section-restore.js";
import { readsAsName, withRestatedJobs } from "./role-frame-jobs.js";

/*
 * The role frame (#3536): every employment in the run's reviewed profile, with its role,
 * employer and dates, in the order a CV lists them. A subject is an employment when a role or
 * employer fact names it. Dated roles come newest first by end date, then by start date; a role
 * whose dates cannot be read keeps its profile order after the dated ones and is flagged, so the
 * order is never guessed. A job that several documents state keeps one title, employer and dates
 * (role-frame-jobs.ts). No model call: the frame is read from facts the candidate reviewed.
 */

export interface RoleFrameEntry {
  readonly subjectId: string;
  readonly role?: string | undefined;
  readonly employer?: string | undefined;
  /** The date fact as the profile states it. */
  readonly dates?: string | undefined;
  readonly range?: RoleDateRange | undefined;
  /** Facts that place the role: role, employer and dates. */
  readonly factIds: readonly string[];
  /** The subject that states this same job in full, whose title, employer and dates it takes. */
  readonly restates?: string;
  /** The candidate's own sources of those facts, when the facts read carry them (#3893). */
  readonly sources?: readonly RoleFrameSource[];
}

/** One passage of the candidate's material that states a placing fact. */
export interface RoleFrameSource {
  readonly sourceId: string;
  readonly versionId: string;
  readonly excerpt: string;
}

export interface RoleFrame {
  readonly roles: readonly RoleFrameEntry[];
  /** Subjects whose dates could not be read; they follow the dated roles. */
  readonly undatedSubjectIds: readonly string[];
  /**
   * The profile facts a left-out required section is written from (#3914), read with the frame so
   * the pinned profile is loaded once; absent restores no section.
   */
  readonly sectionFacts?: readonly SectionFact[];
}

type FrameFact = Pick<CanonicalCandidateProfileFact, "id" | "category" | "subjectId" | "value"> & {
  readonly provenance?:
    | readonly {
        readonly sourceId: string;
        readonly versionId: string;
        readonly kind: string;
        readonly quote?: string | undefined;
      }[]
    | undefined;
};

const sourcesOf = (facts: readonly FrameFact[]): readonly RoleFrameSource[] =>
  facts.flatMap((fact) =>
    (fact.provenance ?? [])
      .filter(({ kind }) => kind === "candidate-provided")
      .map(({ sourceId, versionId, quote }) => ({
        sourceId,
        versionId,
        excerpt: quote ?? fact.value,
      })),
  );

const placingCategories = new Set(["role", "employer", "date"]);

/** Newest first: by end, then by start; undefined when the dates cannot tell. */
function newerFirst(left: RoleDateRange, right: RoleDateRange): number {
  const byEnd = roleDateAfter(left.end, right.end);
  if (byEnd !== undefined) return byEnd ? -1 : 1;
  const byStart = roleDateAfter(left.start, right.start);
  if (byStart !== undefined) return byStart ? -1 : 1;
  return 0;
}

export function buildRoleFrame(facts: readonly FrameFact[]): RoleFrame {
  const subjects: string[] = [];
  for (const fact of facts) {
    if (fact.subjectId === undefined || subjects.includes(fact.subjectId)) continue;
    if (fact.category === "role" || fact.category === "employer") subjects.push(fact.subjectId);
  }
  const stated = subjects.map((subjectId): RoleFrameEntry => {
    const placing = facts.filter(
      (fact) => fact.subjectId === subjectId && placingCategories.has(fact.category),
    );
    const stating = (category: string) => placing.filter((fact) => fact.category === category);
    const first = (category: string) => stating(category)[0]?.value.trim() || undefined;
    // A profile can file a sentence about the company, or about the role, beside its name.
    const named = (category: string) =>
      stating(category)
        .find(({ value }) => readsAsName(value))
        ?.value.trim() || first(category);
    const dates = first("date");
    const range = dates === undefined ? undefined : parseRoleDateRange(dates);
    return {
      subjectId,
      role: named("role"),
      employer: named("employer"),
      dates,
      range,
      factIds: placing.map((fact) => fact.id),
      ...(sourcesOf(placing).length === 0 ? {} : { sources: sourcesOf(placing) }),
    };
  });
  const entries = withRestatedJobs(stated);
  const dated = entries.filter((entry) => entry.range !== undefined);
  const undated = entries.filter((entry) => entry.range === undefined);
  // Array.prototype.sort is stable, so roles the dates cannot order keep their profile order.
  dated.sort((left, right) =>
    newerFirst(left.range as RoleDateRange, right.range as RoleDateRange),
  );
  return {
    roles: [...dated, ...undated],
    undatedSubjectIds: undated.map((entry) => entry.subjectId),
  };
}
