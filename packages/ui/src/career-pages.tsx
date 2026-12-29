import { t } from "@lingui/core/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { type CareerFlowStep, careerEvidenceIntro, careerProfileIntro } from "./career-flow.js";
import { CareerPageTabs } from "./career-page-tabs.js";
import { EvidenceSignpost, ProfileSignpostArea } from "./career-signposts.js";
import { useShowEverything } from "./display-preference.js";
import { HostEvidenceAfter, HostEvidenceBefore } from "./host-panels.js";
import { PageSectionBar } from "./page-sections.js";
import { ScreenHint } from "./screen-hint.js";

interface CareerPageFrameProps {
  readonly page: Extract<CareerFlowStep, "evidence" | "profile">;
  readonly current: string;
  readonly intro: string;
  readonly errorMessage: string | null;
  /** The pages the switch beside the title opens. */
  readonly onOpenStep: Partial<Readonly<Record<CareerFlowStep, () => void>>>;
  /** Opens Home, where the Getting started list is. */
  readonly onOpenHome?: (() => void) | undefined;
  readonly children: ReactNode;
}

/** One career page: its name, one line on what it is for, the switch to the other, its content. */
function CareerPageFrame({
  page,
  current,
  intro,
  errorMessage,
  onOpenStep,
  onOpenHome,
  children,
}: CareerPageFrameProps) {
  // Opening the page moves focus to its name, so assistive technology says where the person is.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="app-frame">
      <main className="app-shell app-shell-single">
        <div className="main-column home-page career-page">
          <header className="career-page-head">
            <div className="career-page-title">
              <h1 ref={heading} tabIndex={-1}>
                {current}
              </h1>
              <p className="career-page-intro">{intro}</p>
            </div>
            <CareerPageTabs current={page} onOpen={onOpenStep} />
          </header>
          {errorMessage === null ? null : (
            <div className="error-banner" role="alert">
              <p>{errorMessage}</p>
            </div>
          )}
          <div className="home-profile-screen">
            <PageSectionBar />
            <ScreenHint screen={page} onOpenGuide={onOpenHome} />
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}

export interface CareerPageProps {
  readonly errorMessage: string | null;
  /**
   * The pages the tabs open: the Career profile tab is absent when
   * the host has no profile workflow.
   */
  readonly onOpenStep: Partial<Readonly<Record<CareerFlowStep, () => void>>>;
  /** Opens Home, where the Getting started list is. */
  readonly onOpenHome?: (() => void) | undefined;
}

export interface CareerEvidencePageProps extends CareerPageProps {
  /** Opens Settings, for a host panel that points to a setting. */
  readonly onOpenSettings?: (() => void) | undefined;
  /**
   * The Career evidence card: status, every way to add evidence, and the Knowledge base section
   * that chooses the base and the store.
   */
  readonly card?: ReactNode;
  /** A separate knowledge panel, for hosts that show one outside the card. */
  readonly knowledge?: ReactNode;
  /** Why changes to the evidence wait for now, such as a profile generation running. */
  readonly lockedReason?: string | null;
  /** Changes whenever the knowledge selection or its files change; the host's panels read again. */
  readonly revision?: number;
  /** Called when a host panel changed the knowledge selection or its files (#2733). */
  readonly onEvidenceChanged?: (() => void) | undefined;
}

/** The documents the candidate provides. Add or manage documents opens it. */
export function CareerEvidencePage({
  card = null,
  knowledge = null,
  lockedReason = null,
  revision = 0,
  onEvidenceChanged,
  onOpenSettings,
  ...frame
}: CareerEvidencePageProps) {
  const everything = useShowEverything();
  // A step the host still needs, such as the storage permission, leads the page. Once it is done
  // it moves below the documents, where it is only a reminder.
  const [hostStepDone, setHostStepDone] = useState(false);
  const hostStepArea = useRef<HTMLDivElement>(null);
  const wasDone = useRef(false);
  useEffect(() => {
    // Asked again, such as after a withdrawal at the foot of the page: go where it now is.
    if (wasDone.current && !hostStepDone) {
      hostStepArea.current?.scrollIntoView?.({ block: "center" });
      hostStepArea.current?.focus({ preventScroll: true });
    }
    wasDone.current = hostStepDone;
  }, [hostStepDone]);
  const hostStep = <HostEvidenceBefore onDone={setHostStepDone} />;
  return (
    <CareerPageFrame
      {...frame}
      page="evidence"
      current={t`Career evidence`}
      intro={careerEvidenceIntro()}
    >
      {lockedReason === null ? null : (
        <p className="career-page-locked" role="status">
          {lockedReason}
        </p>
      )}
      {!everything || frame.onOpenStep.profile === undefined ? null : (
        <EvidenceSignpost onOpenProfile={frame.onOpenStep.profile} />
      )}
      {hostStepDone ? null : (
        <div ref={hostStepArea} tabIndex={-1} className="career-host-step">
          {hostStep}
        </div>
      )}
      {card}
      {knowledge}
      <HostEvidenceAfter
        revision={revision}
        openSettings={onOpenSettings}
        openProfile={frame.onOpenStep.profile}
        onChanged={onEvidenceChanged}
      />
      {hostStepDone ? hostStep : null}
    </CareerPageFrame>
  );
}

export interface CareerProfilePageProps extends CareerPageProps {
  /** The canonical profile workflow: generate or update, review facts, saved profiles, history. */
  readonly workflow: ReactNode;
}

/** The reviewed facts built from the documents. The Career profile step on Home opens it. */
export function CareerProfilePage({ workflow, ...frame }: CareerProfilePageProps) {
  return (
    <CareerPageFrame
      {...frame}
      page="profile"
      current={t`Career profile`}
      intro={careerProfileIntro()}
    >
      <ProfileSignpostArea onOpenEvidence={frame.onOpenStep.evidence}>
        {workflow}
      </ProfileSignpostArea>
    </CareerPageFrame>
  );
}
