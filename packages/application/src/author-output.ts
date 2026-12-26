import { createHash } from "node:crypto";

import {
  createArtifact,
  createArtifactVersion,
  type NewArtifactInput,
} from "@draft-loop/artifacts";
import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import { notBefore } from "@draft-loop/orchestrator";
import {
  type JsonObject,
  type ModelResponse,
  ProviderAdapterError,
  type ProviderFailureStage,
  type ProviderValidationDiagnostic,
  withBilledUsage,
} from "@draft-loop/providers";
import {
  type ArtifactEvidenceReference,
  type AuthorArtifactProposal,
  authorArtifactProposalSchema,
  type DraftArtifact,
  type EvidenceSource,
} from "@draft-loop/schemas";

import { z } from "zod";
import { completeAuthorClaimCoverage } from "./author-claim-coverage-completion.js";
import {
  proposalDiagnosticCounts,
  proposalIssueCode,
  proposalIssues,
} from "./author-diagnostic-counts.js";
import { proposalSizeCounts } from "./author-draft-sizes.js";
import { completeAuthorEvidenceCitations } from "./author-evidence-completion.js";
import { withFinishedText } from "./author-finished-text.js";
import { groundAuthorProposal } from "./author-grounded-filter.js";
import { type LostRoleHeader, profileHeaderReplacement } from "./author-lost-role-headers.js";
import { completeCvProposalIssues } from "./complete-cv.js";
import type { RoleFrame } from "./role-frame.js";

function proposalFailureStage(error: unknown): ProviderFailureStage {
  if (typeof error !== "object" || error === null || !("issues" in error)) {
    return "response-schema-validation";
  }
  const issues = (error as { readonly issues?: unknown }).issues;
  if (!Array.isArray(issues)) return "response-schema-validation";
  for (const issue of issues) {
    if (typeof issue === "object" && issue !== null) {
      const candidate = issue as { readonly params?: { readonly stage?: unknown } };
      if (candidate.params?.stage === "factual-invariant-rejection") {
        return "factual-invariant-rejection";
      }
      if (candidate.params?.stage === "artifact-schema-validation") {
        return "artifact-schema-validation";
      }
      const issueCandidate = issue as { readonly path?: unknown; readonly message?: unknown };
      if (
        Array.isArray(issueCandidate.path) &&
        issueCandidate.path.includes("evidenceChunkIds") &&
        typeof issueCandidate.message === "string" &&
        (issueCandidate.message.includes("not available in retrieved context") ||
          issueCandidate.message.includes("not available in the evidence manifest"))
      ) {
        return "artifact-schema-validation";
      }
    }
  }
  return "response-schema-validation";
}

export function proposalDiagnostics(error: unknown): readonly ProviderValidationDiagnostic[] {
  return proposalIssues(error)
    .slice(0, 8)
    .flatMap((issue) => {
      const issueCode = proposalIssueCode(issue);
      if (issueCode === undefined) return [];
      const issuePath = (issue as { readonly path?: unknown }).path;
      if (!Array.isArray(issuePath)) return [];
      const path = issuePath
        .slice(0, 12)
        .filter(
          (segment): segment is string | number =>
            typeof segment === "number" ||
            (typeof segment === "string" && /^[A-Za-z][A-Za-z0-9_-]*$/u.test(segment)),
        )
        .join(".");
      return [{ code: issueCode, path: path.slice(0, 160) }];
    });
}

export function invalidAuthorProposalError(
  response: ModelResponse<JsonObject>,
  error: unknown,
): ProviderAdapterError {
  // The provider billed the response even though it is rejected here (#1967).
  const billed = { usage: response.usage, cost: response.cost };
  if (error instanceof ProviderAdapterError) {
    return withBilledUsage(error, billed);
  }
  const failureStage = proposalFailureStage(error);
  const diagnosticCounts = [
    ...proposalDiagnosticCounts(error),
    ...proposalSizeCounts(response.output),
  ];
  return new ProviderAdapterError(
    response.provider,
    "invalid-response",
    "The author returned an invalid content proposal.",
    {
      retryable: failureStage !== "artifact-schema-validation",
      ...(response.providerRequestId === null ? {} : { requestId: response.providerRequestId }),
      failureStage,
      diagnostics: proposalDiagnostics(error),
      ...(diagnosticCounts.length === 0 ? {} : { diagnosticCounts }),
      billed,
    },
  );
}

export interface AuthorArtifactBuildContext {
  readonly language: string;
  readonly evidenceManifest: readonly Pick<EvidenceSource, "id" | "path" | "checksum">[];
}

export interface BuildAuthorArtifactOptions {
  readonly proposal: unknown;
  readonly executionId: string;
  readonly context: AuthorArtifactBuildContext;
  readonly retrievedEvidence?: readonly ScoredEvidenceChunk[];
  readonly requiredSections?: readonly string[];
  readonly currentArtifact?: DraftArtifact | null;
  /**
   * Keep a draft whose repairs emptied a required section other than Experience, and name the
   * section (#4005). Off, such a draft is refused.
   */
  readonly keepWithoutEmptiedSections?: boolean;
  /** The profile's jobs: a job header that fails grounding is written from them (#4083). */
  readonly roles?: RoleFrame["roles"] | undefined;
  /** Injectable for deterministic tests; live runs use the current timestamp. */
  readonly createdAt?: string;
}

function executionDigest(executionId: string): string {
  return createHash("sha256").update(executionId, "utf8").digest("hex");
}

function artifactId(executionHash: string): string {
  return `artifact-${executionHash}`;
}

function sectionId(executionHash: string, sectionIndex: number): string {
  return `section-${executionHash}-${sectionIndex}`;
}

function blockId(executionHash: string, sectionIndex: number, blockIndex: number): string {
  return `block-${executionHash}-${sectionIndex}-${blockIndex}`;
}

function claimId(
  executionHash: string,
  sectionIndex: number,
  blockIndex: number,
  claimIndex: number,
): string {
  return `claim-${executionHash}-${sectionIndex}-${blockIndex}-${claimIndex}`;
}

function evidenceReference(
  chunk: ScoredEvidenceChunk,
  source: Pick<EvidenceSource, "path" | "checksum">,
): ArtifactEvidenceReference {
  return {
    sourcePath: source.path,
    sourceChecksum: source.checksum,
    locator: `line:${chunk.lineStart}-${chunk.lineEnd}`,
    excerpt: chunk.text,
  };
}

function validationError(
  path: PropertyKey[],
  message: string,
  stage: ProviderFailureStage = "artifact-schema-validation",
  code = "custom",
): z.ZodError {
  return new z.ZodError([
    {
      code: "custom",
      path,
      message,
      params: { stage, invariantCode: code },
    },
  ]);
}

function normalizeEvidence(
  proposal: AuthorArtifactProposal,
  context: AuthorArtifactBuildContext,
  retrievedEvidence: readonly ScoredEvidenceChunk[],
): ArtifactEvidenceReference[][] {
  const chunksById = new Map(retrievedEvidence.map((chunk) => [chunk.id, chunk]));
  const sourcesById = new Map(
    context.evidenceManifest.map((source) => [source.id, source] as const),
  );
  const evidenceByClaim: ArtifactEvidenceReference[][] = [];
  const issues: Array<{
    readonly code: "custom";
    readonly path: PropertyKey[];
    readonly message: string;
    readonly params?: { readonly stage: ProviderFailureStage; readonly invariantCode: string };
  }> = [];

  for (const [sectionIndex, section] of proposal.sections.entries()) {
    for (const [blockIndex, block] of section.blocks.entries()) {
      for (const [claimIndex, claim] of block.claims.entries()) {
        const references: ArtifactEvidenceReference[] = [];
        for (const [evidenceIndex, chunkId] of claim.evidenceChunkIds.entries()) {
          const chunk = chunksById.get(chunkId);
          const path = [
            "sections",
            sectionIndex,
            "blocks",
            blockIndex,
            "claims",
            claimIndex,
            "evidenceChunkIds",
            evidenceIndex,
          ];
          if (chunk === undefined) {
            issues.push({
              code: "custom",
              path,
              message: "evidence chunk reference is not available in retrieved context",
            });
            continue;
          }
          const source = sourcesById.get(chunk.sourceId);
          if (source === undefined) {
            issues.push({
              code: "custom",
              path,
              message: "evidence chunk source is not available in the evidence manifest",
            });
            continue;
          }
          references.push(evidenceReference(chunk, source));
        }
        evidenceByClaim.push(references);
      }
    }
  }

  if (issues.length > 0) {
    throw new z.ZodError(issues);
  }
  return evidenceByClaim;
}

/** A built artifact and how many ungrounded proposal blocks were left out of it. */
export interface GroundedAuthorArtifact {
  readonly artifact: DraftArtifact;
  readonly removedBlocks: number;
  readonly shortenedBlocks: number;
  /** Required sections the author left out of the kept draft; see `GroundedAuthorProposal`. */
  readonly omittedRequiredSections: readonly string[];
  /** Job headers written from the profile because the author's failed grounding (#4083). */
  readonly replacedHeaders: number;
  /** Lines whose job header failed grounding and has no replacement among the passages. */
  readonly lostHeaders: readonly LostRoleHeader[];
}

/**
 * Validate a provider proposal and build the canonical artifact locally.
 * Provider output contributes only content and references to already retrieved
 * local chunks; IDs, timestamps, statuses, evidence excerpts, and version
 * metadata are all application-owned. Any grounding issue rejects the proposal.
 */
export function buildAuthorArtifact(options: BuildAuthorArtifactOptions): DraftArtifact {
  return buildArtifact(options, false).artifact;
}

/**
 * Like `buildAuthorArtifact`, but when the only grounding failures are confined
 * to individual blocks, build the artifact from the blocks that pass instead of
 * rejecting the whole proposal. The kept content passes the same checks; the
 * counts let the caller tell the user what was left out.
 */
export function buildGroundedAuthorArtifact(
  options: BuildAuthorArtifactOptions,
): GroundedAuthorArtifact {
  return buildArtifact(options, true);
}

function buildArtifact(
  options: BuildAuthorArtifactOptions,
  keepGroundedBlocks: boolean,
): GroundedAuthorArtifact {
  if (options.executionId.trim() === "") {
    throw validationError(["executionId"], "execution id must not be empty");
  }

  const retrievedEvidence = options.retrievedEvidence ?? [];
  const proposalWithCitations = completeAuthorEvidenceCitations(
    authorArtifactProposalSchema.parse(options.proposal),
    retrievedEvidence,
  );
  const completedProposal = completeAuthorClaimCoverage(proposalWithCitations, retrievedEvidence);
  // Unknown evidence references fail before grounding, whether or not blocks are kept.
  normalizeEvidence(completedProposal, options.context, retrievedEvidence);
  const requiredSections = options.requiredSections ?? [];
  const groundingIssues = completeCvProposalIssues(
    completedProposal,
    retrievedEvidence,
    requiredSections,
  );
  const grounded =
    groundingIssues.length === 0
      ? {
          proposal: completedProposal,
          removedBlocks: 0,
          shortenedBlocks: 0,
          omittedRequiredSections: [],
          replacedHeaders: 0,
          lostHeaders: new Map<string, string>(),
        }
      : keepGroundedBlocks
        ? groundAuthorProposal(
            completedProposal,
            retrievedEvidence,
            requiredSections,
            options.keepWithoutEmptiedSections,
            profileHeaderReplacement(options.roles ?? [], retrievedEvidence),
          )
        : undefined;
  if (grounded === undefined || "failed" in grounded) {
    // When keeping the grounded blocks also failed, the first diagnostic names the rule that
    // stopped it, content-free, so a failed run says why (#2992).
    const filterFailure =
      grounded === undefined
        ? []
        : [
            {
              code: "custom" as const,
              path: ["groundedFilter", grounded.reason],
              message: "the grounded part of the draft could not be kept",
              params: {
                stage: "factual-invariant-rejection",
                invariantCode: "grounded_filter_failed",
              },
            },
          ];
    throw new z.ZodError([
      ...filterFailure,
      ...groundingIssues.map((issue) => ({
        code: "custom" as const,
        path: issue.path,
        message: issue.message,
        params: {
          stage: "factual-invariant-rejection",
          invariantCode: issue.code,
        },
      })),
    ]);
  }
  const { removedBlocks, shortenedBlocks, omittedRequiredSections } = grounded;
  const artifact = buildArtifactAsWritten({
    ...options,
    proposal: withFinishedText(grounded.proposal, options.context.language),
  });
  const executionHash = executionDigest(options.executionId);
  const lostHeaders = [...grounded.lostHeaders].map(([key, text]): LostRoleHeader => {
    const [sectionIndex, blockIndex] = key.split(":").map(Number);
    return { text, blockId: blockId(executionHash, sectionIndex ?? 0, blockIndex ?? 0) };
  });
  return {
    artifact,
    removedBlocks,
    shortenedBlocks,
    omittedRequiredSections,
    replacedHeaders: grounded.replacedHeaders,
    lostHeaders,
  };
}

/**
 * The canonical artifact of a proposal whose text is kept exactly as it is: only the ids, the
 * evidence excerpts and the version are added. The caller has settled the content.
 */
export function buildArtifactAsWritten(
  options: Pick<
    BuildAuthorArtifactOptions,
    "executionId" | "context" | "retrievedEvidence" | "currentArtifact" | "createdAt"
  > & { readonly proposal: AuthorArtifactProposal },
): DraftArtifact {
  const { proposal } = options;
  const retrievedEvidence = options.retrievedEvidence ?? [];
  const evidenceByClaim = normalizeEvidence(proposal, options.context, retrievedEvidence);
  const executionHash = executionDigest(options.executionId);
  const claimCount = proposal.sections.reduce(
    (total, section) =>
      total + section.blocks.reduce((sectionTotal, block) => sectionTotal + block.claims.length, 0),
    0,
  );

  const sections = proposal.sections.map((section, sectionIndex) => {
    const canonicalSectionId = sectionId(executionHash, sectionIndex);
    return {
      id: canonicalSectionId,
      title: section.title,
      kind: section.kind,
      order: sectionIndex,
      blocks: section.blocks.map((block, blockIndex) => {
        const canonicalBlockId = blockId(executionHash, sectionIndex, blockIndex);
        const claimIds = block.claims.map((_, claimIndex) =>
          claimId(executionHash, sectionIndex, blockIndex, claimIndex),
        );
        return {
          id: canonicalBlockId,
          type: block.type,
          text: block.text,
          claimIds,
        };
      }),
    };
  });

  const claims: Array<NewArtifactInput["claims"][number]> = [];
  let flattenedClaimIndex = 0;
  for (const [sectionIndex, section] of proposal.sections.entries()) {
    const canonicalSectionId = sectionId(executionHash, sectionIndex);
    for (const [blockIndex, block] of section.blocks.entries()) {
      const canonicalBlockId = blockId(executionHash, sectionIndex, blockIndex);
      for (const [blockClaimIndex, claim] of block.claims.entries()) {
        claims.push({
          id: claimId(executionHash, sectionIndex, blockIndex, blockClaimIndex),
          text: claim.text,
          sectionId: canonicalSectionId,
          blockId: canonicalBlockId,
          substantive: claim.substantive,
          status: "unverified",
          evidence: [...(evidenceByClaim[flattenedClaimIndex] ?? [])],
        });
        flattenedClaimIndex += 1;
      }
    }
  }

  // Keep the local indexing above explicit: this assertion prevents a future
  // shape change from silently dropping evidence during flattening.
  if (flattenedClaimIndex !== claimCount || evidenceByClaim.length !== claimCount) {
    throw validationError(["sections"], "author proposal claims could not be normalized");
  }

  const input: NewArtifactInput = {
    id: artifactId(executionHash),
    // A revision must not precede its parent when the wall clock steps back.
    createdAt:
      options.createdAt ?? notBefore(new Date().toISOString(), options.currentArtifact?.createdAt),
    language: options.context.language,
    sections,
    claims,
    decisions: [],
  };

  try {
    return options.currentArtifact === null || options.currentArtifact === undefined
      ? createArtifact(input)
      : createArtifactVersion(options.currentArtifact, input);
  } catch {
    throw new z.ZodError([
      {
        code: "custom",
        path: ["revisedArtifact"],
        message: "The revised artifact could not be created from the proposal.",
        params: {
          stage: "artifact-schema-validation",
          invariantCode: "invalid_artifact_version",
        },
      },
    ]);
  }
}

/** Alias emphasizing that the function is the proposal normalization boundary. */
export const normalizeAuthorArtifactProposal = buildAuthorArtifact;
