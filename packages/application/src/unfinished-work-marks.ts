import { lineConcepts } from "@draft-loop/domain/line-concepts";

/*
 * What a source calls unfinished (#4165). A mark counts only where it is written as a status: in
 * brackets, after a dash or "status:", or as what the sentence says of its subject. "Set
 * work-in-progress limits" is an achievement, not a status. Staging and prototype wording says
 * where work ran, not that it is unfinished, so it is no mark here.
 */

export type UnfinishedStatus = "in-progress" | "planned";

const inProgress =
  "(?:still |currently |encore |toujours )?(?:work[- ]in[- ]progress|in progress|wip|unfinished|not (?:yet )?(?:finished|complete|completed)|incomplete|under (?:development|construction)|en cours(?: de (?:développement|réalisation|construction))?|en développement|en construction|(?:pas encore|non) (?:terminée?s?|finie?s?|achevée?s?)|inachevée?s?)";
const planned =
  "(?:still |encore |toujours )?(?:planned|not (?:yet )?started|upcoming|à venir|prévue?s?|planifiée?s?|pas encore commencée?s?)";
/** A date or a short note may follow the status inside its brackets. */
const note = "(?:[ ,;:–-][^()[\\]]{0,40})?";
const status = `(?:(?<progress>${inProgress})|(?<planned>${planned}))`;

/** The forms a status takes, the most explicit first. */
const markForms: readonly RegExp[] = [
  new RegExp(`[([]\\s*(?:status\\s*:\\s*|statut\\s*:\\s*)?${status}${note}\\s*[)\\]]`, "iu"),
  new RegExp(`\\b(?:status|statut)\\s*:\\s*${status}(?![\\p{L}-])`, "iu"),
  new RegExp(`\\s[–—-]\\s+${status}\\s*(?=$|[.:;])`, "iu"),
  new RegExp(`\\b(?:is|are|remains?|est|sont|reste|restent)\\s+${status}\\s*(?=$|[.,;:])`, "iu"),
];

/** Words that tell the reader the work goes on wherever they stand, the app's labels included. */
const ongoing =
  /(?<![\p{L}-])(?:in progress|under development|ongoing|wip|en cours|en développement|en construction|in arbeit|en curso|進行中)(?![\p{L}-])/iu;
/** The app's labels for planned work in the languages the mark forms do not read. */
const plannedLabel = /\((?:geplant|previsto|予定)\)/iu;

/** Whether a line already says its work is not finished. */
export const statesUnfinished = (text: string): boolean =>
  ongoing.test(text) || plannedLabel.test(text) || statusOf(text) !== undefined;

interface Item {
  readonly text: string;
  readonly status: UnfinishedStatus | undefined;
  /** Another part of the same sentence carries a status, so this one may share it. */
  readonly besideMark?: boolean;
}

function statusOf(text: string): UnfinishedStatus | undefined {
  for (const form of markForms) {
    const groups = form.exec(text)?.groups;
    if (groups !== undefined) return groups.planned === undefined ? "in-progress" : "planned";
  }
  return undefined;
}

const isHeading = (line: string): boolean => /^\s*#{1,6}\s/u.test(line);
const isListItem = (line: string): boolean => /^\s*(?:[-*•]|\d+[.)])\s/u.test(line);
const indentOf = (line: string): number => /^\s*/u.exec(line)?.[0].length ?? 0;

/** A status after a title covers the lines that belong to it: "### Memory (in progress)". */
const isMarkedTitle = (line: string): boolean =>
  line.length <= 120 &&
  statusOf(line) !== undefined &&
  (isHeading(line) || /[)\]]\s*:?\s*$/u.test(line));

/** Whether a line belongs to the marked title above it. */
function isUnder(line: string, title: string): boolean {
  if (isHeading(title)) return true;
  return isListItem(line) && (!isListItem(title) || indentOf(line) > indentOf(title));
}

/** One sentence, or its clauses when the status sits on one of several: "A, B (planned) and C". */
function itemsOfSentence(sentence: string): readonly Item[] {
  const whole = statusOf(sentence);
  if (whole === undefined) return [{ text: sentence, status: undefined }];
  // "Name (in progress): what it does; what else it does" is one item.
  if (/^[^,;]*[)\]]\s*:/u.test(sentence)) return [{ text: sentence, status: whole }];
  return sentence
    .split(/[;,]\s+|\s+(?:and|et)\s+(?=\p{Lu})/u)
    .filter((clause) => clause.trim() !== "")
    .map((clause) => ({ text: clause, status: statusOf(clause), besideMark: true }));
}

/** The pieces of work a passage states, each with its own status. */
export function workItems(passage: string): readonly Item[] {
  const items: Item[] = [];
  let title: Item | undefined;
  for (const line of passage.split(/\r?\n/u)) {
    if (line.trim() === "") continue;
    if (isHeading(line) || (title !== undefined && !isUnder(line, title.text))) title = undefined;
    if (title !== undefined) {
      items.push({ text: line, status: statusOf(line) ?? title.status });
      continue;
    }
    if (isMarkedTitle(line)) {
      title = { text: line, status: statusOf(line) };
      items.push(title);
      continue;
    }
    for (const sentence of line.split(/(?<=[.!?])\s+(?=\p{Lu})/u)) {
      items.push(...itemsOfSentence(sentence));
    }
  }
  return items;
}

/** The least concepts a line shares with a piece of work to be surely about it. */
const minimumSharedConcepts = 2;

/** What a text names. In small letters, so a title's capitals do not turn words into names. */
const conceptsOf = (text: string): ReadonlySet<string> => lineConcepts(text.toLowerCase()).all;

/** The text without the words of its status. */
const withoutMark = (text: string): string =>
  markForms.reduce((rest, form) => rest.replace(form, " "), text);

/** What a text says before its status, or all of it when it carries none itself. */
function beforeMark(text: string): string {
  const at = markForms.flatMap((form) => form.exec(text)?.index ?? []);
  return at.length === 0 ? text : text.slice(0, Math.min(...at));
}

/**
 * The status a line should carry given the passages it cites: a status when the work it is
 * closest to is unfinished, "unclear" when the passages leave it open, else undefined.
 */
export function unfinishedStatusOf(
  line: string,
  passages: readonly string[],
): UnfinishedStatus | "unclear" | undefined {
  if (statesUnfinished(line)) return undefined;
  const items = passages.flatMap(workItems);
  if (!items.some(({ status }) => status !== undefined)) return undefined;
  const named = conceptsOf(line);
  let marked: { status: UnfinishedStatus; shared: number; named: boolean } | undefined;
  /** The best match among finished work, and among parts of a sentence that also has a mark. */
  let finished = 0;
  let beside = 0;
  for (const item of items) {
    const concepts = conceptsOf(withoutMark(item.text));
    const shared = [...concepts].filter((concept) => named.has(concept)).length;
    if (item.status === undefined) {
      if (item.besideMark === true) beside = Math.max(beside, shared);
      else finished = Math.max(finished, shared);
    } else if (
      shared > (marked?.shared ?? 0) &&
      (shared >= minimumSharedConcepts || shared === concepts.size)
    ) {
      // "Memory (in progress): what it does": the line must also name the memory to be sure.
      const own = [...conceptsOf(beforeMark(item.text))];
      marked = {
        status: item.status,
        shared,
        named: own.length === 0 || own.some((concept) => named.has(concept)),
      };
    }
  }
  if (marked === undefined || marked.shared < finished) return undefined;
  const sure =
    marked.named &&
    marked.shared >= minimumSharedConcepts &&
    marked.shared > finished &&
    marked.shared > beside;
  return sure ? marked.status : "unclear";
}
