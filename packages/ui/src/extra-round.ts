import { plural } from "@lingui/core/macro";

import type { ExtraRoundOfferView } from "./model.js";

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
