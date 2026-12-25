import type { BenchAccomplishment, BenchCase, BenchJob } from "./case.js";
import { benchSubjects, roleEvidence } from "./case.js";
import { records } from "./json-input.js";
import type { BenchCall, BenchRecord } from "./model-calls.js";

/*
 * Faultless answers for the steps before the writer: the job brief, the career profile, the
 * accomplishment list and the grading of evidence against requirements. The bench tests what the
 * pipeline does with them, not how well a model reads.
 */

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "")
    .slice(0, 40);

function opportunity(job: BenchJob, call: BenchCall) {
  const sourceIds = records(call.input.sources)
    .slice(0, 1)
    .map(({ id }) => id);
  return {
    schemaVersion: 1,
    role: { value: job.role, sourceIds },
    employer: { value: job.employer, sourceIds },
    location: null,
    responsibilities: [],
    requirements: job.requirements.map(({ text, priority }) => ({
      text,
      priority,
      sourceIds,
      excerpt: text,
    })),
    priorities: [],
    contradictions: [],
  };
}

function profile(value: BenchCase, call: BenchCall) {
  const sources = records(call.input.sources);
  const facts: BenchRecord[] = [];
  const add = (
    key: string,
    category: string,
    field: string,
    statement: string,
    quote: string,
    subjectKey?: string,
  ) => {
    // A long profile is read in parts: only the part that holds the quote states the fact.
    const source = sources.find(({ text }) => String(text).includes(quote));
    if (source === undefined) return;
    facts.push({
      key,
      category,
      ...(subjectKey === undefined ? {} : { subjectKey }),
      field,
      value: statement,
      evidence: [{ sourceId: source.id, quote }],
    });
  };
  const { candidate } = value;
  add("name", "identity", "name", candidate.name, candidate.name);
  add("email", "contact", "email", candidate.email, candidate.email);
  add("location", "contact", "location", candidate.location, candidate.location);
  for (const role of value.roles) {
    const heading = `${role.title}, ${role.employer}`;
    add(`${role.id}-title`, "role", "title", role.title, heading, role.id);
    add(`${role.id}-employer`, "employer", "name", role.employer, heading, role.id);
    add(`${role.id}-dates`, "date", "period", role.dates, roleEvidence(value, role), role.id);
    for (const { id, text } of role.accomplishments) {
      add(id, "achievement", "achievement", text, text, role.id);
    }
  }
  for (const project of value.projects) {
    add(
      `${project.id}-description`,
      "project",
      "description",
      project.description,
      project.description,
      project.id,
    );
    for (const { id, text } of project.accomplishments) {
      add(id, "achievement", "achievement", text, text, project.id);
    }
  }
  const single = [
    ["education", value.education],
    ["certification", value.certifications],
    ["language", value.languages],
    ["skill", value.skills],
  ] as const;
  for (const [category, entries] of single) {
    for (const entry of entries) {
      add(`${category}-${slug(entry)}`, category, category, entry, `- ${entry}.`);
    }
  }
  return { schemaVersion: 1, facts, issues: [] };
}

/** The accomplishment list for the one subject a call asks about. */
function ledger(value: BenchCase, call: BenchCall) {
  const { subjectNumber } = call.input;
  const facts = records(call.input.facts).filter((fact) => fact.subjectNumber === subjectNumber);
  const stated = new Set(facts.map((fact) => fact.value));
  const placing = facts
    .filter(({ category }) => ["role", "employer", "date"].includes(String(category)))
    .map(({ number }) => number);
  const subject = benchSubjects(value).find(({ accomplishments }) =>
    accomplishments.some(({ text }) => stated.has(text)),
  );
  if (call.input.alreadyListed !== undefined || subject === undefined) {
    return { entries: [], patterns: [], noEntriesReason: "all-already-listed" };
  }
  const sourceNumber = (excerpt: string) =>
    records(call.input.sources).find(({ text }) => String(text).includes(excerpt))?.number ?? 0;
  const entry = (item: BenchAccomplishment) => ({
    subjectNumber,
    roleFactNumbers: placing,
    strength: item.strength,
    fields: [
      {
        name: "action",
        basis: "quoted",
        value: item.text,
        excerpt: item.text,
        sourceNumber: sourceNumber(item.text),
        entryNumbers: [],
        factNumbers: [],
      },
      {
        name: "part",
        basis: "inferred",
        value: "contributed",
        excerpt: "",
        sourceNumber: 0,
        entryNumbers: [],
        factNumbers: facts.filter((fact) => fact.value === item.text).map(({ number }) => number),
      },
    ],
  });
  return {
    entries: subject.accomplishments.map(entry),
    patterns: [],
    noEntriesReason: "has-entries",
  };
}

/** Which requirements an accomplishment meets, by the case's own statement. */
function supportsIn(value: BenchCase, job: BenchJob) {
  const accomplishments = benchSubjects(value).flatMap((subject) => subject.accomplishments);
  return (requirementText = "", passage = "") => {
    const requirement = job.requirements.find(({ text }) => requirementText.includes(text));
    return accomplishments.some(
      ({ id, text }) => requirement?.metBy.includes(id) === true && passage.includes(text),
    );
  };
}

/** Grades a passage for each requirement it is paired with. */
function grades(value: BenchCase, job: BenchJob, call: BenchCall) {
  const textOf = (entries: unknown) =>
    new Map(records(entries).map(({ id, text }) => [id, String(text)]));
  const requirements = textOf(call.input.requirements);
  const chunks = textOf(call.input.chunks);
  const supports = supportsIn(value, job);
  return {
    grades: records(call.input.pairs).map(({ requirementId, chunkId }) => {
      const held = supports(requirements.get(requirementId), chunks.get(chunkId));
      return {
        requirementId,
        chunkId,
        grade: held ? "supports" : "does-not-support",
        reason: held ? "The passage shows it." : "The passage does not show it.",
      };
    }),
  };
}

/** Reads every accomplishment against every requirement of the job. */
function jobCheck(value: BenchCase, job: BenchJob, call: BenchCall) {
  const supports = supportsIn(value, job);
  return {
    rows: records(call.input.accomplishments).map(({ id, text }) => ({
      id,
      supports: records(call.input.requirements)
        .filter((requirement) => supports(String(requirement.text), String(text)))
        .map((requirement) => requirement.id),
      partlySupports: [],
    })),
  };
}

/** Answers a step before the writer; undefined for a step it does not know. */
export function extractionAnswer(value: BenchCase, job: BenchJob, call: BenchCall): unknown {
  switch (call.outputName) {
    case "opportunity_extraction":
      return opportunity(job, call);
    case "job_reading":
      return { jobReading: null };
    case "canonical_candidate_profile_extraction":
      return profile(value, call);
    case "accomplishment_ledger":
      return ledger(value, call);
    case "accomplishment_job_check":
      return jobCheck(value, job, call);
    case "requirement_evidence_grade":
      return grades(value, job, call);
    default:
      return undefined;
  }
}
