import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AgentExecution } from "@draft-loop/orchestrator";
import type { AuthorArtifactProposal, DraftArtifact } from "@draft-loop/schemas";

import { completeAuthorEvidenceCitations } from "./author-evidence-completion.js";
import { restoredRoleBlock, restoredRoleLine } from "./author-role-restore.js";
import { completeCvProposalIssues } from "./complete-cv.js";
import type { RoleFrame } from "./role-frame.js";
import {
  holdsWords,
  isDatedHeader,
  roleHeaderIndex,
  roleNameWords,
  roleOfHeader,
} from "./role-header-match.js";

/*
 * What happens to a job's lines when its header fails grounding (#4083). Removing the header alone
 * put the lines under the job before it, so the CV said the work was done for another employer.
 *
 * 1. The header is written from the reviewed profile, citing retrieved passages, when that line
 *    passes the same grounding rules.
 * 2. Else the profile's role line is placed there, as for a role the writer left out.
 * 3. Else nothing says whose the lines are: they are left out, and a blocking finding asks for a
 *    revision.
 */

type ProposalSection = AuthorArtifactProposal["sections"][number];
type ProposalBlock = ProposalSection["blocks"][number];
type Role = RoleFrame["roles"][number];
type OutputFinding = NonNullable<AgentExecution<unknown>["outputFindings"]>[number];

/** The grounded profile line for a header, or undefined when the profile or passages give none. */
export type ReplaceHeader = (header: ProposalBlock) => ProposalBlock | undefined;

/** A line that lost its job's header, and what that header said. */
export interface LostRoleHeader {
  readonly blockId: string;
  readonly text: string;
}

/** The jobs a header can name: dated ones, each once. */
const jobsOf = (roles: readonly Role[]) =>
  roles.filter(({ restates, range }) => restates === undefined && range !== undefined);

const maximumCitedPassages = 12;

export function profileHeaderReplacement(
  roles: readonly Role[],
  retrievedEvidence: readonly ScoredEvidenceChunk[],
): ReplaceHeader {
  const jobs = jobsOf(roles);
  return (header) => {
    const role = roleOfHeader(header.text, jobs);
    if (role === undefined) return undefined;
    const wanted = roleNameWords(role);
    const evidenceChunkIds = retrievedEvidence
      .filter(({ text }) => holdsWords(text, wanted))
      .slice(0, maximumCitedPassages)
      .map(({ id }) => id);
    if (evidenceChunkIds.length === 0) return undefined;
    const text = restoredRoleLine(role);
    const alone = completeAuthorEvidenceCitations(
      {
        sections: [
          {
            title: "Experience",
            kind: "experience",
            blocks: [
              { type: "paragraph", text, claims: [{ text, substantive: true, evidenceChunkIds }] },
            ],
          },
        ],
      } as AuthorArtifactProposal,
      retrievedEvidence,
    );
    return completeCvProposalIssues(alone, retrievedEvidence).length === 0
      ? alone.sections[0]?.blocks[0]
      : undefined;
  };
}

/** Follows, through the repairs of one proposal, the lines whose job header was removed. */
export class LostRoleHeaders {
  replaced = 0;
  private readonly under = new Map<ProposalBlock, string>();
  private readonly written = new Set<ProposalBlock>();
  private inExperience = false;
  private pending: string | undefined;

  constructor(private readonly replaceHeader: ReplaceHeader = () => undefined) {}

  open(section: ProposalSection): void {
    this.inExperience = section.kind === "experience";
    this.pending = undefined;
  }

  /** A removed line; returns the line to put in its place, if it was a job header with one. */
  remove(block: ProposalBlock): ProposalBlock | undefined {
    if (this.inExperience && isDatedHeader(block)) {
      const line = this.replacementFor(block);
      this.pending = line === undefined ? block.text : undefined;
      return line;
    }
    this.pending ??= this.under.get(block);
    return undefined;
  }

  /** A header cut so far that it no longer names its job is replaced like a removed one. */
  shorten(block: ProposalBlock, shortened: ProposalBlock): ProposalBlock | undefined {
    if (!this.inExperience || !isDatedHeader(block)) return undefined;
    if (isDatedHeader(shortened) && this.replaceHeader(shortened) !== undefined) return undefined;
    const line = this.replacementFor(block);
    if (line !== undefined) this.pending = undefined;
    return line;
  }

  keep(block: ProposalBlock, original: ProposalBlock): void {
    const header = this.pending ?? this.under.get(original);
    this.pending = undefined;
    if (header !== undefined && !isDatedHeader(block)) this.under.set(block, header);
  }

  /** The same blocks, copied one for one. */
  carry(from: AuthorArtifactProposal, to: AuthorArtifactProposal): void {
    from.sections.forEach((section, sectionIndex) => {
      section.blocks.forEach((block, blockIndex) => {
        const header = this.under.get(block);
        const copy = to.sections[sectionIndex]?.blocks[blockIndex];
        if (header !== undefined && copy !== undefined) this.under.set(copy, header);
      });
    });
  }

  lostIn(proposal: AuthorArtifactProposal): ReadonlyMap<string, string> {
    const lost = new Map<string, string>();
    proposal.sections.forEach(({ blocks }, sectionIndex) => {
      blocks.forEach((block, blockIndex) => {
        const header = this.under.get(block);
        if (header !== undefined) lost.set(`${sectionIndex}:${blockIndex}`, header);
      });
    });
    return lost;
  }

  private replacementFor(block: ProposalBlock): ProposalBlock | undefined {
    // A written line that still fails is not written twice.
    if (this.written.has(block)) return undefined;
    const line = this.replaceHeader(block);
    if (line === undefined) return undefined;
    this.written.add(line);
    this.replaced += 1;
    return line;
  }
}

export interface SettledRoleHeaders {
  readonly artifact: DraftArtifact;
  /** Headers written from the profile with the profile's own sources. */
  readonly replaced: number;
  /** Lines left out because nothing says which job they belong to. */
  readonly leftOut: number;
}

/** The draft with every line that lost its job's header under a role line again, or left out. */
export function settleLostRoleHeaders(
  artifact: DraftArtifact,
  lost: readonly LostRoleHeader[],
  frame: RoleFrame | undefined,
): SettledRoleHeaders {
  const jobs = jobsOf(frame?.roles ?? []);
  let settled = artifact;
  let replaced = 0;
  let leftOut = 0;
  for (const { blockId, text } of lost) {
    const section = settled.sections.find(({ blocks }) => blocks.some(({ id }) => id === blockId));
    if (section === undefined) continue;
    const start = section.blocks.findIndex(({ id }) => id === blockId);
    const role = roleOfHeader(text, jobs);
    const line =
      role === undefined ||
      (role.sources?.length ?? 0) === 0 ||
      roleHeaderIndex(section.blocks, role, jobs) !== undefined
        ? undefined
        : restoredRoleBlock(role, section.id);
    const next = section.blocks.findIndex((block, at) => at > start && isDatedHeader(block));
    const end = line !== undefined ? start : next < 0 ? section.blocks.length : next;
    const gone = new Set(section.blocks.slice(start, end).map(({ id }) => id));
    const blocks = [
      ...section.blocks.slice(0, start),
      ...(line === undefined ? [] : [line.block]),
      ...section.blocks.slice(end),
    ];
    if (line === undefined) leftOut += gone.size;
    else replaced += 1;
    settled = {
      ...settled,
      sections: settled.sections.flatMap((current) =>
        current !== section ? [current] : blocks.length === 0 ? [] : [{ ...section, blocks }],
      ),
      claims: [
        ...settled.claims.filter((claim) => !gone.has(claim.blockId)),
        ...(line === undefined ? [] : [line.claim]),
      ],
    };
  }
  return { artifact: settled, replaced, leftOut };
}

export const roleHeaderReplacedCode = "experience-role-line-replaced";
export const roleLinesLeftOutCode = "experience-role-lines-left-out";

export function roleHeaderFindings(replaced: number, leftOut: number): readonly OutputFinding[] {
  return [
    ...(replaced === 0
      ? []
      : [
          {
            code: roleHeaderReplacedCode,
            category: "evidence" as const,
            severity: "warning" as const,
            message: `${replaced === 1 ? "1 job line was" : `${replaced} job lines were`} written from your career profile, because the writer's title, employer or dates could not be matched to your evidence.`,
          },
        ]),
    ...(leftOut === 0
      ? []
      : [
          {
            code: roleLinesLeftOutCode,
            category: "evidence" as const,
            severity: "error" as const,
            message: `${leftOut === 1 ? "1 line was" : `${leftOut} lines were`} left out of Experience, because the job title above could not be matched to your evidence and nothing else says which job the work belongs to. Request a revision to write the job again.`,
          },
        ]),
  ];
}
