import type { RunSnapshot } from "@draft-loop/orchestrator";
import type { ReviewScreenState } from "@draft-loop/ui/model";

import type { OfferedExtraRound } from "./extra-rounds.js";

/**
 * The review state with the rounds a run was given past its workspace's limit (#3649), so no
 * screen reads its extra round as one too many. A round on offer counts too: the person can still
 * ask for a change, at the price shown.
 */
export function withExtraRounds<State extends ReviewScreenState>(
  state: State,
  run: Pick<RunSnapshot, "extraRounds">,
  offer: OfferedExtraRound | null,
): State {
  const preflight = state.providerTransmissionPreflight;
  const bought = preflight.budget.maxRounds + (run.extraRounds?.length ?? 0);
  // The offer may come from the cost or time limit, with rounds still left.
  const maxRounds = offer === null ? bought : Math.max(bought, state.round + 1);
  if (maxRounds === preflight.budget.maxRounds && offer === null) return state;
  return {
    ...state,
    ...(offer === null ? {} : { revisionBlocked: null, extraRound: offer }),
    providerTransmissionPreflight: {
      ...preflight,
      budget: { ...preflight.budget, maxRounds },
    },
  };
}
