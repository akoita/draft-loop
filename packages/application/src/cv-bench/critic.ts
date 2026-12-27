import { type BenchCase, type BenchJob, benchSubjects } from "./case.js";
import { record, records } from "./json-input.js";
import type { BenchCall, BenchRecord } from "./model-calls.js";

/*
 * The scripted critic. It judges a requirement covered when a line of the draft states an
 * accomplishment that meets it, and raises nothing else unless a scenario says so.
 */

export interface CriticBehaviour {
  /** Report each accomplishment of the job's requirements that the draft leaves out. */
  readonly reportsOmissions?: boolean;
  /** Call the first line the app added itself unsupported, as a blocking finding. */
  readonly rejectsAppLine?: boolean;
  /** Call this many of the draft's first claimed lines unsupported, as blocking findings. */
  readonly rejectsLines?: number;
  /** Requirements judged not covered whatever the draft says, by the case's ids. */
  readonly deniesRequirements?: readonly string[];
}

const accomplishmentsOf = (value: BenchCase) =>
  benchSubjects(value).flatMap((subject) =>
    subject.accomplishments.map((item) => ({ ...item, subject })),
  );

/** Every block of the draft a call carries, in order. */
export function draftBlocks(artifact: unknown): readonly BenchRecord[] {
  return records(record(artifact).sections).flatMap(({ blocks }) => records(blocks));
}

/** The ids the app gives the lines and sections it writes itself. */
const appLineId = /^(?:selection-added-|role-added-)/u;

export function critique(
  value: BenchCase,
  job: BenchJob,
  call: BenchCall,
  behaviour: CriticBehaviour = {},
) {
  const blocks = draftBlocks(call.input.artifact);
  const stated = accomplishmentsOf(value).flatMap(({ id, text }) =>
    blocks
      .filter((block) => String(block.text).includes(text))
      .map((block) => ({ id, blockId: block.id })),
  );
  const coverageJudgements = records(call.input.coverageJudgementRequests).map((request) => {
    const requirement = job.requirements.find(({ text }) => text === request.requirement);
    const denied = behaviour.deniesRequirements?.includes(requirement?.id ?? "") === true;
    const citedBlockIds = denied
      ? []
      : [
          ...new Set(
            stated
              .filter(({ id }) => requirement?.metBy.includes(id))
              .map(({ blockId }) => blockId),
          ),
        ].slice(0, 3);
    const satisfied = citedBlockIds.length > 0;
    return {
      requirementId: request.requirementId,
      verdict: satisfied ? "satisfied" : "not-satisfied",
      citedBlockIds,
      rationale: satisfied ? "The cited lines state it." : "No line of the draft states it.",
    };
  });
  const firstClaim = (block: BenchRecord) =>
    String((block.claimIds as readonly unknown[] | undefined)?.[0] ?? "");
  const rejected = [
    ...(behaviour.rejectsAppLine === true
      ? blocks.filter(({ id }) => appLineId.test(String(id))).slice(0, 1)
      : []),
    ...blocks.filter((block) => firstClaim(block) !== "").slice(0, behaviour.rejectsLines ?? 0),
  ];
  const findings = rejected.map((block, index) => ({
    id: index === 0 ? "bench-app-line" : `bench-line-${index}`,
    code: "unsupported-claim",
    category: "evidence",
    severity: "error",
    message: "The cited evidence does not support this line.",
    claimId: firstClaim(block),
    sectionId: "",
    requirementId: "",
  }));
  return { findings, coverageJudgements };
}

const maximumOmissions = 8;

export function checkOmissions(
  value: BenchCase,
  job: BenchJob,
  call: BenchCall,
  behaviour: CriticBehaviour = {},
) {
  if (behaviour.reportsOmissions !== true) return { omissions: [] };
  const wanted = new Set(job.requirements.flatMap(({ metBy }) => metBy));
  const theme = records(call.input.themes)[0]?.id;
  const omissions = accomplishmentsOf(value)
    .filter(({ id, text }) => wanted.has(id) && !String(call.input.cv).includes(text))
    .flatMap(({ text, subject }) =>
      records(call.input.chunks)
        .filter((chunk) => String(chunk.text).includes(text))
        .slice(0, 1)
        .map(({ id: chunkId }) => ({
          chunkId,
          themeId: theme,
          accomplishment: text,
          role: subject.heading,
          status: "left-out",
          move: "State it under this role.",
        })),
    );
  return { omissions: omissions.slice(0, maximumOmissions) };
}

const maximumPoints = 5;

/** The recruiter's review (#4221): the same judgements and rejections, over the CV's lines. */
export function recruiterReview(
  value: BenchCase,
  job: BenchJob,
  call: BenchCall,
  behaviour: CriticBehaviour = {},
) {
  const lines = records(call.input.lines);
  const artifact = {
    sections: [{ blocks: lines.map(({ id, text }) => ({ id, text, claimIds: [id] })) }],
  };
  const read = critique(value, job, { ...call, input: { ...call.input, artifact } }, behaviour);
  const point = { source: "", makeRoom: "", addsWeakness: false, blocking: true };
  const rejected = read.findings.map(({ claimId, message }) => ({
    ...point,
    kind: "weak-line",
    line: claimId,
    problem: message,
    action: "Correct the line or take it out.",
    proof: "",
  }));
  const wanted = new Set(job.requirements.flatMap(({ metBy }) => metBy));
  const missing =
    behaviour.reportsOmissions !== true
      ? []
      : accomplishmentsOf(value)
          .filter(
            ({ id, text }) =>
              wanted.has(id) && !lines.some((line) => String(line.text).includes(text)),
          )
          .map(({ text }, index) => ({
            ...point,
            blocking: index === 0,
            kind: "missing-proof",
            line: "",
            problem: "The CV leaves out proof the job turns on.",
            action: "State it under its role.",
            proof: text,
          }));
  const known = records((call.input.earlierReviews as BenchRecord | undefined)?.points);
  return {
    points: [...rejected, ...missing].slice(0, maximumPoints).map((entry) => ({
      ...entry,
      earlier: String(
        known.find(({ problem }) => String(problem).startsWith(String(entry.problem)))?.id ?? "",
      ),
    })),
    verdict: rejected.length + missing.length === 0 ? "send" : "not-yet",
    coverageJudgements: read.coverageJudgements,
  };
}
