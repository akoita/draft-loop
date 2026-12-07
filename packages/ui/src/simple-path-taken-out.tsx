/**
 * The simple path's "Taken out" list (#3620): the claims Redakloop took out of the CV because no
 * document shows them. It reads the list once per run and round, when the run waits for approval
 * or is approved, and only on a host that offers it.
 */
import { plural, t } from "@lingui/core/macro";
import { useEffect, useState } from "react";
import type { TakenOutClaim, TakenOutResult } from "./taken-out-contract.js";

export type LoadTakenOut = (runId: string) => Promise<TakenOutResult>;

/** Loads the list for a settled run; an empty list while loading, on failure or elsewhere. */
export function useTakenOut(
  load: LoadTakenOut | undefined,
  runId: string,
  round: number,
  enabled: boolean,
): readonly TakenOutClaim[] {
  const [claims, setClaims] = useState<readonly TakenOutClaim[]>([]);
  // Read again each round: a revision may take out more.
  const moment = enabled && runId !== "pending" ? `${round}` : null;
  useEffect(() => {
    setClaims([]);
    if (load === undefined || moment === null) return;
    let current = true;
    load(runId)
      .then((result) => {
        if (current && result.runId === runId) setClaims(result.claims);
      })
      .catch(() => {
        // The list only explains the draft; a failed read leaves it out.
      });
    return () => {
      current = false;
    };
  }, [load, runId, moment]);
  return claims;
}

export function TakenOutList({ claims }: { readonly claims: readonly TakenOutClaim[] }) {
  if (claims.length === 0) return null;
  return (
    <section className="taken-out" aria-label={t`Taken out of your CV`}>
      <h3>
        {plural(claims.length, {
          one: "# claim taken out because no document shows it",
          other: "# claims taken out because no document shows them",
        })}
      </h3>
      <ul>
        {claims.map((claim) => (
          <li key={`${claim.round}:${claim.message}`}>{claim.message}</li>
        ))}
      </ul>
      <p className="taken-out-hint">
        {t`If one is true, add a document that shows it in Career evidence, then write the CV again.`}
      </p>
    </section>
  );
}
