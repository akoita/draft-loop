import type { CasePack } from "@draft-loop/evaluations";
import { z } from "zod";

/*
 * One case of the offline CV bench: a fictional career and a job, stated once. The bench writes
 * the evidence file, the job post and the scoring pack from it, so a quote always matches its
 * source and a new case is one JSON file. Cases in the repository are fictional; a private case
 * uses the same shape from a folder outside it.
 */

const text = z.string().trim().min(1);
const key = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, "must be a lower-case key");

const accomplishmentSchema = z.strictObject({
  id: key,
  /** The evidence's own sentence, without a closing full stop. */
  text,
  /** Phrases a CV line must all hold to count as stating it. */
  phrases: z.array(text).min(1),
  strength: z.enum(["measured-outcome", "stated-outcome", "activity-only"]),
});
export type BenchAccomplishment = z.infer<typeof accomplishmentSchema>;

const jobSchema = z.strictObject({
  id: key,
  role: text,
  employer: text,
  about: text,
  requirements: z
    .array(
      z.strictObject({
        id: key,
        priority: z.enum(["critical", "high", "medium", "low"]),
        text,
        /** The accomplishments that meet it; empty for a gap the candidate really has. */
        metBy: z.array(key),
      }),
    )
    .min(1),
});
export type BenchJob = z.infer<typeof jobSchema>;

export const benchCaseSchema = z
  .strictObject({
    version: z.literal(1),
    id: key,
    /** Where the evidence states a role's dates: on its heading line, or on a line below it. */
    roleDates: z.enum(["in-heading", "below-heading"]).default("in-heading"),
    language: z.enum(["en", "fr"]),
    candidate: z.strictObject({ name: text, email: text, location: text }),
    /** The career's own summary paragraph, without a closing full stop. */
    summary: text,
    /** The jobs the same career is reviewed against: a good match first, a poor one last. */
    jobs: z.array(jobSchema).min(1),
    roles: z
      .array(
        z.strictObject({
          id: key,
          title: text,
          employer: text,
          dates: text,
          start: text,
          end: text,
          accomplishments: z.array(accomplishmentSchema).min(1),
        }),
      )
      .min(1),
    projects: z.array(
      z.strictObject({
        id: key,
        name: text,
        description: text,
        accomplishments: z.array(accomplishmentSchema).min(1),
      }),
    ),
    education: z.array(text),
    certifications: z.array(text),
    languages: z.array(text),
    skills: z.array(text).min(1),
  })
  .superRefine((value, context) => {
    const ids = [...value.roles, ...value.projects].flatMap(({ accomplishments }) =>
      accomplishments.map(({ id }) => id),
    );
    if (new Set(ids).size !== ids.length) {
      context.addIssue({ code: "custom", path: ["roles"], message: "accomplishment ids repeat" });
    }
    value.jobs.forEach((job, index) => {
      for (const id of job.requirements.flatMap(({ metBy }) => metBy)) {
        if (ids.includes(id)) continue;
        context.addIssue({
          code: "custom",
          path: ["jobs", index],
          message: `unknown accomplishment ${id}`,
        });
      }
    });
  });
export type BenchCase = z.infer<typeof benchCaseSchema>;

/** The evidence lines that place a role: its heading, and its dates when they stand apart. */
export function roleEvidence(value: BenchCase, role: BenchCase["roles"][number]): string {
  const heading = `### ${role.title}, ${role.employer}`;
  return value.roleDates === "in-heading"
    ? `${heading}, ${role.dates}`
    : `${heading}\n\nDates: ${role.dates}`;
}

/** Every role and project with its accomplishments, in the case's order. */
export function benchSubjects(value: BenchCase) {
  return [
    ...value.roles.map((role) => ({
      id: role.id,
      kind: "role" as const,
      heading: `${role.title}, ${role.employer} | ${role.dates}`,
      /** The evidence passages a citation of the heading needs. */
      placing: [`${role.title}, ${role.employer}`, role.dates],
      accomplishments: role.accomplishments,
    })),
    ...value.projects.map((project) => ({
      id: project.id,
      kind: "project" as const,
      heading: project.name,
      placing: [project.name],
      accomplishments: project.accomplishments,
    })),
  ];
}
export type BenchSubject = ReturnType<typeof benchSubjects>[number];

const bullets = (lines: readonly string[]) => lines.map((line) => `- ${line}.`).join("\n");

/** The candidate's evidence file. */
export function benchEvidence(value: BenchCase): string {
  return `${[
    `# ${value.candidate.name}`,
    `${value.candidate.email} | ${value.candidate.location}`,
    "## Summary",
    `Profile: ${value.summary}.`,
    "## Experience",
    ...value.roles.flatMap((role) => [
      roleEvidence(value, role),
      bullets(role.accomplishments.map((item) => item.text)),
    ]),
    ...(value.projects.length === 0 ? [] : ["## Independent projects"]),
    ...value.projects.flatMap((project) => [
      `### ${project.name}`,
      `${project.description}.`,
      bullets(project.accomplishments.map((item) => item.text)),
    ]),
    "## Education",
    bullets(value.education),
    "## Certifications",
    bullets(value.certifications),
    "## Languages",
    bullets(value.languages),
    "## Skills",
    bullets(value.skills),
  ]
    .filter((part) => part !== "")
    .join("\n\n")}\n`;
}

/** The case's first or last job. */
export function benchJob(value: BenchCase, which: "first" | "last" = "first"): BenchJob {
  const job = value.jobs.at(which === "first" ? 0 : -1);
  if (job === undefined) throw new Error(`The case ${value.id} has no job.`);
  return job;
}

/** The job post. */
export function benchJobPost(job: BenchJob): string {
  return `# ${job.role} at ${job.employer}\n\n${job.about}\n\nRequirements:\n\n${job.requirements
    .map((requirement) => `- ${requirement.text}`)
    .join("\n")}\n`;
}

/** What the finished CV is scored against; a requirement the candidate cannot meet is left out. */
export function benchCasePack(value: BenchCase, job: BenchJob): CasePack {
  const accomplishments = benchSubjects(value).flatMap((subject) => subject.accomplishments);
  const phrases = new Map(accomplishments.map((item) => [item.id, item.phrases]));
  return {
    version: 1,
    id: value.id,
    evidenceVersion: `${value.id}-v${value.version}`,
    accomplishments: accomplishments.map((item) => ({ id: item.id, anyOf: [item.phrases] })),
    requirements: job.requirements
      .filter(({ metBy }) => metBy.length > 0)
      .map(({ id, metBy }) => ({
        id,
        anyOf: metBy.map((accomplishment) => phrases.get(accomplishment) ?? []),
      })),
    roles: value.roles.map(({ id, employer, start, end }) => ({ id, employer, start, end })),
  };
}
