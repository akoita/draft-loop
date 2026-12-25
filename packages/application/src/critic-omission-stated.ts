import type { DraftArtifact } from "@draft-loop/schemas";

import type { OmissionCheckOmission } from "./critic-omission-check.js";
import { countsForPresence, significantWords } from "./cv-selection-presence.js";
import {
  distinctiveRoleWords,
  isRoleHeaderLine,
  negatesAction,
  numbersOf,
  underAnotherRole,
} from "./cv-selection-presence-qualifiers.js";

/*
 * Omissions the CV already states (#4074). The omission check quotes an accomplishment and says
 * the CV leaves it out, and it can be wrong: it reported "Run persistence, trace IDs, structured
 * logs, and token and cost tracking" of a CV with a line on "structured logs, trace IDs and token
 * and cost tracking". Such a finding blocks, and no revision can settle it, because there is
 * nothing to add. One line that holds nearly all of the quote's words and every number it gives
 * states it, unless the line denies it or belongs to another role.
 */

/** The share of a quoted accomplishment's significant words one line must hold to state it. */
export const statedOmissionWordShare = 0.8;

/** A quote with fewer significant words is too generic to compare by its words. */
const minimumQuoteWords = 5;

/** The omissions left once those a single line of the CV already states are taken out. */
export function omissionsTheCvLacks(
  omissions: readonly OmissionCheckOmission[],
  artifact: Pick<DraftArtifact, "sections">,
): readonly OmissionCheckOmission[] {
  const roleWords = distinctiveRoleWords(omissions);
  const lines = artifact.sections.filter(countsForPresence).flatMap(({ blocks }) => {
    let header: ReadonlySet<string> | undefined;
    return blocks.map((block) => {
      const words = new Set(significantWords(block.text));
      if (isRoleHeaderLine(block)) header = words;
      return { text: block.text, words, header, numbers: numbersOf(block.text) };
    });
  });
  return omissions.filter(({ accomplishment, role }) => {
    const quoted = significantWords(accomplishment);
    if (quoted.length < minimumQuoteWords) return true;
    const quotedWords = new Set(quoted);
    const numbers = [...numbersOf(accomplishment)];
    return !lines.some(
      (line) =>
        quoted.filter((word) => line.words.has(word)).length >=
          quoted.length * statedOmissionWordShare &&
        numbers.every((number) => line.numbers.has(number)) &&
        !negatesAction(line.text, quotedWords) &&
        !underAnotherRole(role, line.header, roleWords),
    );
  });
}
