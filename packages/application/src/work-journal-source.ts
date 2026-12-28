import type { SourceSensitivityTier } from "@draft-loop/domain/source-sensitivity";
import type { WorkJournalOutcome, WorkJournalStoredNote } from "@draft-loop/schemas/work-journal";
import type {
  AddedHostedKnowledgeSource,
  HostedKnowledgeIntake,
} from "./hosted-knowledge-intake.js";
import type { HostedSensitivityRules } from "./hosted-sensitivity-rules.js";
import { renderProjectCardSections } from "./project-card-source.js";
import type { SourceSensitivityRuleInput } from "./source-sensitivity-service.js";
import type { WorkJournalPublish, WorkJournalPublishInput } from "./work-journal.js";

/**
 * An approved work-journal note as career evidence (#2022): a Markdown knowledge source with the
 * `work-journal` evidence kind and sensitivity rules that follow the project's visibility. The
 * same note always renders the same bytes, so a second approval finds the source already present.
 */

export const workJournalSourceMediaType = "text/markdown";

const roleLabels = {
  designed: "Designed",
  implemented: "Implemented",
  directed: "Directed",
  reviewed: "Reviewed",
} as const;

/**
 * What each outcome of work without a pull request lets a CV say (#3450). A shipped note adds no
 * section, so notes filed before outcomes existed render the same bytes.
 */
const outcomeLabels: Readonly<Record<Exclude<WorkJournalOutcome, "shipped">, string>> = {
  fixed:
    "Fixed: a fix was applied and verified, without a pull request. Claim fixed or resolved, not built or shipped.",
  diagnosed:
    "Diagnosed: the cause was found and confirmed; no change shipped. Claim diagnosed or investigated, not built, fixed or shipped.",
  configured:
    "Configured: a setup was made to work end to end. Claim set up or integrated, not built or shipped.",
  decided:
    "Decided: a design decision was made and written down. Claim designed or chose, not built or shipped.",
};

/**
 * The top heading; the note id keeps it unique in the knowledge base, so rules match one note.
 * Markdown punctuation is dropped from the title, so the heading reads back exactly as written.
 */
export function workJournalSourceHeading(note: WorkJournalStoredNote): string {
  const title = note.content.title
    .replace(/[\\`*_[\]<>#|]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
  return `${note.project_card === undefined ? "Work journal" : "Project"}: ${title} (${note.id})`;
}

/** Text placed in Markdown stays text: no heading, list or link syntax from the agent. */
export function workJournalPlainText(value: string): string {
  return value.replace(/[\\`*_[\]<>#|]/gu, (character) => `\\${character}`);
}

function bullet(value: string): string {
  return `- ${workJournalPlainText(value)}`;
}

export function workJournalMetricBullet(
  metric: WorkJournalStoredNote["content"]["metrics"][number],
): string {
  return bullet(`${metric.description} (measured by ${metric.how_measured ?? ""})`);
}

export function renderWorkJournalMarkdown(note: WorkJournalStoredNote): string {
  const { content } = note;
  const period =
    content.period.end === undefined || content.period.end === content.period.start
      ? content.period.start
      : `${content.period.start} to ${content.period.end}`;
  const project = [
    bullet(`Project: ${content.project.name} (${content.project.visibility})`),
    ...(content.project.repository === undefined
      ? []
      : [bullet(`Repository: ${content.project.repository}`)]),
    ...content.links.map((link) => `- ${link.kind}: <${link.url}>`),
  ];
  if (note.project_card !== undefined) {
    const sections = renderProjectCardSections(note, note.project_card, {
      heading: workJournalSourceHeading(note),
      plain: workJournalPlainText,
      bullet,
      project: project.join("\n"),
    });
    return `${sections.join("\n\n")}\n`;
  }
  const sections = [
    `# ${workJournalSourceHeading(note)}`,
    "Candidate-provided evidence: a note recorded from an agent session and approved by the candidate.",
    "## Summary",
    workJournalPlainText(content.summary),
    ...(content.outcome === undefined || content.outcome === "shipped"
      ? []
      : [
          "## Outcome",
          [
            bullet(outcomeLabels[content.outcome]),
            ...(content.verified_by === undefined
              ? []
              : [bullet(`Verified by: ${content.verified_by}`)]),
          ].join("\n"),
        ]),
    "## Technologies",
    content.technologies.map(bullet).join("\n"),
    "## Role",
    content.candidate_role.map((role) => bullet(roleLabels[role])).join("\n"),
    "## Period",
    workJournalPlainText(period),
    "## Metrics",
    content.metrics.length === 0
      ? "None recorded."
      : content.metrics.map(workJournalMetricBullet).join("\n"),
    "## Project and links",
    project.join("\n"),
  ];
  return `${sections.join("\n\n")}\n`;
}

export function renderWorkJournalSource(note: WorkJournalStoredNote): {
  readonly displayName: string;
  readonly bytes: Uint8Array;
} {
  return {
    displayName: `${note.project_card === undefined ? "work-journal" : "project"}-${note.id}.md`,
    bytes: new TextEncoder().encode(renderWorkJournalMarkdown(note)),
  };
}

export interface WorkJournalSourceRule extends SourceSensitivityRuleInput {
  readonly id: string;
}

/**
 * The note's sensitivity rules: the whole note at the confirmed tier when it is stricter than
 * `normal`, and for a private or unknown project the `Project and links` section `never-share`,
 * so a run can use the work while the repository's name never reaches a provider.
 */
export function workJournalSourceRules(
  note: WorkJournalStoredNote,
  tier: SourceSensitivityTier,
): WorkJournalSourceRule[] {
  const heading = workJournalSourceHeading(note);
  const rules: WorkJournalSourceRule[] = [];
  if (tier !== "normal") {
    rules.push({ id: `wj-${note.id}`, tier, match: { kind: "heading-path", path: [heading] } });
  }
  if (note.content.project.visibility !== "public" && tier !== "never-share") {
    rules.push({
      id: `wj-${note.id}-links`,
      tier: "never-share",
      match: { kind: "heading-path", path: [heading, "Project and links"] },
    });
  }
  return rules;
}

export interface WorkJournalPublisherOptions {
  readonly intake: Pick<HostedKnowledgeIntake, "addFileSource">;
  readonly rules: Pick<HostedSensitivityRules, "list" | "add">;
  /** Sets the source's evidence kind, which detection never picks for a note. */
  readonly setEvidenceKind: (
    knowledgeBaseId: string,
    sourceId: string,
    kind: "work-journal" | "project",
  ) => Promise<void>;
  /**
   * Screens the stored source like an upload; the route passes the request's screening. False
   * when the source is held back.
   */
  readonly screen?: (added: AddedHostedKnowledgeSource, bytes: Uint8Array) => Promise<boolean>;
  /** Adds the note's facts to the career profile; it never fails an approval. */
  readonly addToProfile?: (
    input: WorkJournalPublishInput,
    added: AddedHostedKnowledgeSource,
  ) => Promise<void>;
}

/** What approval calls: writes the rules first, so the source is never readable without them. */
export function createWorkJournalPublisher(
  options: WorkJournalPublisherOptions,
): WorkJournalPublish {
  return async (input) => {
    const { note, knowledgeBaseId, tier } = input;
    const existing = new Set(
      (await options.rules.list(knowledgeBaseId)).rules.map((rule) => rule.id),
    );
    for (const { id, ...rule } of workJournalSourceRules(note, tier)) {
      if (!existing.has(id)) await options.rules.add(knowledgeBaseId, rule, id);
    }
    const { displayName, bytes } = renderWorkJournalSource(note);
    const added = await options.intake.addFileSource({
      knowledgeBaseId,
      displayName,
      mediaType: workJournalSourceMediaType,
      bytes,
    });
    if (added.created) {
      await options.setEvidenceKind(
        knowledgeBaseId,
        added.source.id,
        note.project_card === undefined ? "work-journal" : "project",
      );
    }
    // A source that is already present answers with its stored result, so a retry heeds it too.
    const clear = (await options.screen?.(added, bytes)) ?? true;
    // A project card's counts belong to the repository's own reading, never to a note's facts.
    if (clear && note.project_card === undefined) await options.addToProfile?.(input, added);
    return { sourceId: added.source.id, status: added.created ? "created" : "already-present" };
  };
}
