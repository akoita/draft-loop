import {
  isTitleBlockSection,
  layoutSectionBlocks,
  type profileFromTemplate,
} from "@draft-loop/rendering";
import type { DraftArtifact } from "@draft-loop/schemas";

/*
 * What a shortening request must leave under each role (#3796). A replay of the request on a
 * three-page CV brought it to two pages, but both models deleted every line under the two
 * oldest roles, so their header lines stood alone on the page. A role keeps at least one bullet,
 * or one line when it has no bullet, whatever the request returns.
 */

type LayoutProfile = ReturnType<typeof profileFromTemplate>;
type Section = DraftArtifact["sections"][number];

/** The texts of a section's role header lines, as the exported layout reads them. */
export function roleHeaderTexts(section: Section, profile: LayoutProfile): ReadonlySet<string> {
  if (isTitleBlockSection(section)) return new Set();
  return new Set(
    layoutSectionBlocks(section, profile)
      .filter(({ kind }) => kind === "role")
      .map(({ text }) => text),
  );
}

/** One role of the draft: the blocks under its header line, up to the next role's. */
export interface RoleEntry {
  readonly blocks: readonly { readonly id: string; readonly bullet: boolean }[];
}

/** Every role of the draft that has at least one block under its header line. */
export function roleEntries(
  artifact: Pick<DraftArtifact, "sections">,
  profile: LayoutProfile,
): readonly RoleEntry[] {
  return artifact.sections.flatMap((section) => {
    const headers = roleHeaderTexts(section, profile);
    const entries: { id: string; bullet: boolean }[][] = [];
    let current: { id: string; bullet: boolean }[] | undefined;
    for (const block of section.blocks) {
      if (block.type !== "bullet" && headers.has(block.text)) {
        current = [];
        entries.push(current);
      } else {
        current?.push({ id: block.id, bullet: block.type === "bullet" });
      }
    }
    return entries.filter((blocks) => blocks.length > 0).map((blocks) => ({ blocks }));
  });
}

/** The blocks a role cannot all lose: its bullets, or all its lines when it has no bullet. */
function mustKeepOne(entry: RoleEntry): readonly { readonly id: string }[] {
  const bullets = entry.blocks.filter(({ bullet }) => bullet);
  return bullets.length > 0 ? bullets : entry.blocks;
}

/** The blocks that are the last thing a role has to show: a request is told they stay. */
export function soleRoleBlockIds(entries: readonly RoleEntry[]): ReadonlySet<string> {
  return new Set(
    entries.flatMap((entry) => {
      const blocks = mustKeepOne(entry);
      return blocks.length === 1 ? blocks.map(({ id }) => id) : [];
    }),
  );
}

/**
 * Of the blocks a patch deletes, those to spare so that no role is emptied: where a patch deletes
 * every bullet of a role, or every line of a role without bullets, its first one stays.
 */
export function roleBlocksToSpare(
  entries: readonly RoleEntry[],
  deleted: ReadonlySet<string>,
): ReadonlySet<string> {
  return new Set(
    entries.flatMap((entry) => {
      const blocks = mustKeepOne(entry);
      const first = blocks[0];
      return first !== undefined && blocks.every(({ id }) => deleted.has(id)) ? [first.id] : [];
    }),
  );
}
