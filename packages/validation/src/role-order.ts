/*
 * Experience lists roles newest first (#3474). A role header ends with a " | <date range>"
 * segment, the form the author writes and the layout right-aligns (rendering's role-header.ts
 * reads the same form). Each dated role is compared with the dated role before it by end date,
 * an ongoing role being the newest: a role that ended later than the one above it is out of
 * order. Undated headers are skipped, and a comparison that needs a month neither side gives
 * is skipped, so the check never guesses an order.
 */

import type { DraftArtifact } from "@draft-loop/schemas";

import { parseRoleDateRange, type RoleDate, roleDateAfter } from "./role-dates.js";

export interface RoleOrderIssue {
  readonly code: "experience-out-of-order";
  readonly message: string;
  readonly sectionId: string;
  readonly blockId: string;
}

const roleSeparator = " | ";
/** The end of a " | <range>" date segment, or undefined when the segment is not a range. */
export function roleEnd(header: string): RoleDate | "ongoing" | undefined {
  const index = header.lastIndexOf(roleSeparator);
  if (index <= 0) return undefined;
  return parseRoleDateRange(header.slice(index + roleSeparator.length))?.end;
}

export function findRoleOrderIssues(artifact: Pick<DraftArtifact, "sections">): RoleOrderIssue[] {
  const issues: RoleOrderIssue[] = [];
  for (const section of artifact.sections) {
    if (section.kind !== "experience") continue;
    let previous: { readonly end: RoleDate | "ongoing" } | undefined;
    for (const block of section.blocks) {
      if (block.type === "bullet") continue;
      const end = roleEnd(block.text);
      if (end === undefined) continue;
      if (previous !== undefined && roleDateAfter(end, previous.end) === true) {
        issues.push({
          code: "experience-out-of-order",
          message:
            "Experience is not newest first: this role ended after the role listed above it. List roles by end date, the most recent first.",
          sectionId: section.id,
          blockId: block.id,
        });
      }
      previous = { end };
    }
  }
  return issues;
}
