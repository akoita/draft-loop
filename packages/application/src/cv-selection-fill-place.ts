import type { DraftArtifact } from "@draft-loop/schemas";

import type { SelectionFill } from "./cv-selection-fill.js";
import {
  holdsWords,
  type NamedRole,
  roleHeaderIndex,
  roleLastIndex,
  roleWords,
} from "./role-header-match.js";

/*
 * Where the app puts a chosen accomplishment the writer left out (#3891, #3899, #4000). A line
 * says who the work was done for by where it stands, so it goes only under its own role or its
 * own project. Tool names shared with another job's lines are never a reason to put it there.
 */

type Sections = DraftArtifact["sections"];
type Block = Sections[number]["blocks"][number];

/** The jobs a draft's headers can name: the profile's when known, else those of the fills. */
export function knownRoles(
  fills: readonly SelectionFill[],
  roles: readonly NamedRole[],
): readonly NamedRole[] {
  const known = new Map(roles.map((role) => [role.subjectId, role]));
  for (const { subjectId, role, employer } of fills) {
    if (role === undefined && employer === undefined) continue;
    const key = subjectId ?? `${role ?? ""}|${employer ?? ""}`;
    if (!known.has(key)) known.set(key, { subjectId, role, employer });
  }
  return [...known.values()];
}

/** The last line of the fill's role in Experience, or undefined when the draft does not hold it. */
export function rolePlace(
  sections: Sections,
  fill: SelectionFill,
  roles: readonly NamedRole[],
): Block | undefined {
  const role = roles.find(
    ({ subjectId, employer }) =>
      subjectId !== undefined && subjectId === fill.subjectId && employer === fill.employer,
  ) ?? { subjectId: fill.subjectId, role: fill.role, employer: fill.employer };
  for (const section of sections) {
    if (section.kind !== "experience") continue;
    const header = roleHeaderIndex(section.blocks, role, roles);
    if (header !== undefined) {
      return section.blocks[roleLastIndex(section.blocks, header, role, roles)];
    }
  }
  return undefined;
}

/** Product, tool and version names of a text: words with a capital or a digit, past the first. */
function names(text: string): Set<string> {
  const tokens = text.normalize("NFKD").match(/[\p{L}\p{N}][\p{L}\p{N}.+#-]*/gu) ?? [];
  return new Set(
    tokens
      .slice(1)
      .filter((token) => token.length >= 3 && /[\p{Lu}\p{N}]/u.test(token))
      .map((token) => token.toLowerCase().replace(/[.-]+$/u, "")),
  );
}

const groupEnd = (blocks: readonly Block[], index: number): Block => {
  let last = index;
  while (blocks[last + 1]?.type === "bullet") last += 1;
  return blocks[last] as Block;
};

/**
 * Where project work goes: under the line that names its project, in Projects or Experience. A
 * project the profile does not name goes after the group of the Projects section that shares the
 * most product names with it, at least two. Otherwise it has no place among the draft's lines.
 */
export function projectPlace(sections: Sections, fill: SelectionFill): Block | undefined {
  if (fill.project !== undefined) {
    const wanted = roleWords(fill.project.text);
    for (const kind of ["projects", "experience"]) {
      for (const section of sections) {
        if (section.kind !== kind) continue;
        const heading = section.blocks.findIndex(
          (block) =>
            (kind === "projects" || block.type !== "bullet") && holdsWords(block.text, wanted),
        );
        if (heading >= 0) return groupEnd(section.blocks, heading);
      }
    }
    return undefined;
  }
  const wanted = names(fill.action.value);
  let best: { readonly block: Block; readonly shared: number } | undefined;
  for (const section of sections) {
    if (section.kind !== "projects") continue;
    section.blocks.forEach((block, index) => {
      const held = names(block.text);
      const shared = [...wanted].filter((name) => held.has(name)).length;
      if (shared < 2 || (best !== undefined && shared <= best.shared)) return;
      best = { block: groupEnd(section.blocks, index), shared };
    });
  }
  return best?.block;
}
