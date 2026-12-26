import { hasRequiredArtifactSection } from "@draft-loop/artifacts";
import { writingPolicySectionOrderRuleId } from "@draft-loop/domain";
import type {
  DraftArtifact,
  JobRequirement,
  OutputConstraints,
  WritingPolicy,
  WritingPolicyRule,
} from "@draft-loop/schemas";

import { bulletFragmentMessages, findBulletFragment } from "./bullet-fragment.js";
import { findBulletSeries } from "./bullet-series.js";
import { findCandidateNarration } from "./candidate-narration.js";
import { findCvShapeIssues } from "./cv-shape.js";
import { findCvWritingIssues } from "./cv-writing-checks.js";
import { checkDocumentLanguage, wrongLanguageMessage } from "./document-language.js";
import { withPlainNumbers } from "./plain-numbers.js";
import { findRepeatedFacts } from "./repeated-fact.js";
import { findRepeatedPhrase } from "./repeated-phrase.js";
import { isRequirementCoveredByBlock } from "./requirement-coverage.js";
import { findRoleOrderIssues } from "./role-order.js";
import { findSummaryProjectNames } from "./summary-project-names.js";

export { alternativeRequirementBranches } from "./alternative-coverage.js";
export type {
  AppliedCoverageJudgements,
  CoverageJudgement,
  CoverageJudgementRequest,
  CoverageJudgementSummary,
  CoverageJudgementVerdict,
} from "./coverage-judgement.js";
export {
  applyCoverageJudgements,
  coverageJudgementRequestsFrom,
  coverageJudgementVerdicts,
  isThinLexicalPass,
  maximumCoverageJudgementCitedBlocks,
  maximumCoverageJudgementRationaleCharacters,
  maximumCoverageJudgementRequests,
} from "./coverage-judgement.js";
export { CV_HEADER_PLACEHOLDERS, cvHeaderPlaceholderSpans } from "./cv-header-placeholders.js";
export {
  criticReportedGapIds,
  judgedCoveredRequirementIds,
  withoutJudgedUncoveredFindings,
  withWordMatchGapsConfirmed,
} from "./judged-coverage.js";
export { requiredMaturityQualifiers } from "./maturity-coverage.js";
export {
  isRequirementCoveredByBlock,
  meaningfulRequirementTokenCount,
  requirementCoverageHeuristic,
} from "./requirement-coverage.js";
export type {
  RequirementCoverageAssessment,
  RequirementCoverageBasis,
  RequirementCoverageEvidence,
  RequirementCoverageStatus,
} from "./requirement-coverage-assessment.js";
export {
  assessRequirementCoverage,
  requirementCoverageBases,
  requirementCoverageRationales,
  requirementCoverageStatuses,
} from "./requirement-coverage-assessment.js";

export type ValidationSeverity = "error" | "warning";

export const validationCategories = [
  "format",
  "factuality",
  "coverage",
  "evidence",
  "quality",
] as const;

export type ValidationCategory = (typeof validationCategories)[number];

/**
 * Stable codes emitted by the deterministic checks in this package.
 * Consumers should use the code and affected ids rather than parsing messages.
 */
export type DeterministicValidationCode =
  | "missing-required-section"
  | "max-words-exceeded"
  | "max-characters-exceeded"
  | "max-length-exceeded"
  | "duplicate-content"
  | "repeated-fact"
  | "missing-cv-header"
  | "unlabelled-skills-line"
  | "unsupported-claim"
  | "unsupported-quantification"
  | "inconsistent-date"
  | "writing-policy-ascii-punctuation"
  | "writing-policy-forbidden-character"
  | "writing-policy-forbidden-term"
  | "writing-policy-section-order"
  | "uncovered-requirement"
  | "explicit-gap"
  | "wrong-language";

export interface ValidationIssue {
  readonly code: string;
  readonly severity: ValidationSeverity;
  readonly message: string;
  /** Present for deterministic findings; optional to preserve the old contract. */
  readonly category?: ValidationCategory;
  readonly claimId?: string;
  readonly sectionId?: string;
  readonly requirementId?: string;
  readonly ruleId?: string;
  readonly blockId?: string;
  readonly location?: {
    readonly start: number;
    readonly end: number;
    readonly line: number;
    readonly column: number;
  };
}

export type ValidationFinding = ValidationIssue;

export interface ValidationResult {
  readonly issues: readonly ValidationIssue[];
  readonly valid: boolean;
}

type DeterministicWritingPolicy = Pick<WritingPolicy, "content" | "version"> & {
  readonly rules?: readonly WritingPolicyRule[];
  readonly preferences?: {
    readonly sectionOrder?: readonly string[];
  };
};

export interface DeterministicValidationContext {
  readonly requirements: readonly Pick<JobRequirement, "id" | "text" | "priority">[];
  readonly outputConstraints: Pick<
    OutputConstraints,
    "requiredSections" | "maxWords" | "maxCharacters" | "maxLength"
  >;
  readonly writingPolicy?: DeterministicWritingPolicy;
}

export interface DeterministicValidationOptions {
  readonly explicitGapRequirementIds?: readonly string[];
  /** The checks run at the approval gate, where a placeholder header is an error (#1902). */
  readonly approvalGate?: boolean;
}

function normalizeText(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
}

function artifactText(artifact: DraftArtifact): string {
  return orderedArtifactSections(artifact)
    .flatMap((section) => section.blocks.map((block) => block.text))
    .join("\n");
}

function orderedArtifactSections(
  artifact: Pick<DraftArtifact, "sections">,
): readonly DraftArtifact["sections"][number][] {
  return artifact.sections
    .map((section, index) => ({ section, index }))
    .sort((left, right) => left.section.order - right.section.order || left.index - right.index)
    .map(({ section }) => section);
}

function sectionIdentity(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "").trim();
}

function sectionMatchesName(section: DraftArtifact["sections"][number], name: string): boolean {
  const identity = sectionIdentity(name);
  return sectionIdentity(section.title) === identity || sectionIdentity(section.kind) === identity;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function writingPolicyRulePattern(rule: WritingPolicyRule): RegExp {
  if (rule.kind === "forbidden-characters") {
    return new RegExp(
      `(?:${[...rule.characters].map((character) => escapeRegExp(character)).join("|")})`,
      "gu",
    );
  }
  const prefix = rule.wholeWord ? "(?<![\\p{L}\\p{N}_])" : "";
  const suffix = rule.wholeWord ? "(?![\\p{L}\\p{N}_])" : "";
  const flags = rule.caseSensitive ? "gu" : "giu";
  return new RegExp(`${prefix}${escapeRegExp(rule.term)}${suffix}`, flags);
}

function writingPolicyLocation(
  text: string,
  start: number,
  end: number,
): NonNullable<ValidationIssue["location"]> {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const line = text.slice(0, start).split("\n").length;
  return { start, end, line, column: start - lineStart + 1 };
}

interface WritingPolicyMatch {
  readonly sectionIndex: number;
  readonly blockIndex: number;
  readonly ruleIndex: number;
  readonly sectionId: string;
  readonly blockId: string;
  readonly rule: WritingPolicyRule;
  readonly location: NonNullable<ValidationIssue["location"]>;
}

function structuredWritingPolicyMatches(
  artifact: DraftArtifact,
  rules: readonly WritingPolicyRule[],
): readonly WritingPolicyMatch[] {
  const matches: WritingPolicyMatch[] = [];
  artifact.sections.forEach((section, sectionIndex) => {
    section.blocks.forEach((block, blockIndex) => {
      rules.forEach((rule, ruleIndex) => {
        for (const match of block.text.matchAll(writingPolicyRulePattern(rule))) {
          const matched = match[0];
          const start = match.index;
          if (matched === undefined || start === undefined) continue;
          matches.push({
            sectionIndex,
            blockIndex,
            ruleIndex,
            sectionId: section.id,
            blockId: block.id,
            rule,
            location: writingPolicyLocation(block.text, start, start + matched.length),
          });
        }
      });
    });
  });
  return matches.sort(
    (left, right) =>
      left.sectionIndex - right.sectionIndex ||
      left.blockIndex - right.blockIndex ||
      left.location.start - right.location.start ||
      left.ruleIndex - right.ruleIndex,
  );
}

function addStructuredWritingPolicyFindings(
  artifact: DraftArtifact,
  policy: Pick<DeterministicWritingPolicy, "version" | "rules">,
  issues: ValidationIssue[],
): void {
  if (policy.rules === undefined) return;
  for (const match of structuredWritingPolicyMatches(artifact, policy.rules)) {
    addIssue(issues, {
      code:
        match.rule.kind === "forbidden-term"
          ? "writing-policy-forbidden-term"
          : "writing-policy-forbidden-character",
      category: "format",
      severity: "warning",
      message: `draft violates writing policy ${policy.version} rule ${match.rule.id}`,
      sectionId: match.sectionId,
      ruleId: match.rule.id,
      blockId: match.blockId,
      location: match.location,
    });
  }
}

function addSectionOrderFinding(
  artifact: DraftArtifact,
  policy: Pick<DeterministicWritingPolicy, "version" | "preferences">,
  issues: ValidationIssue[],
): void {
  const sectionOrder = policy.preferences?.sectionOrder;
  if (sectionOrder === undefined || sectionOrder.length < 2) return;

  const observed = orderedArtifactSections(artifact)
    .map((section) => ({
      section,
      rank: sectionOrder.findIndex((name) => sectionMatchesName(section, name)),
    }))
    .filter((entry) => entry.rank >= 0);
  for (let index = 1; index < observed.length; index += 1) {
    const previous = observed[index - 1];
    const current = observed[index];
    if (previous === undefined || current === undefined || current.rank >= previous.rank) continue;
    addIssue(issues, {
      code: "writing-policy-section-order",
      category: "format",
      severity: "warning",
      message: `draft violates writing policy ${policy.version} rule ${writingPolicySectionOrderRuleId}`,
      sectionId: current.section.id,
      ...(current.section.blocks[0] === undefined ? {} : { blockId: current.section.blocks[0].id }),
      ruleId: writingPolicySectionOrderRuleId,
    });
    return;
  }
}

const structuredFieldJoiningWords = new Set([
  "and",
  "of",
  "for",
  "the",
  "to",
  "in",
  "at",
  "de",
  "et",
]);

/**
 * A short name-like claim, such as a title, an employer, a date range or a named skill. These
 * repeat legitimately (a headline naming the title of a role, one employer over two roles), so a
 * repeat is not duplicate content. Statements with lowercase words still are.
 */
function isStructuredFieldClaim(value: string): boolean {
  const words = value.normalize("NFKC").match(/[\p{L}\p{N}][\p{L}\p{N}.+#'’&-]*/gu) ?? [];
  return (
    words.length > 0 &&
    words.length <= 6 &&
    words.every(
      (word) => /^[\p{Lu}\p{N}]/u.test(word) || structuredFieldJoiningWords.has(word.toLowerCase()),
    )
  );
}

function wordCount(value: string): number {
  const trimmed = value.trim();
  return trimmed === "" ? 0 : trimmed.split(/\s+/u).length;
}

function addIssue(
  issues: ValidationIssue[],
  issue: ValidationIssue & { readonly category: ValidationCategory },
): void {
  issues.push(issue);
}

function metricKey(match: string): string {
  const normalized = match.normalize("NFKC").toLowerCase();
  const numberMatch = normalized.match(/\d[\d,]*(?:\.\d+)?/u);
  if (numberMatch === null) {
    return normalized.replace(/\s+/gu, "");
  }

  const number = Number(numberMatch[0].replaceAll(",", ""));
  const currency = /^\s*(?:[$€£¥]|usd\b|eur\b|gbp\b|jpy\b)/u.test(normalized) ? "currency:" : "";
  const percentage = /%|\bpercent(?:age)?\b/u.test(normalized) ? "%" : "";
  const suffixMatch = normalized.match(/[kmbx]\b/u);
  const suffix = suffixMatch ? suffixMatch[0] : "";
  return `${currency}${number}${suffix}${percentage}`;
}

export function extractMetricKeys(value: string): readonly string[] {
  const keys: string[] = [];
  const pattern =
    /(?<![\p{L}\p{N}])(?:(?:[$€£¥]\s*)|(?:usd\s+|eur\s+|gbp\s+|jpy\s+))?\d[\d,]*(?:\.\d+)?(?:\s*(?:[kmbx]|%|percent|percentage))?(?![\p{L}\p{N}])/giu;

  for (const match of withPlainNumbers(value).matchAll(pattern)) {
    const text = match[0];
    if (text === undefined) {
      continue;
    }
    const numberMatch = text.match(/\d[\d,]*(?:\.\d+)?/u);
    if (numberMatch === null) {
      continue;
    }
    const normalizedNumber = numberMatch[0].replaceAll(",", "");
    const number = Number(normalizedNumber);
    // Four-digit years are checked by the date rule, not as unsupported metrics.
    if (/^\d{4}$/u.test(normalizedNumber) && number >= 1000 && number <= 2999) {
      continue;
    }
    keys.push(metricKey(text));
  }

  return keys;
}

function extractYears(value: string): ReadonlySet<string> {
  return new Set(value.match(/\b\d{4}\b/gu) ?? []);
}

function hasImpossibleDateRange(text: string): boolean {
  const rangePattern = /\b(19\d{2}|20\d{2})\b\s*(?:-|–|—|to)\s*\b(19\d{2}|20\d{2})\b/gu;
  for (const match of text.matchAll(rangePattern)) {
    const start = Number.parseInt(match[1] ?? "0", 10);
    const end = Number.parseInt(match[2] ?? "0", 10);
    if (start > end) {
      return true;
    }
  }
  return false;
}

function hasDateConflict(claimText: string, evidenceText: string): boolean {
  if (hasImpossibleDateRange(claimText) || hasImpossibleDateRange(evidenceText)) {
    return true;
  }
  const claimYears = extractYears(claimText);
  const evidenceYears = extractYears(evidenceText);
  if (claimYears.size === 0 || evidenceYears.size === 0) {
    return false;
  }
  return [...claimYears].every((year) => !evidenceYears.has(year));
}

function freezeResult(issues: readonly ValidationIssue[]): ValidationResult {
  const frozenIssues = Object.freeze(
    issues.map((issue) =>
      Object.freeze({
        ...issue,
        ...(issue.location === undefined ? {} : { location: Object.freeze({ ...issue.location }) }),
      }),
    ),
  ) as readonly ValidationIssue[];
  return Object.freeze({
    issues: frozenIssues,
    valid: frozenIssues.every((issue) => issue.severity !== "error"),
  });
}

/** "Summary, Core areas and Experience" */
function sectionList(titles: readonly string[]): string {
  return titles.length <= 1
    ? (titles[0] ?? "")
    : `${titles.slice(0, -1).join(", ")} and ${titles.at(-1) ?? ""}`;
}

/**
 * One warning per fact the draft states in more than one section, naming each of them, so the
 * critic and the next revision can keep the fact in one place.
 */
function addRepeatedFactFindings(artifact: DraftArtifact, issues: ValidationIssue[]): void {
  const titles = new Map(artifact.sections.map(({ id, title }) => [id, title]));
  for (const fact of findRepeatedFacts(artifact.claims)) {
    const claimId = fact.claimIds[1] ?? fact.claimIds[0];
    const claim = artifact.claims.find(({ id }) => id === claimId);
    addIssue(issues, {
      code: "repeated-fact",
      category: "quality",
      severity: "warning",
      message: `the same fact is stated in ${sectionList(
        fact.sectionIds.map((id) => titles.get(id) ?? id),
      )}; state it once, in the section where it fits best`,
      ...(claimId === undefined ? {} : { claimId }),
      ...(claim === undefined ? {} : { sectionId: claim.sectionId }),
    });
  }
}

/**
 * Run local, deterministic checks over a schema-validated draft artifact.
 * Evidence excerpts are used only for matching; neither source text nor claim
 * text is copied into the returned diagnostics.
 */
export function validateDraftArtifact(
  artifact: DraftArtifact,
  context: DeterministicValidationContext,
  optionsOrGapIds: DeterministicValidationOptions | readonly string[] = {},
): ValidationResult {
  const explicitGapIds = new Set(
    Array.isArray(optionsOrGapIds)
      ? optionsOrGapIds
      : ((optionsOrGapIds as DeterministicValidationOptions).explicitGapRequirementIds ?? []),
  );
  const issues: ValidationIssue[] = [];
  const text = artifactText(artifact);
  const constraints = context.outputConstraints;
  if (context.writingPolicy !== undefined) {
    if (context.writingPolicy.rules === undefined) {
      if (
        /(?:plain\s+ascii\s+punctuation|no\s+em\s+dashes?|no\s+en\s+dashes?)/iu.test(
          context.writingPolicy.content,
        ) &&
        /[‐‑‒–—―‘’“”]/u.test(text)
      ) {
        addIssue(issues, {
          code: "writing-policy-ascii-punctuation",
          category: "format",
          severity: "warning",
          message: `draft violates writing policy ${context.writingPolicy.version}: use plain ASCII punctuation`,
        });
      }
    } else {
      addStructuredWritingPolicyFindings(artifact, context.writingPolicy, issues);
    }
    addSectionOrderFinding(artifact, context.writingPolicy, issues);
  }
  for (const requiredSection of constraints.requiredSections ?? []) {
    if (!hasRequiredArtifactSection(artifact, requiredSection)) {
      addIssue(issues, {
        code: "missing-required-section",
        category: "format",
        severity: "error",
        message: "required section is missing",
      });
    }
  }

  const words = wordCount(text);
  if (constraints.maxWords !== undefined && words > constraints.maxWords) {
    addIssue(issues, {
      code: "max-words-exceeded",
      category: "format",
      severity: "error",
      message: "draft exceeds the maximum word count",
    });
  }

  const characters = text.length;
  if (constraints.maxCharacters !== undefined && characters > constraints.maxCharacters) {
    addIssue(issues, {
      code: "max-characters-exceeded",
      category: "format",
      severity: "error",
      message: "draft exceeds the maximum character count",
    });
  }
  if (constraints.maxLength !== undefined && characters > constraints.maxLength) {
    addIssue(issues, {
      code: "max-length-exceeded",
      category: "format",
      severity: "error",
      message: "draft exceeds the legacy maximum character length",
    });
  }

  const seenBlocks = new Set<string>();
  for (const section of artifact.sections) {
    for (const block of section.blocks) {
      const normalized = normalizeText(block.text);
      if (seenBlocks.has(normalized)) {
        addIssue(issues, {
          code: "duplicate-content",
          category: "quality",
          severity: "warning",
          message: "duplicate block content",
          sectionId: section.id,
        });
      } else {
        seenBlocks.add(normalized);
      }
      const fragment =
        block.type === "bullet" ? findBulletFragment(block.text, artifact.language) : undefined;
      if (fragment !== undefined) {
        addIssue(issues, {
          code: "editorial-fragment",
          category: "quality",
          severity: "warning",
          message: `${bulletFragmentMessages[fragment.reason]}: "${fragment.quote}"`,
          sectionId: section.id,
          blockId: block.id,
          location: writingPolicyLocation(block.text, fragment.start, fragment.end),
        });
      }
      const narration = findCandidateNarration(block.text, artifact.language);
      if (narration !== undefined) {
        addIssue(issues, {
          code: "editorial-source-note",
          category: "quality",
          severity: "warning",
          message: `block narrates the candidate like a copied career note instead of CV prose: "${narration.quote}"`,
          sectionId: section.id,
          blockId: block.id,
          location: writingPolicyLocation(block.text, narration.start, narration.end),
        });
      }
      const repeated = findRepeatedPhrase(block.text);
      if (repeated !== undefined) {
        addIssue(issues, {
          code: "duplicate-content",
          category: "quality",
          severity: "warning",
          message: `block repeats "${repeated.phrase}" back to back`,
          sectionId: section.id,
          blockId: block.id,
          location: writingPolicyLocation(block.text, repeated.start, repeated.end),
        });
      }
    }
  }

  const language = checkDocumentLanguage(artifact);
  if (language.wholeDraft && language.draftLanguage !== undefined) {
    addIssue(issues, {
      code: "wrong-language",
      category: "quality",
      severity: "error",
      message: `the draft ${wrongLanguageMessage(language.expected, language.draftLanguage)}`,
    });
  }
  for (const section of language.sections) {
    addIssue(issues, {
      code: "wrong-language",
      category: "quality",
      severity: "warning",
      message: `section ${wrongLanguageMessage(language.expected, section.detected)}`,
      sectionId: section.sectionId,
    });
  }

  for (const section of artifact.sections) {
    for (const series of findBulletSeries(section.blocks)) {
      addIssue(issues, {
        code: "dense-bullet-series",
        category: "quality",
        severity: "warning",
        message: series.message,
        sectionId: section.id,
        blockId: series.blockId,
      });
    }
  }

  const seenClaims = new Set<string>();
  for (const claim of artifact.claims) {
    const normalized = normalizeText(claim.text);
    if (seenClaims.has(normalized) && !isStructuredFieldClaim(claim.text)) {
      addIssue(issues, {
        code: "duplicate-content",
        category: "quality",
        severity: "warning",
        message: "duplicate claim content",
        claimId: claim.id,
        sectionId: claim.sectionId,
      });
    } else {
      seenClaims.add(normalized);
    }
  }

  addRepeatedFactFindings(artifact, issues);
  const approvalGate =
    !Array.isArray(optionsOrGapIds) &&
    (optionsOrGapIds as DeterministicValidationOptions).approvalGate === true;
  // Context-line caveats, phrase-list summaries and Core areas that repeat Experience (#2908).
  for (const issue of findCvWritingIssues(artifact)) {
    addIssue(issues, { ...issue, category: "quality", severity: "warning" });
  }
  // Internal project names in the summary or Core areas (#3160).
  for (const issue of findSummaryProjectNames(artifact)) {
    addIssue(issues, { ...issue, category: "quality", severity: "warning" });
  }

  // Experience newest first; an error so the revision reorders it (#3474).
  for (const issue of findRoleOrderIssues(artifact)) {
    addIssue(issues, { ...issue, category: "format", severity: "error" });
  }

  for (const { blocksApproval, ...issue } of findCvShapeIssues(artifact)) {
    const severity = approvalGate && blocksApproval === true ? "error" : "warning";
    addIssue(issues, { ...issue, category: "format", severity });
  }

  for (const claim of artifact.claims) {
    if (!claim.substantive) {
      continue;
    }

    const evidenceText = claim.evidence.map((reference) => reference.excerpt).join("\n");
    if (claim.evidence.length === 0) {
      addIssue(issues, {
        code: "unsupported-claim",
        category: "evidence",
        severity: "error",
        message: "substantive claim is not linked to candidate-provided materials",
        claimId: claim.id,
        sectionId: claim.sectionId,
      });
    }

    const evidenceMetrics = new Set(extractMetricKeys(evidenceText));
    if (extractMetricKeys(claim.text).some((metric) => !evidenceMetrics.has(metric))) {
      addIssue(issues, {
        code: "unsupported-quantification",
        category: "factuality",
        severity: "error",
        message: "substantive claim contains a metric not linked to candidate-provided materials",
        claimId: claim.id,
        sectionId: claim.sectionId,
      });
    }

    if (hasDateConflict(claim.text, evidenceText)) {
      addIssue(issues, {
        code: "inconsistent-date",
        category: "factuality",
        severity: "error",
        message: "claim and candidate-provided materials contain non-overlapping years",
        claimId: claim.id,
        sectionId: claim.sectionId,
      });
    }
  }

  for (const requirement of context.requirements) {
    if (explicitGapIds.has(requirement.id)) {
      addIssue(issues, {
        code: "explicit-gap",
        category: "coverage",
        severity: "warning",
        message: "requirement is explicitly marked as a gap",
        requirementId: requirement.id,
      });
      continue;
    }
    if (!isRequirementCoveredByBlock(requirement, artifact)) {
      addIssue(issues, {
        code: "uncovered-requirement",
        category: "coverage",
        severity: requirement.priority === "critical" ? "error" : "warning",
        message: "requirement is not covered by deterministic token matching",
        requirementId: requirement.id,
      });
    }
  }

  for (const requirementId of [...explicitGapIds].sort()) {
    if (!context.requirements.some((requirement) => requirement.id === requirementId)) {
      addIssue(issues, {
        code: "explicit-gap",
        category: "coverage",
        severity: "warning",
        message: "requirement is explicitly marked as a gap",
        requirementId,
      });
    }
  }

  return freezeResult(issues);
}

export const validateArtifact = validateDraftArtifact;
export const runDeterministicValidation = validateDraftArtifact;

export {
  parseRoleDateRange,
  type RoleDate,
  type RoleDateRange,
  roleDateAfter,
} from "./role-dates.js";
