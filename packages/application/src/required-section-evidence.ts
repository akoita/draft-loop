import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type {
  AuthorArtifactProposal,
  CandidateKnowledgeRetrievalStatus,
} from "@draft-loop/schemas";
import {
  isCandidateEvidenceIdCommentLine,
  parseLeadingMarkdownHeading,
} from "./candidate-knowledge-heading.js";
import { isProductionSkillsRecord } from "./candidate-production-skills-evidence.js";
import { rememberedForEvidence } from "./evidence-memo.js";

const sectionTokenPattern = /[\p{L}\p{N}]+/gu;
const unavailableSectionTextPattern =
  /\b(?:unavailable|not\s+available|not\s+provided|not\s+listed|not\s+specified|unknown|none(?:\s+(?:listed|provided|specified))?|no\s+(?:information|details?|data|records?|content|entries?)|not\s+applicable)\b|\bn\s*\/\s*a\b/iu;

interface SectionVocabulary {
  readonly identities: readonly string[];
  readonly queryTerms: readonly string[];
  readonly evidenceTerms: readonly string[];
  /** Role-neutral shapes that mark a clause as this section's content, such as a dated period. */
  readonly evidencePatterns?: readonly RegExp[];
}

/** A dated period such as "2021 to present", "2019-2023" or "since September 2020". */
const periodPattern =
  /\b(?:19|20)\d{2}\s*(?:-|–|—|to|until)\s*(?:(?:19|20)\d{2}|present|now|today)\b|\bsince\s+(?:[a-z]+\s+)?(?:19|20)\d{2}\b/iu;

const sectionVocabularies: readonly SectionVocabulary[] = Object.freeze([
  {
    identities: ["summary", "professionalsummary", "profile", "objective", "overview"],
    queryTerms: ["summary", "profile", "objective", "overview", "headline"],
    evidenceTerms: ["summary", "profile", "objective", "overview", "headline"],
  },
  {
    identities: [
      "experience",
      "professionalexperience",
      "workexperience",
      "employment",
      "employmenthistory",
      "workhistory",
      "roles",
      "placements",
      "clinicalplacements",
    ],
    queryTerms: [
      "experience",
      "employment",
      "work",
      "career",
      "role",
      "position",
      "organisation",
      "organization",
      "period",
      "placement",
      "placements",
    ],
    evidenceTerms: [
      "experience",
      "employment",
      "career",
      "role",
      "position",
      "organisation",
      "organization",
      "period",
      "placement",
      "placements",
    ],
    evidencePatterns: [periodPattern],
  },
  {
    identities: [
      "education",
      "academicbackground",
      "academicexperience",
      "qualifications",
      "degrees",
    ],
    queryTerms: [
      "education",
      "academic",
      "degree",
      "degrees",
      "bachelor",
      "master",
      "msc",
      "bsc",
      "phd",
      "doctorate",
      "university",
      "college",
      "school",
      "studied",
      "diploma",
      "apprenticeship",
      "pgce",
      "nvq",
      "btec",
    ],
    evidenceTerms: [
      "education",
      "academic",
      "degree",
      "degrees",
      "bachelor",
      "master",
      "msc",
      "bsc",
      "phd",
      "doctorate",
      "university",
      "college",
      "school",
      "studied",
      "diploma",
      "apprenticeship",
      "pgce",
      "nvq",
      "btec",
    ],
  },
  {
    identities: [
      "certification",
      "certifications",
      "certificate",
      "certificates",
      "certified",
      "credential",
      "credentials",
      "licenses",
      "licensesandcertifications",
      "licences",
      "licencesandcertifications",
      "registrations",
      "registrationsandlicences",
      "registrationsandlicenses",
      "professionalregistrations",
      "accreditations",
    ],
    queryTerms: [
      "certification",
      "certifications",
      "certificate",
      "certificates",
      "certified",
      "credential",
      "credentials",
      "license",
      "licensed",
      "training",
      "licence",
      "licenced",
      "registration",
      "registered",
      "accreditation",
      "accredited",
      "chartered",
      "card",
    ],
    evidenceTerms: [
      "certification",
      "certifications",
      "certificate",
      "certificates",
      "certified",
      "credential",
      "credentials",
      "license",
      "licensed",
      "training",
      "licence",
      "licenced",
      "registration",
      "registered",
      "accreditation",
      "accredited",
      "chartered",
      "card",
    ],
  },
  {
    identities: ["language", "languages", "spokenlanguages", "languageskills"],
    queryTerms: [
      "language",
      "languages",
      "fluent",
      "fluency",
      "native",
      "proficient",
      "english",
      "french",
      "german",
      "spanish",
      "italian",
      "portuguese",
      "dutch",
      "mandarin",
      "japanese",
      "korean",
      "arabic",
      "russian",
    ],
    evidenceTerms: [
      "language",
      "languages",
      "fluent",
      "fluency",
      "native",
      "proficient",
      "english",
      "french",
      "german",
      "spanish",
      "italian",
      "portuguese",
      "dutch",
      "mandarin",
      "japanese",
      "korean",
      "arabic",
      "russian",
    ],
  },
  {
    identities: [
      "skill",
      "skills",
      "technicalskills",
      "technologies",
      "techstack",
      "tools",
      "keyskills",
      "competencies",
      "corecompetencies",
      "capabilities",
    ],
    queryTerms: [
      "skill",
      "skills",
      "technology",
      "technologies",
      "technical",
      "stack",
      "programming",
      "competencies",
      "competency",
      "capabilities",
    ],
    evidenceTerms: [
      "skill",
      "skills",
      "technology",
      "technologies",
      "technical",
      "stack",
      "programming",
      "competencies",
      "competency",
      "capabilities",
    ],
  },
  {
    identities: ["project", "projects", "portfolio", "selectedprojects", "personalprojects"],
    queryTerms: [
      "project",
      "projects",
      "portfolio",
      "prototype",
      "prototypes",
      "experiment",
      "experiments",
    ],
    evidenceTerms: [
      "project",
      "projects",
      "portfolio",
      "prototype",
      "prototypes",
      "experiment",
      "experiments",
    ],
  },
]);

export interface RequiredSectionQuery {
  readonly section: string;
  readonly query: string;
}

export interface RequiredSectionRetrievalResult {
  readonly status: CandidateKnowledgeRetrievalStatus;
  readonly hits: readonly ScoredEvidenceChunk[];
}

export interface RequiredSectionSupplement {
  readonly section: string;
  readonly result: RequiredSectionRetrievalResult;
}

export interface RequiredSectionProposalIssue {
  readonly path: PropertyKey[];
  readonly code: "required_section_evidence_omitted";
  readonly message: string;
}

function normalized(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("en-US");
}

function sectionIdentity(value: string): string {
  return normalized(value).replace(/\s+/gu, "").trim();
}

function tokens(value: string): readonly string[] {
  return normalized(value).match(sectionTokenPattern) ?? [];
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values.filter((value) => value.trim() !== ""))];
}

function vocabularyFor(section: string): SectionVocabulary | undefined {
  const identity = sectionIdentity(section);
  return sectionVocabularies.find((vocabulary) => vocabulary.identities.includes(identity));
}

/** The section vocabulary a required-section name belongs to, named by its first identity. */
export function requiredSectionFamily(section: string): string | undefined {
  return vocabularyFor(section)?.identities[0];
}

/** Identify required-section names covered by the existing Skills vocabulary. */
export function isSkillsRequiredSection(section: string): boolean {
  return vocabularyFor(section)?.identities.includes("skills") ?? false;
}

function sectionQueryTerms(section: string): readonly string[] {
  const vocabulary = vocabularyFor(section);
  return unique([...(tokens(section) ?? []), ...(vocabulary?.queryTerms ?? [])]).slice(0, 32);
}

function evidenceTermsFor(section: string): readonly string[] {
  const vocabulary = vocabularyFor(section);
  return unique([...(tokens(section) ?? []), ...(vocabulary?.evidenceTerms ?? [])]);
}

function textHasTerm(text: string, term: string): boolean {
  const normalizedTerm = normalized(term);
  if (normalizedTerm.includes(" ")) return normalized(text).includes(normalizedTerm);
  return new Set(tokens(text)).has(normalizedTerm);
}

function headingIdentity(value: string): string {
  return sectionIdentity(value.replace(/^\s*#{1,6}\s*/u, "").replace(/[:\-–—]\s*$/u, ""));
}

/** Match only an exact leading heading title or one of the section's existing terms. */
export function matchesRequiredSectionHeading(section: string, text: string): boolean {
  const heading = parseLeadingMarkdownHeading(text);
  if (heading === undefined) return false;
  const identity = headingIdentity(heading.line);
  return (
    identity === sectionIdentity(section) ||
    evidenceTermsFor(section).some((term) => identity === sectionIdentity(term))
  );
}

function hasContentBeyondHeading(section: string, text: string): boolean {
  return contentClauses(section, text).length > 0;
}

function stripLeadingEvidenceIdComment(text: string): string {
  const lines = text.split(/\r?\n/u);
  return isCandidateEvidenceIdCommentLine(lines[0] ?? "") ? lines.slice(1).join("\n") : text;
}

/** Missing details are local to their clause, not evidence that the whole section is absent. */
function contentClauses(section: string, text: string): readonly string[] {
  const withoutComment = stripLeadingEvidenceIdComment(text);
  const heading = parseLeadingMarkdownHeading(withoutComment);
  const contentText =
    heading !== undefined && matchesRequiredSectionHeading(section, withoutComment)
      ? withoutComment.split(/\r?\n/u).slice(1).join("\n")
      : withoutComment;
  return contentText
    .split(/[\n;,]|\.\s+/u)
    .map((clause) => clause.trim())
    .filter(
      (clause) =>
        tokens(clause).length > 0 &&
        headingIdentity(clause.replace(/\.$/u, "")) !== sectionIdentity(section) &&
        !unavailableSectionTextPattern.test(clause) &&
        !/^(?:[-*]\s*)?no\b/iu.test(clause),
    );
}

/** Build a bounded lexical query for one required section. */
export function requiredSectionQuery(section: string): string {
  return sectionQueryTerms(section).join(" ").slice(0, 1_000);
}

/** Reserve at most one supplementary query slot for each required section. */
export function requiredSectionQueries(
  requiredSections: readonly string[],
  limit: number,
): readonly RequiredSectionQuery[] {
  const maximum = Math.max(0, limit - 1);
  const seen = new Set<string>();
  const queries: RequiredSectionQuery[] = [];
  for (const section of requiredSections) {
    const trimmed = section.trim();
    const identity = sectionIdentity(trimmed);
    if (trimmed === "" || seen.has(identity) || queries.length >= maximum) continue;
    seen.add(identity);
    queries.push({ section: trimmed, query: requiredSectionQuery(trimmed) });
  }
  return Object.freeze(queries.map((query) => Object.freeze(query)));
}

/** Identify retrieved source content that can support a required section. */
export function matchesRequiredSectionEvidence(section: string, text: string): boolean {
  if (isSkillsRequiredSection(section) && isProductionSkillsRecord(text)) return true;
  const sectionTerms = evidenceTermsFor(section);
  const clauses = contentClauses(section, text);
  if (clauses.length === 0) return false;
  const hasRequiredHeading = matchesRequiredSectionHeading(section, text);
  const hasHeading = text
    .split(/\r?\n/u)
    .some((line) => headingIdentity(line) === sectionIdentity(section));
  return (
    hasRequiredHeading ||
    hasHeading ||
    clauses.some((clause) => sectionTerms.some((term) => textHasTerm(clause, term))) ||
    clauses.some((clause) =>
      (vocabularyFor(section)?.evidencePatterns ?? []).some((pattern) => pattern.test(clause)),
    )
  );
}

export function hasRequiredSectionEvidence(
  section: string,
  retrievedEvidence: readonly ScoredEvidenceChunk[],
): boolean {
  return rememberedForEvidence(retrievedEvidence, "required-section", [section], () =>
    retrievedEvidence.some((chunk) => matchesRequiredSectionEvidence(section, chunk.text)),
  );
}

function matchesRequiredSection(
  section: AuthorArtifactProposal["sections"][number],
  requiredSection: string,
): boolean {
  const identity = sectionIdentity(requiredSection);
  return sectionIdentity(section.title) === identity || sectionIdentity(section.kind) === identity;
}

function sectionHasContent(
  section: AuthorArtifactProposal["sections"][number],
  requiredSection: string,
): boolean {
  return section.blocks.some((block) => {
    const text = block.text.trim();
    return (
      hasContentBeyondHeading(requiredSection, text) &&
      hasContentBeyondHeading(section.title, text) &&
      headingIdentity(text) !== sectionIdentity(requiredSection) &&
      headingIdentity(text) !== sectionIdentity(section.title)
    );
  });
}

/** Reject provider placeholders only when the selected evidence establishes content. */
export function requiredSectionProposalIssues(
  proposal: AuthorArtifactProposal,
  requiredSections: readonly string[],
  retrievedEvidence: readonly ScoredEvidenceChunk[],
): readonly RequiredSectionProposalIssue[] {
  const issues: RequiredSectionProposalIssue[] = [];
  for (const requiredSection of requiredSections) {
    if (!hasRequiredSectionEvidence(requiredSection, retrievedEvidence)) continue;
    const sectionIndex = proposal.sections.findIndex((section) =>
      matchesRequiredSection(section, requiredSection),
    );
    const section = sectionIndex < 0 ? undefined : proposal.sections[sectionIndex];
    if (section !== undefined && sectionHasContent(section, requiredSection)) continue;
    issues.push({
      path: sectionIndex < 0 ? ["sections"] : ["sections", sectionIndex],
      code: "required_section_evidence_omitted",
      message: "required section omits content established by retrieved candidate evidence",
    });
  }
  return Object.freeze(issues.map((issue) => Object.freeze(issue)));
}

/** Merge primary retrieval with matched, one-hit-per-section supplementary results. */
export function mergeRequiredSectionEvidence(
  primary: RequiredSectionRetrievalResult,
  supplements: readonly RequiredSectionSupplement[],
  limit: number,
): readonly ScoredEvidenceChunk[] {
  if (limit < 1) return [];
  const primaryById = new Map<string, ScoredEvidenceChunk>();
  for (const hit of primary.hits) {
    if (!primaryById.has(hit.id)) primaryById.set(hit.id, hit);
  }
  const primaryHits = [...primaryById.values()];
  const matchedCandidates: ScoredEvidenceChunk[] = [];
  const candidateIds = new Set<string>();
  for (const supplement of supplements) {
    if (supplement.result.status !== "matched") continue;
    const hit = supplement.result.hits.find((candidate) =>
      matchesRequiredSectionEvidence(supplement.section, candidate.text),
    );
    if (hit === undefined || candidateIds.has(hit.id)) continue;
    candidateIds.add(hit.id);
    matchedCandidates.push(hit);
  }

  const capacity = Math.floor(limit);
  let primaryPrefixSize = Math.min(primaryHits.length, capacity);
  const reservedIds = new Set<string>();
  let reservationChanged = true;
  while (reservationChanged) {
    reservationChanged = false;
    const primaryPrefixIds = new Set(primaryHits.slice(0, primaryPrefixSize).map((hit) => hit.id));
    for (const candidate of matchedCandidates) {
      if (primaryPrefixIds.has(candidate.id) || reservedIds.has(candidate.id)) continue;
      reservedIds.add(candidate.id);
      reservationChanged = true;
    }
    if (reservationChanged) {
      primaryPrefixSize = Math.min(primaryHits.length, Math.max(0, capacity - reservedIds.size));
    }
  }

  const selected: ScoredEvidenceChunk[] = [
    ...primaryHits.slice(0, primaryPrefixSize),
    ...matchedCandidates.filter((candidate) => reservedIds.has(candidate.id)),
  ];
  const selectedIds = new Set(selected.map((hit) => hit.id));
  for (const supplement of supplements) {
    if (selected.length >= limit || supplement.result.status !== "matched") break;
    for (const hit of supplement.result.hits) {
      if (selected.length >= limit) break;
      if (selectedIds.has(hit.id) || !matchesRequiredSectionEvidence(supplement.section, hit.text))
        continue;
      selectedIds.add(hit.id);
      selected.push(hit);
    }
  }
  return Object.freeze(selected.slice(0, limit));
}
