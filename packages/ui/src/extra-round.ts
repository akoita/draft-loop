import { plural } from "@lingui/core/macro";

import type { ExtraRoundOfferView } from "./model.js";

/** Whether a host's `extraRound` is absent, null, or a whole price of at least one credit. */
export function isExtraRoundOffer(value: unknown): value is ExtraRoundOfferView | null | undefined {
  if (value === undefined || value === null) return true;
  if (typeof value !== "object") return false;
  const { credits, ...rest } = value as { credits?: unknown };
  return Object.keys(rest).length === 0 && Number.isSafeInteger(credits) && Number(credits) > 0;
}

/** The button that buys the round, with its price. */
export const extraRoundLabel = ({ credits }: ExtraRoundOfferView): string =>
  plural(credits, {
    one: "Request one more round (# credit)",
    other: "Request one more round (# credits)",
  });

/** What the price covers, beside the button. */
export const extraRoundNote = ({ credits }: ExtraRoundOfferView): string =>
  plural(credits, {
    one: "This review used what it paid for. One more round costs # credit: the author revises your CV and the critic checks it again. If that check never happens, you get the credit back.",
    other:
      "This review used what it paid for. One more round costs # credits: the author revises your CV and the critic checks it again. If that check never happens, you get the credits back.",
  });
