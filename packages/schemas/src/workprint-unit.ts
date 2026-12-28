import { z } from "zod";
import {
  type WorkJournalNoteInput,
  workJournalLimits,
  workJournalLinkSchema,
  workJournalNoteInputSchema,
} from "./work-journal.js";

/**
 * A Workprint work unit (#3648), as Workprint's read API `GET /v1/units` returns it under a grant:
 * one piece of work a person did with an agent, with its outcome and proof. Mirrors Workprint's
 * `schemas/work-unit.schema.json` (`workprint-unit-v1`). A shared unit carries no session
 * references; the schema refuses one that does, so local session ids never reach the journal.
 */

const dateTime = z.iso.datetime({ offset: true });

export const workprintOutcomes = [
  "shipped",
  "fixed",
  "diagnosed",
  "configured",
  "decided",
] as const;

export const workprintProofTypes = [
  "commit",
  "pull_request",
  "test_run",
  "command",
  "document",
  "agent_trace",
] as const;

export const workprintUnitSchema = z
  .object({
    schema_version: z.literal("workprint-unit-v1"),
    id: z.string().min(1),
    title: z.string().min(1).max(120),
    summary: z.string().min(1),
    project: z
      .object({ name: z.string().regex(/^[^/\\]+$/u, "must be a label, not a path") })
      .strict(),
    started_at: dateTime,
    ended_at: dateTime,
    outcome: z.enum(workprintOutcomes),
    skills: z.array(z.string().min(1)),
    proof: z
      .array(
        z
          .object({
            type: z.enum(workprintProofTypes),
            ref: z.string().min(1),
            summary: z.string().optional(),
          })
          .strict(),
      )
      .min(1),
    contribution: z.object({ person: z.string().min(1), agent: z.string().optional() }).strict(),
    review: z
      .object({
        state: z.enum(["candidate", "kept", "edited", "dropped"]),
        decided_at: dateTime.optional(),
      })
      .strict(),
    redaction: z
      .object({
        rules_version: z.string().min(1),
        scanned_at: dateTime,
        findings: z.number().int().min(0),
      })
      .strict(),
    created_at: dateTime,
  })
  .strict();
export type WorkprintUnit = z.infer<typeof workprintUnitSchema>;

/** The read API's answer to `GET /v1/units`: the grant's view and the units it covers. */
export const workprintUnitsResponseSchema = z.object({
  grant: z.object({ id: z.string(), service: z.string() }).loose(),
  units: z.array(z.unknown()),
});

/** The key that makes the journal answer `duplicate`, the same one `workprint share` sends. */
export function workprintDedupeKey(unit: Pick<WorkprintUnit, "id">): string {
  return `workprint:${unit.id}`;
}

const technologyMaxLength = 60;
const verifiedByMax = 300;

function ellipsize(value: string, max: number): string {
  const characters = [...value];
  return characters.length > max ? `${characters.slice(0, max - 1).join("")}…` : value;
}

function day(value: string): string {
  return new Date(value).toISOString().slice(0, 10);
}

/** How the outcome was checked, in one line, from the first proof that checks something. */
function verifiedBy(unit: WorkprintUnit): string | undefined {
  const lead: Partial<Record<WorkprintUnit["proof"][number]["type"], string>> = {
    test_run: "A test run passed: ",
    command: "A command succeeded: ",
    document: "Written down in ",
    commit: "Committed as ",
    pull_request: "Opened as pull request ",
  };
  for (const proof of unit.proof) {
    const prefix = lead[proof.type];
    if (prefix === undefined) continue;
    return ellipsize(`${prefix}${proof.ref}`.split(/\s+/u).join(" ").trim(), verifiedByMax);
  }
  return undefined;
}

/** The pull requests the proof names by full https address, once each, as the note's links. */
function pullRequestLinks(unit: WorkprintUnit): readonly { kind: "pull-request"; url: string }[] {
  const links = new Map<string, { kind: "pull-request"; url: string }>();
  for (const { type, ref } of unit.proof) {
    const link = { kind: "pull-request", url: ref.trim() } as const;
    if (type !== "pull_request" || !workJournalLinkSchema.safeParse(link).success) continue;
    links.set(link.url.toLowerCase(), link);
  }
  return [...links.values()].slice(0, workJournalLimits.linksMax);
}

export type WorkprintNoteResult =
  | { readonly ok: true; readonly note: WorkJournalNoteInput }
  | { readonly ok: false; readonly reason: string };

/**
 * Maps a unit to a pending work journal note, as `workprint share` does (Workprint ADR 0007):
 * role `directed`, visibility `unknown`, category `other`, the outcome, `verified_by` from the
 * first checking proof, its pull request addresses as links, and `dedupe_key`
 * `workprint:<unit id>`. Only a kept or edited unit with a clean redaction scan maps; otherwise the reason says what to fix in Workprint's review.
 */
export function workJournalNoteFromWorkprintUnit(unit: WorkprintUnit): WorkprintNoteResult {
  if (unit.review.state !== "kept" && unit.review.state !== "edited") {
    return { ok: false, reason: "it is not kept in Workprint's review" };
  }
  if (unit.redaction.findings > 0) {
    return { ok: false, reason: "its redaction scan found something to remove" };
  }
  const seen = new Set<string>();
  const technologies: string[] = [];
  for (const raw of unit.skills) {
    const skill = raw.trim();
    const key = skill.toLowerCase();
    if (skill === "" || [...skill].length > technologyMaxLength || seen.has(key)) continue;
    if (technologies.length === workJournalLimits.technologiesMax) break;
    seen.add(key);
    technologies.push(skill);
  }
  const person = unit.contribution.person.trim();
  const summary = ellipsize(
    person === "" ? unit.summary.trim() : `${unit.summary.trim()}\n\nMy part: ${person}`,
    workJournalLimits.summaryMax,
  );
  const start = day(unit.started_at);
  const end = day(unit.ended_at);
  const links = pullRequestLinks(unit);
  const proof = unit.outcome === "shipped" ? undefined : verifiedBy(unit);
  const candidate = {
    title: unit.title.trim(),
    summary,
    period: end === start ? { start } : { start, end },
    project: { name: unit.project.name, visibility: "unknown" },
    technologies,
    ...(links.length === 0 ? {} : { links }),
    category: "other",
    candidate_role: ["directed"],
    outcome: unit.outcome,
    ...(proof === undefined ? {} : { verified_by: proof }),
    dedupe_key: workprintDedupeKey(unit),
  };
  if ([...candidate.title].length < workJournalLimits.titleMin) {
    return { ok: false, reason: "the title is too short; lengthen it in Workprint's review" };
  }
  if ([...summary].length < workJournalLimits.summaryMin) {
    return { ok: false, reason: "the summary is too short; say more in Workprint's review" };
  }
  if (technologies.length === 0) {
    return { ok: false, reason: "it names no skill; add one in Workprint's review" };
  }
  if (unit.outcome !== "shipped" && (proof === undefined || [...proof].length < 10)) {
    return { ok: false, reason: "its proof does not say how the outcome was checked" };
  }
  const parsed = workJournalNoteInputSchema.safeParse(candidate);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))];
    return { ok: false, reason: `the journal refuses its ${fields.join(", ")}` };
  }
  return { ok: true, note: parsed.data };
}
