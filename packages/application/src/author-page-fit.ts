import type { JobRequirement } from "@draft-loop/domain";
import type { AgentExecution } from "@draft-loop/orchestrator";
import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import {
  blockHeightPt,
  blockLines,
  comfortableBodyPt,
  getRenderingTemplate,
  isTitleBlockSection,
  type LengthPageTarget,
  layoutBlocks,
  pdfPageCount,
  printSize,
  profileFromTemplate,
  renderArtifact,
} from "@draft-loop/rendering";
import type { AuthorRevisionEdit, DraftArtifact } from "@draft-loop/schemas";

import { pageFitEditsToUse, soleProofBlockIds } from "./author-page-fit-proof.js";
import {
  type RoleEntry,
  roleBlocksToSpare,
  roleEntries,
  roleHeaderTexts,
  soleRoleBlockIds,
} from "./author-page-fit-roles.js";
import { revisionFollowUpCostReserve } from "./author-revision-follow-up.js";
import { readAuthorRevisionPatch } from "./author-revision-patch-reading.js";
import {
  buildPatchedRevision,
  type PatchedRevisionInputs,
  withAddedUsage,
} from "./author-targeted-revision.js";
import { defaultExportTemplateId } from "./export-document.js";

/*
 * Fitting a revised CV to its page target (#3772). Writer version 26 told a revision the draft's
 * word count against the room of a two-page CV and asked it to end shorter. On a staging review
 * the revision still grew, and the approved CV exported at three pages. A word count is not what
 * decides the page count, and a rule nothing measures is not kept.
 *
 * From `cli-author-v27` the revised draft is measured as the default export lays it out. When it
 * runs past the page target, one more patch request only shortens it: it is told the lines to
 * remove, each block's lines and the blocks that stay. Its edits are used only when they delete or
 * shorten unprotected blocks and the result is measurably shorter.
 */

/** The most shortening requests one revision makes. */
export const maximumPageFitRequests = 2;

/** Lines asked for beyond the measured overflow: a page break can strand a line or two. */
export const pageFitMarginLines = 2;

const pointsPerMillimeter = 72 / 25.4;

/** How a draft measures against its page target in the layout it is exported with by default. */
export interface PageFitMeasure {
  /** Pages of the rendered PDF, or of the layout estimate when the draft cannot be rendered. */
  readonly pages: number;
  readonly targetPages: number;
  /** Display name of the layout measured, such as Modern. */
  readonly layoutName: string;
  /** Height of the laid-out blocks, in points: what a cut must lower. */
  readonly heightPt: number;
  /** Text lines to remove so the draft fits; 0 when it fits. */
  readonly linesOver: number;
}

function renderedPages(artifact: DraftArtifact, templateId: string): number | null {
  try {
    // A draft under review may hold claims a later step backs; the page count does not depend on it.
    const rendered = renderArtifact(artifact, "pdf", { templateId, allowUnbackedClaims: true });
    return pdfPageCount(rendered.content);
  } catch {
    return null;
  }
}

/**
 * Measure a draft against the run's page target. The page count is the rendered PDF's, so it is
 * the count the person gets at export; the lines to remove come from the same layout's heights.
 */
export function measurePageFit(
  artifact: DraftArtifact,
  pageTarget: LengthPageTarget | undefined,
): PageFitMeasure {
  const templateId = defaultExportTemplateId(pageTarget);
  const template = getRenderingTemplate(templateId);
  const profile = profileFromTemplate(template);
  const targetPages = template.page.targetPages;
  const blocks = layoutBlocks(artifact, profile);
  const heightPt = blocks.reduce(
    (total, block, index) => total + blockHeightPt(block, profile, blocks[index - 1]),
    0,
  );
  const pageHeightPt =
    (profile.pageHeightMm - profile.marginsMm.top - profile.marginsMm.bottom) * pointsPerMillimeter;
  const pages =
    renderedPages(artifact, templateId) ?? Math.max(1, Math.ceil(heightPt / pageHeightPt));
  const linesOver =
    pages <= targetPages
      ? 0
      : Math.max(
          1,
          Math.ceil((heightPt - targetPages * pageHeightPt) / profile.lineMetricsPt.body),
        ) + pageFitMarginLines;
  return { pages, targetPages, layoutName: template.displayName, heightPt, linesOver };
}

/** The size a brief CV prints at; a page of dense small print goes unread. */
export const wantedBodyPt = 10;

/**
 * How a draft reads on paper: its text size, the jobs a page break cuts in two, and the lines to
 * take out so it prints at the wanted size. No line is counted for a draft that already reads with
 * ease, or for one past its pages, which has its own count of lines to remove. `linesFree` are the
 * empty lines its last page ends on.
 */
export function measurePrintSize(
  artifact: DraftArtifact,
  pageTarget: LengthPageTarget | undefined,
): {
  readonly bodyPt: number;
  readonly linesToTake: number;
  readonly splitJobs: number;
  readonly linesFree: number;
} {
  const template = getRenderingTemplate(defaultExportTemplateId(pageTarget));
  const { pages, targetPages } = measurePageFit(artifact, pageTarget);
  const { bodyPt, linesOver, splitRoles, linesFree } = printSize(artifact, template, wantedBodyPt);
  const reads = bodyPt >= comfortableBodyPt && splitRoles === 0;
  return {
    bodyPt,
    linesToTake: pages > targetPages || reads ? 0 : linesOver,
    splitJobs: splitRoles,
    linesFree,
  };
}

/** What a shortening request is told: the overflow, and each block's lines and whether it stays. */
export interface AuthorPageFit {
  readonly targetPages: number;
  readonly pages: number;
  /** Text lines the edits must remove in total. */
  readonly linesOver: number;
  readonly blocks: readonly {
    readonly blockId: string;
    /** Lines the block takes in the exported layout. */
    readonly lines: number;
    /** True for a block the request must leave as it is. */
    readonly keep: boolean;
  }[];
}

/**
 * The page-fit input of a shortening request. A block stays when it is a line of the header, a
 * role's header line, the only bullet of a role, the only cover of one of the priority
 * `requirements` (#3785), or text this revision wrote: `before` is the draft the revision started
 * from, and a block whose text it does not hold answers a finding of this round.
 */
export function authorPageFit(
  artifact: DraftArtifact,
  before: Pick<DraftArtifact, "sections">,
  pageTarget: LengthPageTarget | undefined,
  measure: PageFitMeasure = measurePageFit(artifact, pageTarget),
  requirements: readonly Pick<JobRequirement, "text" | "priority">[] = [],
): AuthorPageFit {
  const profile = profileFromTemplate(getRenderingTemplate(defaultExportTemplateId(pageTarget)));
  const earlierTexts = new Set(
    before.sections.flatMap(({ blocks }) => blocks.map(({ text }) => text)),
  );
  const soleRoleBlocks = soleRoleBlockIds(roleEntries(artifact, profile));
  const soleProofBlocks = soleProofBlockIds(artifact, requirements);
  const blocks = artifact.sections.flatMap((section) => {
    const header = isTitleBlockSection(section);
    const roleHeaders = roleHeaderTexts(section, profile);
    return section.blocks.map((block) => {
      const role = block.type !== "bullet" && roleHeaders.has(block.text);
      const kind = block.type === "bullet" ? "bullet" : role ? "role" : "paragraph";
      return {
        blockId: block.id,
        lines: blockLines({ kind, text: block.text }, profile).length,
        keep:
          header ||
          role ||
          soleRoleBlocks.has(block.id) ||
          soleProofBlocks.has(block.id) ||
          !earlierTexts.has(block.text),
      };
    });
  });
  return {
    targetPages: measure.targetPages,
    pages: measure.pages,
    linesOver: measure.linesOver,
    blocks,
  };
}

/**
 * The edits of a shortening request that may be applied: a delete of a block that may go, or a
 * replace of one by a shorter text. An insert, an edit to a block that stays and a replace that is
 * not shorter are left out, and a malformed patch gives none. Where the deletes would take every
 * bullet of one of `roles`, the role's first bullet stays. No edit names a finding.
 */
export function usablePageFitEdits(
  output: unknown,
  artifact: Pick<DraftArtifact, "sections">,
  pageFit: Pick<AuthorPageFit, "blocks">,
  roles: readonly RoleEntry[] = [],
): readonly AuthorRevisionEdit[] {
  const read = readAuthorRevisionPatch(output, artifact);
  if (!read.ok) return [];
  const kept = new Set(pageFit.blocks.filter(({ keep }) => keep).map(({ blockId }) => blockId));
  const textById = new Map(
    artifact.sections.flatMap(({ blocks }) => blocks.map(({ id, text }) => [id, text] as const)),
  );
  const spared = roleBlocksToSpare(
    roles,
    new Set(read.edits.flatMap(({ op, blockId }) => (op === "delete" && blockId ? [blockId] : []))),
  );
  return read.edits
    .filter((edit) => {
      if (edit.op === "insert" || edit.blockId === null || kept.has(edit.blockId)) return false;
      if (edit.op === "delete") return !spared.has(edit.blockId);
      const current = textById.get(edit.blockId);
      return (
        current !== undefined && edit.block !== null && edit.block.text.length < current.length
      );
    })
    .map((edit) => ({ ...edit, findingIds: [] }));
}

type OutputFinding = NonNullable<AgentExecution<unknown>["outputFindings"]>[number];

/** The warning a review shows when the draft runs past its page target; none when it fits. */
export function pageTargetFindings(measure: PageFitMeasure): readonly OutputFinding[] {
  if (measure.pages <= measure.targetPages) return [];
  const pages = (count: number): string => `${count} page${count === 1 ? "" : "s"}`;
  return [
    {
      code: "page-target-exceeded",
      category: "format",
      severity: "warning",
      message: `The CV runs to ${pages(measure.pages)} in the ${measure.layoutName} layout against a target of ${pages(measure.targetPages)}: about ${measure.linesOver} lines too many. Shorten or remove the least relevant lines, or the export will run to ${pages(measure.pages)}.`,
    },
  ];
}

export interface PageFittedRevision {
  readonly response: ModelResponse<JsonObject>;
  readonly artifact: DraftArtifact;
  /** How many shortening patches were applied. */
  readonly cuts: number;
  /** The measure of `artifact`. */
  readonly measure: PageFitMeasure;
}

/**
 * Shorten a revised draft that runs past its page target. Each request is asked against the draft
 * reached so far and is used only when its usable edits apply, ground and lower the laid-out
 * height. Of those edits, the ones that would uncover a priority requirement are left out, and
 * only as many as the page target needs are applied (#3785); otherwise the loop ends and the draft reached so far stands, so a failed request never
 * costs the revision. Every request's bill is added. No request starts unless the run's remaining
 * budget still holds `revisionFollowUpCostReserve` times the first patch's cost, as for a
 * follow-up patch, so the critique that follows fits.
 */
export async function fitRevisionToPageTarget(input: {
  readonly response: ModelResponse<JsonObject>;
  readonly artifact: DraftArtifact;
  /** The draft the revision started from. */
  readonly before: Pick<DraftArtifact, "sections">;
  readonly pageTarget: LengthPageTarget | undefined;
  /** The draft as the review will see it, with the lines the app adds (#4004). */
  readonly complete?: (artifact: DraftArtifact) => DraftArtifact;
  readonly ask: (
    pageFit: AuthorPageFit,
    revisedArtifact: DraftArtifact,
  ) => Promise<ModelResponse<JsonObject>>;
  readonly patchInputs: Omit<PatchedRevisionInputs, "currentArtifact" | "acceptedFindingIds">;
  /** What the run could still spend before this revision's first request; undefined is no limit. */
  readonly remainingCostUsd?: number | undefined;
  /** Cost of the revision's first patch request; null when the provider reports none. */
  readonly firstCostUsd: number | null;
}): Promise<PageFittedRevision> {
  const { before, pageTarget, complete = (artifact: DraftArtifact) => artifact } = input;
  const measured = (artifact: DraftArtifact) => measurePageFit(complete(artifact), pageTarget);
  const profile = profileFromTemplate(getRenderingTemplate(defaultExportTemplateId(pageTarget)));
  let state: PageFittedRevision = {
    response: input.response,
    artifact: input.artifact,
    cuts: 0,
    measure: measured(input.artifact),
  };
  for (
    let call = 0;
    call < maximumPageFitRequests && state.measure.pages > state.measure.targetPages;
    call += 1
  ) {
    const spent = state.response.cost.estimatedUsd;
    if (
      input.remainingCostUsd !== undefined &&
      input.firstCostUsd !== null &&
      spent !== null &&
      input.remainingCostUsd - spent < input.firstCostUsd * revisionFollowUpCostReserve
    ) {
      return state;
    }
    const { requirements } = input.patchInputs.context;
    const pageFit = authorPageFit(state.artifact, before, pageTarget, state.measure, requirements);
    let response: ModelResponse<JsonObject>;
    try {
      response = await input.ask(pageFit, state.artifact);
    } catch {
      // Out of budget or a provider failure: the draft reached so far is the revision.
      return state;
    }
    const unused = { ...state, response: withAddedUsage(state.response, response) };
    const current = state.artifact;
    const apply = (edits: readonly AuthorRevisionEdit[]): DraftArtifact | undefined => {
      const patched = buildPatchedRevision(
        { ...response, output: { edits } as unknown as JsonObject },
        { ...input.patchInputs, currentArtifact: current, acceptedFindingIds: undefined },
      );
      return patched.ok ? patched.artifact : undefined;
    };
    const edits = pageFitEditsToUse({
      edits: usablePageFitEdits(response.output, current, pageFit, roleEntries(current, profile)),
      artifact: current,
      requirements,
      lines: new Map(pageFit.blocks.map(({ blockId, lines }) => [blockId, lines])),
      apply,
      fits: (artifact) => {
        const { pages, targetPages } = measured(artifact);
        return pages <= targetPages;
      },
    });
    const artifact = edits.length === 0 ? undefined : apply(edits);
    if (artifact === undefined) return unused;
    const patched = { artifact };
    const measure = measured(patched.artifact);
    if (measure.heightPt >= state.measure.heightPt) return unused;
    state = {
      response: withAddedUsage(response, state.response),
      artifact: patched.artifact,
      cuts: state.cuts + 1,
      measure,
    };
  }
  return state;
}
