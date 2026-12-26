/**
 * The text with French-style numbers written the way the metric check reads them: "1 250 000"
 * becomes "1250000" and "2,5" becomes "2.5". Without this a French line that states the figure of
 * its English source was reported as an unsupported figure (#4187). A comma before three digits
 * stays, because "2,500" is an English thousand.
 */
export function withPlainNumbers(text: string): string {
  return text
    .replace(/(?<![\p{L}\p{N}.,])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?![\p{L}\p{N}])/gu, (number) =>
      number.replace(/\D/gu, ""),
    )
    .replace(/(?<![\p{L}\p{N}.,])(\d+),(\d{1,2})(?![\p{L}\p{N},])/gu, "$1.$2");
}
