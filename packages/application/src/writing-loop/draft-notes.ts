import { hasRequiredArtifactSection } from "@draft-loop/artifacts";
import type { ContextSnapshot } from "@draft-loop/domain";
import { splitRoleHeader } from "@draft-loop/rendering";
import type { DraftArtifact } from "@draft-loop/schemas";
import { validateDraftArtifact } from "@draft-loop/validation";

import { restoreMissingContact } from "../author-contact-restore.js";
import { measurePageFit, measurePrintSize, wantedBodyPt } from "../author-page-fit.js";
import { missingRoleFindings } from "../author-role-presence.js";
import type { RoleFrame } from "../role-frame.js";
import type { DraftEvidence } from "./draft-artifact.js";
import type { CvDraft } from "./line-format.js";

/*
 * What is wrong with the CV as a whole after a turn (#4188): pages, a missing job, missing contact
 * details, a job with no text, too many bullets in a row and the draft checks every review runs. Each becomes a note to
 * the writer. Code changes nothing: what the writer leaves open is found again by the review.
 */

/** Most bullets in a row: the brief asks for two to four per job. */
const maximumBulletsInARow = 4;

/** Facts are settled line by line, and coverage by word matching is no advice to a writer. */
const settledElsewhere = new Set([
  "unsupported-claim",
  "unsupported-quantification",
  "inconsistent-date",
  "uncovered-requirement",
  "explicit-gap",
  // Named below, since the check's own message does not say which section.
  "missing-required-section",
  // The brief asks for a pilot or an unfinished project to say so; this check asks to hide it.
  "editorial-negative-aside",
]);

export interface DraftNotesInput {
  readonly artifact: DraftArtifact;
  readonly context: Pick<
    ContextSnapshot,
    "requirements" | "outputConstraints" | "writingPolicy" | "candidateInstructions"
  >;
  readonly frame?: RoleFrame | undefined;
  /** The writer's id of the line or section a block or section of the artifact came from. */
  readonly nameOf: (artifactId: string) => string | undefined;
}

/** What to take out so the CV reads with ease on paper; nothing when it does. */
export function printSizeNote(
  artifact: DraftArtifact,
  pageTarget: Parameters<typeof measurePrintSize>[1],
): string | undefined {
  const { bodyPt, linesToTake, splitJobs } = measurePrintSize(artifact, pageTarget);
  if (linesToTake === 0) return undefined;
  const split = splitJobs === 0 ? "" : ", and a page break cuts a job in two";
  return `The CV fits its pages only at ${bodyPt} points${split}: a reader in a hurry skips it. Take out or shorten about ${linesToTake} printed lines, so that it prints at ${wantedBodyPt} points: first what is said twice, second-rank details and long lists, then what proves least for this job. Keep the best proof of each thing the job turns on.`;
}

/** Empty lines at the end of the last page worth a second look; fewer are a margin. */
export const roomWorthUsing = 8;

/** A name put in the header's title, which no page shows; nothing when a line holds it. */
export function unprintedTitleNote({ sections }: DraftArtifact): string | undefined {
  const header = sections.find(({ kind }) => kind === "header");
  if (header === undefined || !/^\p{Lu}\S*(?:\s+\S+)+$/u.test(header.title)) return undefined;
  const title = header.title.toLocaleLowerCase();
  return header.blocks.some(({ text }) => text.toLocaleLowerCase().includes(title))
    ? undefined
    : `The title of the header section, "${header.title}", does not print. If it is the candidate's name, title the section Header and make the name its first line.`;
}

/** What the empty end of the last page could hold; nothing when the CV has no room to spare. */
export function freeRoomNote(
  artifact: DraftArtifact,
  pageTarget: Parameters<typeof measurePrintSize>[1],
): string | undefined {
  const { linesFree, linesToTake } = measurePrintSize(artifact, pageTarget);
  if (linesToTake > 0 || linesFree < roomWorthUsing) return undefined;
  return `The last page ends on about ${linesFree} empty lines. Before you sign the CV, look in the passages for employed work it leaves out and this job asks for, such as an incident settled, people taught, a study that settled a technical choice, a document others used or a practice a team took up. Add the one or two that prove most, and keep some of the room. Add nothing when the CV already holds the best proof: empty space is better than filler.`;
}

/** The contact details the profile states and the CV's header does not show. */
export function missingContactNote(
  artifact: DraftArtifact,
  frame: RoleFrame | undefined,
  candidateInstructions?: string,
): string | undefined {
  const found = restoreMissingContact(artifact, frame?.sectionFacts ?? [], candidateInstructions);
  const details = found.artifact.claims.at(-1)?.text;
  return found.restored && details !== undefined
    ? `The header lacks contact details the candidate gave: ${details}.`
    : undefined;
}

/** The lines a revision took out of the reviewed CV, so the writer weighs each against what stayed. */
export function removedLinesNote(before: CvDraft | undefined, after: CvDraft): string | undefined {
  const kept = new Set(after.slots.map(({ id }) => id));
  const removed = (before?.slots ?? []).flatMap(({ id, line }) =>
    line === undefined || kept.has(id) ? [] : [`${id}: "${line.text}"`],
  );
  return removed.length === 0
    ? undefined
    : `This revision took out lines of the reviewed CV. Put back, under its id, any that proves more for this job than a line that stayed, and take out the weaker one instead; a line a finding or the candidate asked to remove stays out. ${removed.join(" ")}`;
}

export function draftNotes({ artifact, context, frame, nameOf }: DraftNotesInput): string[] {
  const at = (id: string | undefined) => {
    const name = id === undefined ? undefined : nameOf(id);
    return name === undefined ? "" : `${name}: `;
  };
  const runs = artifact.sections.flatMap(({ blocks }) =>
    blocks.flatMap((block, index) => {
      if (block.type !== "bullet" || blocks[index - 1]?.type === "bullet") return [];
      const end = blocks.findIndex(({ type }, later) => later > index && type !== "bullet");
      const count = (end === -1 ? blocks.length : end) - index;
      return count > maximumBulletsInARow
        ? [
            `${at(block.id)}${count} bullets in a row; keep the ${maximumBulletsInARow} strongest or merge.`,
          ]
        : [];
    }),
  );

  // A dated job line followed by another one, or by nothing, prints as a stray line of text.
  const bare = artifact.sections.flatMap(({ kind, blocks }) =>
    kind !== "experience"
      ? []
      : blocks.flatMap(({ id, type, text }, index) => {
          const next = blocks[index + 1];
          const opensAJob = type !== "bullet" && splitRoleHeader(text) !== null;
          const alone = next === undefined || splitRoleHeader(next.text) !== null;
          return opensAJob && alone
            ? [
                `${at(id)}this job is a heading with nothing under it. Say under it, in one short line, what the passages state about that period.`,
              ]
            : [];
        }),
  );

  const { requirements, outputConstraints, writingPolicy } = context;
  const checks = validateDraftArtifact(artifact, {
    requirements,
    outputConstraints: {
      ...outputConstraints,
      requiredSections: [...outputConstraints.requiredSections],
    },
    ...(writingPolicy === undefined ? {} : { writingPolicy }),
  })
    .issues.filter(
      ({ code }) =>
        !settledElsewhere.has(code) && !(runs.length > 0 && code === "dense-bullet-series"),
    )
    .map(({ message, blockId, sectionId }) => `${at(blockId ?? sectionId)}${message}`);

  const { pages, targetPages, linesOver } = measurePageFit(
    artifact,
    writingPolicy?.preferences?.pageTarget,
  );
  const length =
    linesOver > 0
      ? [
          `The CV prints on ${pages} pages and the target is ${targetPages}: take out about ${linesOver} printed lines, the least useful to this job first.`,
        ]
      : [];

  const roles =
    frame === undefined
      ? []
      : missingRoleFindings(frame, artifact, context.candidateInstructions).map(
          ({ message }) => message.split(": request a revision")[0] ?? message,
        );

  const contact = missingContactNote(artifact, frame, context.candidateInstructions);
  const title = unprintedTitleNote(artifact);
  const details = [title, contact].filter((note) => note !== undefined);

  const missing = outputConstraints.requiredSections
    .filter((section) => !hasRequiredArtifactSection(artifact, section))
    .map((section) => `The CV has no ${section} section, and one is required.`);

  return [...new Set([...length, ...missing, ...details, ...roles, ...bare, ...runs, ...checks])];
}

/** Every note on the CV as a whole: the draft checks, its size on paper and what a revision lost. */
export function wholeCvNotes(input: {
  readonly evidence: Pick<DraftEvidence, "build" | "draft">;
  readonly draft: CvDraft;
  readonly context: DraftNotesInput["context"];
  readonly frame?: RoleFrame | undefined;
}): string[] {
  const { evidence, draft, context, frame } = input;
  const { artifact, names } = evidence.build(draft);
  const pageTarget = context.writingPolicy?.preferences?.pageTarget;
  return [
    ...draftNotes({ artifact, context, frame, nameOf: (id) => names.get(id) }),
    printSizeNote(artifact, pageTarget),
    freeRoomNote(artifact, pageTarget),
    removedLinesNote(evidence.draft, draft),
  ].filter((note) => note !== undefined);
}
