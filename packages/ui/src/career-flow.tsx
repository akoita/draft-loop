import { t } from "@lingui/core/macro";
/**
 * The explanation shared by Home and the two career pages: Career evidence is what the candidate
 * provides, the Career profile is the reviewed record built from it, and Applications reuse that
 * record. Wording lives here so the intros and the flow strip agree.
 */

export type CareerFlowStep = "evidence" | "profile" | "applications";

export const careerEvidenceIntro = (): string =>
  t`Your CVs and other documents. Redakloop builds your profile from them and quotes them in every CV.`;

export const careerProfileIntro = (): string =>
  t`The facts Redakloop found in your career evidence. Correct the wrong ones, and every application reuses the rest.`;

/** Shown on the Career evidence page while a profile generation reads the evidence. */
export const careerEvidenceLockedDuringGeneration = (): string =>
  t`Your career profile is being generated from this evidence. You can look around; changes to your evidence are available again once it is generated.`;
