import { describe, expect, it } from "vitest";
import {
  lexicalQueryPhrases,
  lexicalTokens,
  phraseInstanceCount,
  rankLexicalChunks,
} from "./candidate-knowledge-lexical-ranking.js";

/**
 * The tokens and BM25 values below were recorded from SQLite FTS5 with its unicode61 tokenizer,
 * the ranking the relevance evaluations were tuned on.
 */
const texts = [
  "Built TypeScript services for the platform team",
  "Led platform operations and on-call for TypeScript services",
  "Designed Python automation; Python tooling for data_pipelines",
  "Café naïve résumé: front-end work in São Paulo",
  "Straße, İstanbul, ŒUVRE and the ﬁle ligature",
  "日本語テキスト and 中文 mixed with ASCII words",
  "C++ and C# engineer, 3.5 years, v2_beta release",
  "platform platform platform",
  "A short line",
];

const recordedTokens = [
  ["built", "typescript", "services", "for", "the", "platform", "team"],
  ["led", "platform", "operations", "and", "on", "call", "for", "typescript", "services"],
  ["designed", "python", "automation", "python", "tooling", "for", "data", "pipelines"],
  ["cafe", "naive", "resume", "front", "end", "work", "in", "sao", "paulo"],
  ["straße", "istanbul", "œuvre", "and", "the", "ﬁle", "ligature"],
  ["日本語テキスト", "and", "中文", "mixed", "with", "ascii", "words"],
  ["c", "and", "c", "engineer", "3", "5", "years", "v2", "beta", "release"],
  ["platform", "platform", "platform"],
  ["a", "short", "line"],
];

const recordedRankings: readonly (readonly [string, readonly (readonly [string, number])[]])[] = [
  [
    "platform",
    [
      ["chunk-7", -1.1085120708669585],
      ["chunk-0", -0.6190392084062235],
      ["chunk-1", -0.5542560354334792],
    ],
  ],
  [
    "TypeScript services",
    [
      ["chunk-0", -2.1972245773362196],
      ["chunk-1", -1.967282470405685],
    ],
  ],
  ["python automation", [["chunk-2", -3.9317745715827317]]],
  ["front-end", [["chunk-3", -1.5530730379637698]]],
  ["cafe resume", [["chunk-3", -3.1061460759275397]]],
  [
    "platform operations typescript",
    [
      ["chunk-1", -3.0909703086000917],
      ["chunk-0", -1.7176514970743333],
      ["chunk-7", -1.1085120708669585],
    ],
  ],
  ["data_pipelines", [["chunk-2", -1.6388255369924445]]],
];

describe("lexical ranking", () => {
  it("splits text into words without case, accents or punctuation", () => {
    expect(texts.map((text) => lexicalTokens(text))).toEqual(recordedTokens);
  });

  it.each(recordedRankings)(
    "ranks %s in the recorded order with its BM25 values",
    (query, expected) => {
      const documents = texts.map((text, index) => ({
        chunkId: `chunk-${index}`,
        tokens: lexicalTokens(text),
      }));
      const phrases = lexicalQueryPhrases(query.toLowerCase().split(" "));
      const statistics = {
        rowCount: documents.length,
        tokenCount: documents.reduce((total, document) => total + document.tokens.length, 0),
        phraseRowCounts: phrases.map(
          (phrase) =>
            documents.filter((document) => phraseInstanceCount(document.tokens, phrase) > 0).length,
        ),
      };

      const ranked = rankLexicalChunks(documents, phrases, statistics, 100);

      expect(ranked.map((chunk) => chunk.chunkId)).toEqual(expected.map(([chunkId]) => chunkId));
      for (const [index, chunk] of ranked.entries()) {
        expect(chunk.bm25Rank).toBeCloseTo(expected[index]?.[1] ?? Number.NaN, 12);
      }
    },
  );
});
