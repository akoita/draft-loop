import type { ContextSnapshot } from "@draft-loop/domain";
import type { FactUsageSettings } from "@draft-loop/domain/fact-usage";
import type { AgentExecution } from "@draft-loop/orchestrator";
import type { CanonicalCandidateProfileStoragePort } from "@draft-loop/storage";

import { sectionFactsOf } from "./author-section-restore.js";
import { buildRoleFrame, type RoleFrame } from "./role-frame.js";
import { loadPinnedProfile } from "./run-profile-fact-retrieval.js";

type OutputFinding = NonNullable<AgentExecution<unknown>["outputFindings"]>[number];

/*
 * Every dated role appears in Experience (#3483). The role frame (#3536) lists each employment
 * of the run's reviewed profile; after each draft, a dated role that no Experience block names
 * is a blocking finding, so the revision restores it, at least as a role line. "Compress" never
 * means "drop". A role is named when a block holds every word of its employer (legal suffixes
 * aside), or of its title when the profile gives no employer. Undated roles are skipped, and so
 * is a role whose employer the candidate's own instructions name, since the words alone cannot
 * say whether they asked to drop it. A draft without an Experience section is left to the
 * required-section check. No model call.
 */

export const missingRoleCode = "experience-role-missing";

const legalSuffixes = new Set([
  "sa",
  "sas",
  "sasu",
  "sarl",
  "inc",
  "ltd",
  "llc",
  "gmbh",
  "corp",
  "plc",
  "ag",
  "bv",
  "co",
]);

function words(text: string): string[] {
  return (
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

/** The words that name a role: its employer's, else its title's; empty when it has neither. */
function nameWords(role: RoleFrame["roles"][number]): string[] {
  const named = role.employer ?? role.role;
  if (named === undefined) return [];
  const all = words(named);
  const kept = all.filter((word) => !legalSuffixes.has(word));
  return kept.length === 0 ? all : kept;
}

function names(block: ReadonlySet<string>, wanted: readonly string[]): boolean {
  return wanted.length > 0 && wanted.every((word) => block.has(word));
}

interface DraftShape {
  readonly sections: readonly {
    readonly kind: string;
    readonly blocks: readonly { readonly text: string }[];
  }[];
}

/** Whether a block of the draft names the role: every word of its employer, else of its title. */
export function blockNamesRole(text: string, role: RoleFrame["roles"][number]): boolean {
  return names(new Set(words(text)), nameWords(role));
}

/** The dated roles of the frame that no Experience block names, in the frame's order. */
export function rolesMissingFromDraft(
  frame: RoleFrame,
  artifact: DraftShape,
  candidateInstructions = "",
): readonly RoleFrame["roles"][number][] {
  const experience = artifact.sections.filter((section) => section.kind === "experience");
  if (experience.length === 0) return [];
  const blocks = experience.flatMap((section) =>
    section.blocks.map((block) => new Set(words(block.text))),
  );
  const instructed = new Set(words(candidateInstructions));
  return frame.roles.filter((role) => {
    if (role.range === undefined) return false;
    const wanted = nameWords(role);
    if (wanted.length === 0) return false;
    if (role.employer !== undefined && names(instructed, wanted)) return false;
    return !blocks.some((block) => names(block, wanted));
  });
}

/** The blocking findings for dated roles of the frame that the draft's Experience leaves out. */
export function missingRoleFindings(
  frame: RoleFrame,
  artifact: DraftShape,
  candidateInstructions = "",
): readonly OutputFinding[] {
  return rolesMissingFromDraft(frame, artifact, candidateInstructions).map((role) => {
    const label = [role.role, role.employer].filter((part) => part !== undefined).join(", ");
    return {
      code: missingRoleCode,
      category: "coverage",
      severity: "error",
      message: `Experience leaves out your role ${label} (${role.dates}). Every dated role appears, at least as a role line: request a revision to restore it.`,
    };
  });
}

/**
 * The run's role frame, read once from the pinned reviewed profile; undefined when the run pins
 * none or the read fails, so the check never fails a run.
 */
export function runRoleFrameLoader(
  storage: Partial<Pick<CanonicalCandidateProfileStoragePort, "getCanonicalCandidateProfile">>,
  workspaceId: string,
  context: Pick<ContextSnapshot, "candidateProfileReference"> | undefined,
  /** The run's usage levels (#3914); absent, or a failed read, restores no section. */
  usage?: () => Promise<FactUsageSettings>,
): (() => Promise<RoleFrame | undefined>) | undefined {
  const reference = context?.candidateProfileReference;
  if (reference === undefined) return undefined;
  let frame: Promise<RoleFrame | undefined> | undefined;
  return () => {
    frame ??= loadPinnedProfile(storage, workspaceId, reference).then(
      async (profile) => {
        const frame = buildRoleFrame(profile.facts);
        const levels = await usage?.().catch(() => undefined);
        return levels === undefined
          ? frame
          : { ...frame, sectionFacts: sectionFactsOf(profile.facts, levels) };
      },
      () => undefined,
    );
    return frame;
  };
}
