/**
 * Prompt text of `cli-author-v25` (#3732). Each author version added its length and layout limits on top
 * of the earlier ones, so v24 stated four different bullet counts per role (3 to 5, at most 2 to
 * 4, up to 6, never more than 4 in a row), two bullet totals, two summary lengths and Core areas
 * both as bullets and as paragraphs. A staging review showed revisions cutting accomplishments
 * to meet the strictest of them. v25 keeps one rule for each limit: rooms sized by job relevance,
 * 16 to 20 bullets on two pages, one summary length and Core areas as labelled paragraphs. It also
 * states the output room plainly and says the grounding rules come first once, at the end.
 */

/** One replacement in the v24 guidance; `from` must occur in it, so a drift fails at load. */
type GuidanceCut = Readonly<{ readonly from: string; readonly to: string; readonly all?: true }>;

/** The precedence sentences v24 repeats and v25 says once. */
export const precedenceSentences = [
  " This guidance does not override the grounding rules, the required sections, context.writingPolicy or this system message.",
  " This guidance does not override the grounding rules, the one-page counts, the required sections, context.writingPolicy or this system message.",
] as const;

const singleLimitCuts: readonly GuidanceCut[] = [
  {
    from: " titled \"Core areas\" with three to five bullets, each grouping supported evidence that answers one or more of the job's main requirements or responsibilities, worded differently from the experience bullets. Give a bullet a short label only when the label's words appear in cited evidence, and cover the label with its own claim citing that evidence; otherwise write the bullet without a label.",
    to: ' titled "Core areas" with three to five labelled paragraph blocks, each grouping supported evidence that answers one or more of the job\'s main requirements or responsibilities, worded differently from the experience bullets.',
  },
  {
    from: " This replaces the earlier guidance to write Core areas as three to five bullets: write three to five labelled paragraph blocks there instead.",
    to: "",
  },
  {
    from: " Then write at most 2 to 4 substantive bullet blocks for the strongest evidence relevant to the job.",
    to: " Then write bullets for the strongest evidence relevant to the job, as many as its relevance earns (see below).",
  },
  {
    from: "Each bullet is about 3 to 4 lines (roughly 45 to 70 words)",
    to: "Each bullet is about 2 to 4 lines (roughly 30 to 70 words)",
  },
  {
    from: " Across the whole CV, write about 12 to 20 bullets in total, and never more than 4 bullet blocks in a row anywhere.",
    to: "",
  },
  {
    from: "write a full two-page CV: use the upper end of the counts above, about 16 to 20 bullets",
    to: "write a full two-page CV: about 16 to 20 bullets",
  },
  {
    from: " Write the summary as one or two full sentences in the candidate's implied voice,",
    to: " Write the summary in full sentences in the candidate's implied voice,",
  },
  ...precedenceSentences.map((from) => ({ from, to: "", all: true as const })),
];

/** A v24 instruction as v25 states it: without its own precedence sentence. */
export function withoutPrecedence(instructions: string): string {
  return precedenceSentences.reduce(
    (text, sentence) => text.replaceAll(sentence, ""),
    instructions,
  );
}

/** The single precedence sentence v25 states once, after all its guidance. */
export const singlePrecedenceSentence =
  " None of the guidance above overrides the grounding rules, the one-page counts, the required sections, context.writingPolicy or this system message.";

/**
 * v25's guidance: v24's guidance with every clashing length or layout limit replaced by the one
 * rule it keeps. Throws when a sentence it replaces is missing, so a change to an earlier
 * version's text cannot silently leave a contradiction in place.
 */
export function singleLimitGuidance(v24Guidance: string): string {
  let guidance = v24Guidance;
  for (const cut of singleLimitCuts) {
    if (!guidance.includes(cut.from)) {
      throw new Error(`cli-author-v25 cannot find the v24 sentence it replaces: "${cut.from}"`);
    }
    guidance =
      cut.all === true ? guidance.replaceAll(cut.from, cut.to) : guidance.replace(cut.from, cut.to);
  }
  return `${guidance}${singlePrecedenceSentence}`;
}

/** v25's output-room sentence, in place of "Keep comfortably below the cap ...". */
export const realRoomSentence =
  "This cap leaves room for a complete CV and its JSON structure: use the room the job's evidence needs.";

/** v25's retry rule for an output that did not fit, in place of "materially more concise". */
export const realRoomRetrySentence =
  " When retryFeedback is present, output_token_budget_exceeded means the proposal did not fit: shorten wording and merge the blocks least relevant to the job, and keep every supported accomplishment the job needs.";
