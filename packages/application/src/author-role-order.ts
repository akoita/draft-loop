import type { DraftArtifact } from "@draft-loop/schemas";
import { parseRoleDateRange, type RoleDate, roleDateAfter } from "@draft-loop/validation";

/*
 * Experience lists roles newest first (#3474), and the final checks block a draft that does not.
 * A writer, or a role line restored by code, can leave two roles in the wrong order, so the order
 * is fixed by code (#3918): each dated role header and every line under it move together, newest
 * end date first. Lines before the first dated header stay first, a role whose end cannot be
 * compared keeps its place, and the words are never changed. Runs under the selection fill
 * setting, after the roles and accomplishments are added.
 */

export const rolesReorderedCode = "experience-roles-reordered";

type Block = DraftArtifact["sections"][number]["blocks"][number];
type End = RoleDate | "ongoing";

const separator = " | ";

/** The end date of a role header written "… | <date range>", else undefined. */
function headerEnd(block: Block): End | undefined {
  if (block.type === "bullet") return undefined;
  const index = block.text.lastIndexOf(separator);
  if (index <= 0) return undefined;
  return parseRoleDateRange(block.text.slice(index + separator.length))?.end;
}

interface Group {
  readonly end: End;
  readonly blocks: readonly Block[];
}

/** The section's blocks with its dated role groups newest first; undefined when already in order. */
function reordered(blocks: readonly Block[]): Block[] | undefined {
  const lead: Block[] = [];
  const groups: { end: End; blocks: Block[] }[] = [];
  for (const block of blocks) {
    const end = headerEnd(block);
    if (end !== undefined) groups.push({ end, blocks: [block] });
    else if (groups.length === 0) lead.push(block);
    else groups.at(-1)?.blocks.push(block);
  }
  // Stable insertion: a group moves above another only when its end is surely later.
  const sorted: Group[] = [];
  let moved = false;
  for (const group of groups) {
    let at = sorted.length;
    while (at > 0 && roleDateAfter(group.end, (sorted[at - 1] as Group).end) === true) at -= 1;
    if (at < sorted.length) moved = true;
    sorted.splice(at, 0, group);
  }
  return moved ? [...lead, ...sorted.flatMap((group) => group.blocks)] : undefined;
}

export interface RoleOrderResult {
  readonly artifact: DraftArtifact;
  readonly reordered: boolean;
}

/** The draft with each Experience section's roles listed newest first. */
export function orderExperienceRoles(artifact: DraftArtifact): RoleOrderResult {
  let changed = false;
  const sections = artifact.sections.map((section) => {
    if (section.kind !== "experience") return section;
    const blocks = reordered(section.blocks);
    if (blocks === undefined) return section;
    changed = true;
    return { ...section, blocks };
  });
  return changed
    ? { artifact: { ...artifact, sections }, reordered: true }
    : { artifact, reordered: false };
}

/** One warning saying the app put the roles in date order. */
export function rolesReorderedFindings(reorderedRoles: boolean) {
  if (!reorderedRoles) return [];
  return [
    {
      code: rolesReorderedCode,
      category: "format" as const,
      severity: "warning" as const,
      message:
        "The writer listed some roles out of date order. The app moved them so Experience lists the most recent role first; their words did not change.",
    },
  ];
}
