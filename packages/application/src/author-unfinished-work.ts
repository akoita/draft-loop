import type { AgentExecution } from "@draft-loop/orchestrator";
import type { DraftArtifact } from "@draft-loop/schemas";

import { isDatedHeader } from "./role-header-match.js";
import {
  statesUnfinished,
  type UnfinishedStatus,
  unfinishedStatusOf,
} from "./unfinished-work-marks.js";

type OutputFinding = NonNullable<AgentExecution<unknown>["outputFindings"]>[number];
type Section = DraftArtifact["sections"][number];
type Block = Section["blocks"][number];
type Claim = DraftArtifact["claims"][number];

/*
 * Work the source calls unfinished keeps that status in the CV (#4165).
 *
 * The writer is asked to leave out clauses about what is not finished, so a feature its source
 * marks "(in progress)" could read as delivered, and only the critic could notice. After every
 * draft and revision, each line is compared with the passages it cites. When the work it states
 * is marked unfinished, a short label in the CV's language is added after it; when finished work
 * in the same passages fits the line as well, a warning asks the candidate instead. Lists of
 * skills, contact lines and job headings state no single piece of work and are left alone.
 */

export const unfinishedWorkUnclearCode = "unfinished-work-unclear";

type Labels = Readonly<Record<UnfinishedStatus, string>>;
const english: Labels = { "in-progress": "in progress", planned: "planned" };
const translated: Readonly<Record<string, Labels>> = {
  fr: { "in-progress": "en cours", planned: "à venir" },
  de: { "in-progress": "in Arbeit", planned: "geplant" },
  es: { "in-progress": "en curso", planned: "previsto" },
  ja: { "in-progress": "進行中", planned: "予定" },
};

/** Sections that list words or contact details, not pieces of work. */
const uncheckedKinds: ReadonlySet<string> = new Set(["header", "skills", "languages"]);

/** Spaces and closing punctuation at the end of a line. */
const lineEnd = /[\s.;:,!?…]*$/u;

/** The text with a label right before the punctuation that closes it. */
const labelled = (text: string, label: string): string =>
  text.replace(lineEnd, (end) => ` (${label})${end}`);

/** The block's claims in the order they read in its text; undefined when one is not in it. */
function placedClaims(block: Block, claims: readonly Claim[]) {
  const placed = claims.map((claim) => ({ claim, start: block.text.indexOf(claim.text) }));
  return placed.some(({ start }) => start === -1)
    ? undefined
    : placed.sort((left, right) => left.start - right.start);
}

export interface UnfinishedWorkResult {
  readonly artifact: DraftArtifact;
  /** Lines that received a label. */
  readonly labelled: number;
  readonly findings: readonly OutputFinding[];
}

/** The draft with every unfinished piece of work labelled, and a warning where it is unclear. */
export function withUnfinishedWorkLabels(artifact: DraftArtifact): UnfinishedWorkResult {
  const words = translated[artifact.language.toLowerCase().slice(0, 2)] ?? english;
  const claimsByBlock = new Map<string, Claim[]>();
  for (const claim of artifact.claims) {
    if (!claim.substantive) continue;
    claimsByBlock.set(claim.blockId, [...(claimsByBlock.get(claim.blockId) ?? []), claim]);
  }
  const claimTexts = new Map<string, string>();
  const findings: OutputFinding[] = [];
  let count = 0;

  const checked = (section: Section, block: Block): Block => {
    const claims = claimsByBlock.get(block.id) ?? [];
    if (claims.length === 0 || statesUnfinished(block.text)) return block;
    if (section.kind === "experience" && isDatedHeader(block)) return block;
    const excerpts = (claim: Claim) => claim.evidence.flatMap(({ excerpt }) => excerpt ?? []);
    const own = (placedClaims(block, claims) ?? []).map(({ claim, start }) => ({
      claim,
      start,
      status: unfinishedStatusOf(claim.text, excerpts(claim)),
    }));
    const marked = own.flatMap(({ claim, start, status }) =>
      status === undefined || status === "unclear" ? [] : [{ claim, start, status }],
    );
    if (marked.length > 0 && marked.length < own.length) {
      // Finished and unfinished work in one line: the label follows its own claim.
      let text = block.text;
      for (const { claim, start, status } of [...marked].reverse()) {
        const next = labelled(claim.text, words[status]);
        text = `${text.slice(0, start)}${next}${text.slice(start + claim.text.length)}`;
        claimTexts.set(claim.id, next);
      }
      count += 1;
      return { ...block, text };
    }
    const whole = marked[0]?.status ?? unfinishedStatusOf(block.text, claims.flatMap(excerpts));
    if (whole !== undefined && whole !== "unclear") {
      const last = own.at(-1)?.claim;
      const body = (text: string) => text.replace(lineEnd, "");
      if (last !== undefined && body(block.text).endsWith(body(last.text))) {
        claimTexts.set(last.id, labelled(last.text, words[whole]));
      }
      count += 1;
      return { ...block, text: labelled(block.text, words[whole]) };
    }
    if (whole === "unclear" || own.some(({ status }) => status === "unclear")) {
      findings.push({
        code: unfinishedWorkUnclearCode,
        category: "evidence",
        severity: "warning",
        message: `A source of this line calls some of its work unfinished, and the line does not say so: "${block.text.slice(0, 80)}". Check whether it is finished, and edit the line if it is not.`,
        sectionId: section.id,
      });
    }
    return block;
  };

  const sections = artifact.sections.map((section) =>
    !uncheckedKinds.has(section.kind)
      ? { ...section, blocks: section.blocks.map((block) => checked(section, block)) }
      : section,
  );
  if (count === 0) return { artifact, labelled: 0, findings };
  return {
    artifact: {
      ...artifact,
      sections,
      claims: artifact.claims.map((claim) => {
        const text = claimTexts.get(claim.id);
        return text === undefined ? claim : { ...claim, text };
      }),
    },
    labelled: count,
    findings,
  };
}
