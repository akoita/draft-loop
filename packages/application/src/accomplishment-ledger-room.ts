/**
 * Which proposed accomplishments a full ledger keeps (#3720).
 *
 * A ledger holds a bounded number of entries. When the proposals outnumber the room left, taking
 * them in subject order would give the whole room to the first subjects and nothing to the rest,
 * so the room is shared instead: one entry per subject in turn, each subject's own order kept.
 */
export function proposalPositionsWithinRoom(
  subjectNumbers: readonly number[],
  room: number,
): ReadonlySet<number> {
  if (subjectNumbers.length <= room) return new Set(subjectNumbers.map((_, position) => position));
  const waiting = new Map<number, number[]>();
  subjectNumbers.forEach((subject, position) => {
    waiting.set(subject, [...(waiting.get(subject) ?? []), position]);
  });
  const chosen = new Set<number>();
  while (chosen.size < room) {
    let took = false;
    for (const positions of waiting.values()) {
      const next = positions.shift();
      if (next === undefined) continue;
      chosen.add(next);
      took = true;
      if (chosen.size >= room) break;
    }
    if (!took) break;
  }
  return chosen;
}

/** Whether a ledger can take one more entry; a full one is never asked to grow (#3724). */
export function ledgerHasRoom(entries: number, maximum: number): boolean {
  return entries < maximum;
}
