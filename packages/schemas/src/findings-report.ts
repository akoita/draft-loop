import { z } from "zod";

import { cvSelectionTiers } from "./cv-selection.js";
import { cvSelectionAbsences, runRecordFindingDecisions } from "./run-record.js";

/**
 * A run's findings report (#3421): what the critic found in every round, the person's decision on
 * each finding, the requirement coverage and the evidence references, as they stand at the moment
 * the report is made. It holds no draft text and no evidence excerpt: evidence is named by source
 * and line range only, so the report can travel without copying candidate material.
 */

export const findingsReportFormats = ["json", "markdown", "csv"] as const;
export type FindingsReportFormat = (typeof findingsReportFormats)[number];

export const findingsReportVersion = 1;

const modelSchema = z.strictObject({ company: z.string(), modelId: z.string() });

/**
 * What became of a finding in the next round (#4178): raised again; not raised again while its
 * text changed or left, or stands word for word; or not raised again with no certain text to
 * compare. Only a changed text can be a correction.
 */
export const findingFollowUps = [
  "raised-again",
  "text-changed",
  "text-unchanged",
  "not-raised",
] as const;
export type FindingFollowUp = (typeof findingFollowUps)[number];

export const findingsReportFindingSchema = z.strictObject({
  round: z.number().int().nonnegative(),
  id: z.string(),
  severity: z.string(),
  category: z.string(),
  code: z.string(),
  message: z.string(),
  decision: z.enum(runRecordFindingDecisions),
  requirementId: z.string().optional(),
  sectionId: z.string().optional(),
  claimId: z.string().optional(),
  /** How the finding relates to the round before: `new`, or `carried` when the same code and target were found there. */
  change: z.enum(["new", "carried"]),
  /** What the next reviewed round did with it; absent in the latest one and in older reports. */
  followUp: z.enum(findingFollowUps).optional(),
});

export const findingsReportEvidenceSchema = z.strictObject({
  source: z.string().optional(),
  lineStart: z.number().int().nonnegative().optional(),
  lineEnd: z.number().int().nonnegative().optional(),
  grade: z.string().optional(),
});

export const findingsReportCoverageSchema = z.strictObject({
  requirementId: z.string(),
  text: z.string().optional(),
  kind: z.string().optional(),
  /** The critic's latest verdict; absent when the current round has no coverage judgement. */
  status: z.string().optional(),
  rationale: z.string().optional(),
  /** Evidence the run's requirement-evidence map graded as supporting, by reference only. */
  evidence: z.array(findingsReportEvidenceSchema),
});

export const findingsReportRoundSchema = z.strictObject({
  number: z.number().int().nonnegative(),
  state: z.string(),
  findings: z.number().int().nonnegative(),
  blocking: z.number().int().nonnegative(),
  /** Findings of the round before that this round no longer reports, corrected or not. */
  gone: z.number().int().nonnegative(),
  /** Those among them whose text did not change, so nothing shows a correction (#4178). */
  goneTextUnchanged: z.number().int().nonnegative().optional(),
});

/**
 * The run's CV selection (#3544) by reference only: ledger entry ids, their tiers, the
 * requirements they answer and the fixed reason. Entry words stay in the ledger.
 */
export const findingsReportCvSelectionSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("selected"),
    ledger: z.strictObject({ id: z.string(), version: z.number().int().positive() }),
    /** Role subjects in CV order; undated ones follow the dated ones. */
    roleOrder: z.array(z.string()),
    items: z.array(
      z.strictObject({
        entryId: z.string(),
        subjectId: z.string(),
        tier: z.enum(cvSelectionTiers),
        supports: z.array(z.string()),
        partlySupports: z.array(z.string()),
        reason: z.string(),
      }),
    ),
    unansweredRequirementIds: z.array(z.string()),
  }),
  z.strictObject({ status: z.literal("none"), reason: z.enum(cvSelectionAbsences) }),
]);

const coverageCountSchema = z.strictObject({
  covered: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});

export const findingsReportSchema = z.strictObject({
  version: z.literal(findingsReportVersion),
  runId: z.string(),
  generatedAt: z.string(),
  run: z.strictObject({
    state: z.string(),
    round: z.number().int().nonnegative(),
    updatedAt: z.string(),
  }),
  models: z.strictObject({ author: modelSchema, critic: modelSchema }).nullable(),
  promptVersions: z.strictObject({ author: z.string(), critic: z.string() }).nullable(),
  summary: z.strictObject({
    findings: z.number().int().nonnegative(),
    blocking: z.number().int().nonnegative(),
    warnings: z.number().int().nonnegative(),
    open: z.number().int().nonnegative(),
    decisions: z.partialRecord(z.enum(runRecordFindingDecisions), z.number().int().nonnegative()),
    categories: z.record(z.string(), z.number().int().nonnegative()),
    /**
     * What the current round covers (#4170). Relevance is scored on the requirements alone;
     * responsibilities are absent when the run checked none. Absent without a coverage judgement.
     */
    coverage: z
      .strictObject({
        requirements: coverageCountSchema,
        responsibilities: coverageCountSchema.optional(),
      })
      .optional(),
  }),
  coverage: z.array(findingsReportCoverageSchema),
  rounds: z.array(findingsReportRoundSchema),
  findings: z.array(findingsReportFindingSchema),
  /** Absent when the run did not run the selection step. */
  cvSelection: findingsReportCvSelectionSchema.optional(),
});

export type FindingsReport = z.infer<typeof findingsReportSchema>;
export type FindingsReportFinding = z.infer<typeof findingsReportFindingSchema>;
export type FindingsReportCoverage = z.infer<typeof findingsReportCoverageSchema>;
export type FindingsReportCvSelection = z.infer<typeof findingsReportCvSelectionSchema>;
