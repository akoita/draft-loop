import { t } from "@lingui/core/macro";
/**
 * The explanation shared by Home and the two career pages: Career evidence is what the candidate
 * provides, the Career profile is the reviewed record built from it, and Applications reuse that
 * record. Wording lives here so the intros and the flow strip agree.
 */

export type CareerFlowStep = "evidence" | "profile" | "applications";

const flowSteps = (): readonly { readonly step: CareerFlowStep; readonly label: string }[] => [
  { step: "evidence", label: t`Career evidence` },
  { step: "profile", label: t`Career profile` },
  { step: "applications", label: t`Applications` },
];

export const careerEvidenceIntro = (): string =>
  t`Your career evidence is the documents you provide: CVs, career-fact files, exports and links. Redakloop searches them during reviews and builds your career profile from them.`;

export const careerProfileIntro = (): string =>
  t`Your career profile is the facts Redakloop extracts from your documents: roles, dates, achievements and skills, each with an exact quote. You review it once, and every application reuses the reviewed version.`;

/** Shown on the Career evidence page while a profile generation reads the evidence. */
export const careerEvidenceLockedDuringGeneration = (): string =>
  t`Your career profile is being generated from this evidence. You can look around; changes to your evidence are available again once it is generated.`;

/**
 * "Career evidence → Career profile → Applications", with the current step marked for assistive
 * technology. A step with a handler in `onOpen` is a button that opens its page directly; the
 * current step never is.
 */
export function CareerFlowStrip({
  current,
  onOpen = {},
}: {
  readonly current: CareerFlowStep;
  readonly onOpen?: Partial<Readonly<Record<CareerFlowStep, () => void>>>;
}) {
  return (
    <ol className="career-flow" aria-label={t`Career flow`}>
      {flowSteps().map(({ step, label }, index) => {
        const open = step === current ? undefined : onOpen[step];
        return (
          <li
            key={step}
            className="career-flow-step"
            {...(step === current ? { "aria-current": "step" as const } : {})}
          >
            {index === 0 ? null : (
              <span className="career-flow-arrow" aria-hidden="true">
                →
              </span>
            )}
            {open === undefined ? (
              label
            ) : (
              <button className="career-flow-link" type="button" onClick={open}>
                {label}
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
