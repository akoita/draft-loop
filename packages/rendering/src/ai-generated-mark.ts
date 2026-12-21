/**
 * The machine-readable mark every exported document carries to say it was
 * generated with AI (EU AI Act, Article 50(2)). One wording for every format,
 * written into standard document metadata so ordinary tools can read it.
 */

/** A short, stable token that tools can match on. */
export const aiGeneratedKeyword = "AI-generated";

/** The sentence written into each format's description or subject field. */
export const aiGeneratedStatement =
  "Generated with AI by Redakloop from the candidate's own material.";

/** DOCX core-properties elements that carry the mark. */
export function docxAiGeneratedCoreProperties(escapeXml: (value: string) => string): string {
  return `<cp:keywords>${escapeXml(aiGeneratedKeyword)}</cp:keywords><dc:description>${escapeXml(aiGeneratedStatement)}</dc:description>`;
}

/** PDF information-dictionary entries that carry the mark (ASCII only). */
export function pdfAiGeneratedInfoEntries(): string {
  return `/Keywords (${aiGeneratedKeyword}) /Subject (${aiGeneratedStatement.replace(/[\\()]/gu, "\\$&")})`;
}
