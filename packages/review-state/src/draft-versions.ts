import type { RunSnapshot } from "@draft-loop/orchestrator";
import type { ReviewArtifact } from "@draft-loop/ui/model";

import { comparedVersion, reviewArtifact } from "./review-state.js";

const noDecisions = { decisions: {}, rationales: {}, edits: {}, history: [] };

/**
 * Every draft version a run's writer produced (#3426), oldest first, as the comparison reads
 * them: sections and their text, without claims or evidence excerpts. The person's edits are not
 * in them; those apply at approval.
 */
export function draftVersions(snapshot: Pick<RunSnapshot, "executionHistory">): ReviewArtifact[] {
  const byVersion = new Map<number, ReviewArtifact>();
  for (const execution of snapshot.executionHistory) {
    if (execution.step !== "author" && execution.step !== "revision") continue;
    const output = execution.output as RunSnapshot["artifact"] | undefined;
    if (typeof output !== "object" || output === null || !("version" in output)) continue;
    byVersion.set(output.version, comparedVersion(reviewArtifact(output, noDecisions)));
  }
  return [...byVersion.values()].sort((left, right) => left.version - right.version);
}

/** One version as Markdown, stamped as a draft that is not approved. */
export function draftVersionMarkdown(artifact: ReviewArtifact, runId: string): string {
  const lines = [`> Draft v${artifact.version} of run ${runId}, not approved.`, ""];
  for (const section of artifact.sections) {
    lines.push(`## ${section.title}`, "");
    for (const block of section.blocks) {
      const text = block.text.replace(/\r?\n/gu, " ");
      lines.push(block.type === "bullet" ? `- ${text}` : text);
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

/**
 * What changed from one version to the next, block by block, in a diff-like text: `-` for a
 * block that left or changed, `+` for one that arrived or changed. Blocks match by id, as the
 * review's change marks do.
 */
export function draftVersionChanges(before: ReviewArtifact, after: ReviewArtifact): string {
  const lines = [`--- v${before.version}`, `+++ v${after.version}`];
  const titles = new Map<string, string>();
  const old = new Map<string, { readonly section: string; readonly text: string }>();
  for (const section of before.sections) {
    titles.set(section.id, section.title);
    for (const block of section.blocks)
      old.set(block.id, { section: section.id, text: block.text });
  }
  const seen = new Set<string>();
  for (const section of after.sections) {
    const own: string[] = [];
    for (const block of section.blocks) {
      seen.add(block.id);
      const previous = old.get(block.id);
      if (previous === undefined) own.push(`+ ${block.text}`);
      else if (previous.text !== block.text) own.push(`- ${previous.text}`, `+ ${block.text}`);
    }
    if (own.length > 0) lines.push(`@@ ${section.title}`, ...own);
  }
  const gone = [...old.entries()].filter(([id]) => !seen.has(id));
  for (const sectionId of new Set(gone.map(([, entry]) => entry.section))) {
    lines.push(
      `@@ ${titles.get(sectionId) ?? sectionId}`,
      ...gone
        .filter(([, entry]) => entry.section === sectionId)
        .map(([, entry]) => `- ${entry.text}`),
    );
  }
  if (lines.length === 2) lines.push("(no change)");
  return `${lines.join("\n")}\n`;
}
