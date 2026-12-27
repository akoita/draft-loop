const maximumEvidenceQueryTerms = 48;
const evidenceQueryStopWords = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "our",
  "that",
  "the",
  "their",
  "this",
  "to",
  "we",
  "will",
  "with",
  "you",
  "your",
]);

function normalizedTokens(value: string): readonly string[] {
  return (
    value
      .normalize("NFKC")
      .toLocaleLowerCase("en-US")
      .match(/[\p{L}\p{N}_-]+/gu) ?? []
  );
}

export function evidenceQueryTerms(query: string): readonly string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const token of normalizedTokens(query.trim())) {
    if (token.length < 2 || evidenceQueryStopWords.has(token) || seen.has(token)) continue;
    seen.add(token);
    terms.push(token);
    if (terms.length === maximumEvidenceQueryTerms) break;
  }
  return terms;
}
