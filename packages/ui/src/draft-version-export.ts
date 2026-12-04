import { t } from "@lingui/core/macro";

import type { ReviewArtifact } from "./model.js";

/**
 * One draft version as a file the person copies or saves for investigation (#3425), before the
 * export step. The text is stamped "not approved" with the run and the moment, so a copy is never
 * mistaken for the final CV. No template is applied: rendering stays the Export step's.
 */

export type DraftVersionFormat = "markdown" | "text";

export interface DraftVersionExportInput {
  readonly artifact: ReviewArtifact;
  readonly runId: string;
  readonly format: DraftVersionFormat;
  readonly madeAt: string;
  /** The text to use for a block instead of the saved one, for the person's unsaved edits. */
  readonly blockText?: (blockId: string, saved: string) => string;
}

export function draftVersionExport(input: DraftVersionExportInput): string {
  const { artifact, runId, format, madeAt } = input;
  const markdown = format === "markdown";
  const lines: string[] = [
    markdown
      ? `> ${t`Draft v${artifact.version}, not approved. Run ${runId}, copied at ${madeAt}.`}`
      : t`Draft v${artifact.version}, not approved. Run ${runId}, copied at ${madeAt}.`,
    "",
  ];
  for (const section of artifact.sections) {
    lines.push(markdown ? `## ${section.title}` : section.title.toUpperCase(), "");
    for (const block of section.blocks) {
      const text = (input.blockText?.(block.id, block.text) ?? block.text).replace(/\r?\n/gu, " ");
      const edited = block.edited === true ? ` ${t`(edited)`}` : "";
      lines.push(block.type === "bullet" ? `- ${text}${edited}` : `${text}${edited}`);
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export function draftVersionFileName(runId: string, version: number, format: DraftVersionFormat) {
  return `draft-${runId}-v${version}.${format === "markdown" ? "md" : "txt"}`;
}
