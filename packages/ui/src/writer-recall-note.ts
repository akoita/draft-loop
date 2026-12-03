import { plural, t } from "@lingui/core/macro";
import { formatDate } from "./locale-format.js";
import { modelDisplayName } from "./model-profile-presentation.js";

/**
 * The recorded evaluation of a writer below the recall bar, as the run estimate carries it and as
 * run details read it from the same records (#3388).
 */
export interface WriterRecallView {
  readonly authorModelId: string;
  readonly criticModelId: string;
  readonly rounds: number;
  readonly date: string;
  readonly recalled: number;
  readonly total: number;
  readonly recallPercent: number;
  readonly barPercent: number;
  readonly differs: readonly ("critic" | "rounds")[];
  readonly alternativeAuthorModelIds: readonly string[];
}

function differenceSentence(differs: WriterRecallView["differs"]): string | undefined {
  const critic = differs.includes("critic");
  const rounds = differs.includes("rounds");
  if (critic && rounds) {
    return t`This run uses a different critic and number of rounds, so its result may differ.`;
  }
  if (critic) return t`This run uses a different critic, so its result may differ.`;
  if (rounds) return t`This run uses a different number of rounds, so its result may differ.`;
  return undefined;
}

/**
 * The note in plain words: what was evaluated, when and the result, then how this run differs.
 * Another writer is named only when the records hold one that met the bar.
 */
export function writerRecallSentence(view: WriterRecallView): string {
  const date = formatDate(view.date, { timeZone: "UTC" }) ?? view.date;
  const author = modelDisplayName(view.authorModelId);
  const critic = modelDisplayName(view.criticModelId);
  const rounds = plural(view.rounds, { one: "# round", other: "# rounds" });
  const { recalled, total, recallPercent, barPercent } = view;
  const sentences = [
    t`In a recorded evaluation on ${date}, a CV written by ${author} (critic ${critic}, ${rounds}) stated ${recalled} of ${total} reference accomplishments (${recallPercent}%). The bar is ${barPercent}%.`,
  ];
  const difference = differenceSentence(view.differs);
  if (difference !== undefined) sentences.push(difference);
  if (view.alternativeAuthorModelIds.length > 0) {
    const names = view.alternativeAuthorModelIds.map(modelDisplayName).join(", ");
    sentences.push(t`A recorded evaluation met the bar with this writer: ${names}.`);
  }
  return sentences.join(" ");
}
