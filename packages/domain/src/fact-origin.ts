/**
 * What added a profile fact by itself: a reading of one of the person's code repositories, or a
 * work journal note they approved. The fact's id carries it, so the profile page can say it
 * without reading the source. A fact built from documents, or typed, has no origin.
 */
export const factOrigins = ["repository", "note"] as const;
export type FactOrigin = (typeof factOrigins)[number];

const prefix = (origin: FactOrigin) => `fact-${origin}-`;

export const factIdFrom = (origin: FactOrigin, hash: string) => `${prefix(origin)}${hash}`;

export const factOrigin = (id: string): FactOrigin | undefined =>
  factOrigins.find((origin) => id.startsWith(prefix(origin)));
