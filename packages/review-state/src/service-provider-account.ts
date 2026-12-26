import type { RunSnapshot } from "@draft-loop/orchestrator";
import type { ProviderFailureView, ServiceCreditOutcome } from "@draft-loop/ui/model";

/**
 * What happens to the member's credits when the service's own provider account ran out, as the
 * worker settles them: a run without a draft gives its credits back, a run with one keeps them
 * spent, and a bought extra round whose version was never checked gives that round's credits back.
 */
export function serviceCreditOutcome(snapshot: RunSnapshot): ServiceCreditOutcome {
  if (snapshot.artifact === null) return "returned";
  const extra = snapshot.extraRounds?.at(-1);
  if (extra === undefined) return "used";
  const checked = snapshot.executionHistory.some(
    ({ step, status, round }) =>
      step === "critic" && status === "completed" && round >= extra.round,
  );
  return checked ? "used" : "extra-round-returned";
}

const creditSentences: Readonly<Record<ServiceCreditOutcome, string>> = {
  returned: "No draft was written, so the credits for this review are returned.",
  used: "A draft was already written, so the credits for this review stay used.",
  "extra-round-returned":
    "The credits for the extra round are returned. The first draft was written, so the review's own credits stay used.",
};

/**
 * The part of a failure that changes when the service, not the person, owns the provider account
 * (#4204): nobody can add credit to an account they do not have. Empty for every other failure.
 */
export function serviceAccountFailure(
  code: ProviderFailureView["code"],
  snapshot: RunSnapshot,
): Pick<ProviderFailureView, "explanation" | "serviceCredit"> | Record<never, never> {
  if (code !== "quota-exhausted") return {};
  const serviceCredit = serviceCreditOutcome(snapshot);
  return {
    serviceCredit,
    explanation: `This is a problem on Redakloop's side, and there is nothing for you to fix. ${creditSentences[serviceCredit]}`,
  };
}
