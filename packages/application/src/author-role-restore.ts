import type { DraftArtifact } from "@draft-loop/schemas";

import { rolesMissingFromDraft } from "./author-role-presence.js";
import type { RoleFrame } from "./role-frame.js";
import { readsAsTitle } from "./role-frame-jobs.js";
import { roleHeaderIndex } from "./role-header-match.js";

/*
 * A dated role the writer left out of Experience is restored by code (#3893). The reviewed
 * profile states the role, its employer and its dates, so the role line needs no model: it is
 * added in career order, before the next older role the draft holds, and its claim cites the
 * candidate's sources of those facts. A role whose facts carry no source keeps its presence
 * finding. Runs under the same setting as the selection fill, before it, so a restored role can
 * receive its must-include accomplishments.
 */

export const roleRestoredCode = "experience-role-added";
export const restoredRoleBlockPrefix = "role-added-";

type Role = RoleFrame["roles"][number];
type Block = DraftArtifact["sections"][number]["blocks"][number];

const blockId = (role: Role) =>
  `${restoredRoleBlockPrefix}${role.subjectId.replace(/[^A-Za-z0-9-]+/gu, "-")}`;

/** The role's title when it reads as one; a narrated sentence is no title for a CV line (#3981). */
const titleOf = (role: Role): string | undefined =>
  role.role !== undefined && role.employer !== undefined && !readsAsTitle(role.role)
    ? undefined
    : role.role;

/** The role line as a CV writes it: title and employer, then the dates the profile states. */
export const restoredRoleLine = (role: Role): string =>
  `${[titleOf(role), role.employer].filter((part) => part !== undefined).join(", ")} | ${role.dates}`;

/** Where the role line goes: before the next older role the draft holds, else after the roles. */
function insertIndex(
  blocks: readonly Block[],
  older: readonly Role[],
  roles: readonly Role[],
): number {
  for (const role of older) {
    const header = roleHeaderIndex(blocks, role, roles);
    if (header !== undefined) return header;
  }
  // Loose text after the last bullet (a stray skills line) stays last.
  let end = blocks.length;
  while (end > 0 && blocks[end - 1]?.type !== "bullet") end -= 1;
  return end === 0 ? blocks.length : end;
}

/** The candidate's sources of a role, as a claim cites them. */
export const profileEvidence = (role: Role): DraftArtifact["claims"][number]["evidence"] =>
  (role.sources ?? []).slice(0, 6).map(({ sourceId, versionId, excerpt }) => ({
    sourcePath: `career-profile/source/${sourceId}`,
    locator: `version:${versionId}`,
    excerpt,
  }));

/** The role line as a block of the draft, with a claim citing the candidate's sources. */
export function restoredRoleBlock(
  role: Role,
  sectionId: string,
): { readonly block: Block; readonly claim: DraftArtifact["claims"][number] } {
  const id = blockId(role);
  const text = restoredRoleLine(role);
  return {
    block: { id, type: "paragraph", text, claimIds: [`claim-${id}`] },
    claim: {
      id: `claim-${id}`,
      text,
      sectionId,
      blockId: id,
      substantive: true,
      status: "unverified",
      evidence: profileEvidence(role),
    },
  };
}

export interface RoleRestoreResult {
  readonly artifact: DraftArtifact;
  readonly restored: readonly Role[];
}

/** The draft with every left-out dated role that has a source added to Experience as a role line. */
export function restoreMissingRoles(
  artifact: DraftArtifact,
  frame: RoleFrame,
  candidateInstructions = "",
): RoleRestoreResult {
  const sectionIndex = artifact.sections.findIndex((section) => section.kind === "experience");
  const section = artifact.sections[sectionIndex];
  if (section === undefined) return { artifact, restored: [] };
  const held = new Set(section.blocks.map(({ id }) => id));
  const missing = rolesMissingFromDraft(frame, artifact, candidateInstructions).filter(
    (role) => (role.sources?.length ?? 0) > 0 && !held.has(blockId(role)),
  );
  if (missing.length === 0) return { artifact, restored: [] };
  let blocks: Block[] = [...section.blocks];
  const claims: DraftArtifact["claims"] = [];
  // Oldest first, so each role finds the older ones, restored or not, already in place.
  for (const role of [...missing].reverse()) {
    const line = restoredRoleBlock(role, section.id);
    const older = frame.roles.slice(frame.roles.indexOf(role) + 1);
    const at = insertIndex(blocks, older, frame.roles);
    blocks = [...blocks.slice(0, at), line.block, ...blocks.slice(at)];
    claims.push(line.claim);
  }
  return {
    artifact: {
      ...artifact,
      sections: artifact.sections.map((current, index) =>
        index === sectionIndex ? { ...current, blocks } : current,
      ),
      claims: [...artifact.claims, ...claims],
    },
    restored: missing,
  };
}

/** One warning naming the role lines the app restored. */
export function roleRestoredFindings(restored: readonly Role[]) {
  if (restored.length === 0) return [];
  const one = restored.length === 1;
  return [
    {
      code: roleRestoredCode,
      category: "coverage" as const,
      severity: "warning" as const,
      message: `The writer left out ${restored.length} dated role${one ? "" : "s"} of your career profile. ${one ? "It was" : "They were"} restored in Experience as ${one ? "a role line" : "role lines"}: ${restored.map((role) => `"${restoredRoleLine(role)}"`).join("; ")}. Add detail or remove ${one ? "it" : "them"} in the draft if needed.`,
    },
  ];
}
