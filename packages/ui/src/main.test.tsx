import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  candidateProfileStartBlockerMessage,
  candidateProfileStartDisabledReason,
  dispatchFindingDecisions,
  filterModelOptions,
  type IndependencePreviewState,
  independencePreviewSummary,
  initialWorkspaceSetupDraft,
  type ModelDiscoveryState,
  type ModelFilterState,
  type ModelSide,
  modelDiscoveryNote,
  modelFilterText,
  modelInputMode,
  otherModelOptionValue,
  requiresLocalEndpoint,
  reviewActionWithCandidateProfile,
  sharedLineageBlocksCreation,
  type WorkspaceSetupDraft,
  WorkspaceSetupForm,
  workspaceModelSelection,
  workspaceSetupBlocker,
  workspaceSetupFailureMessage,
} from "./app.js";
import type { ModelCompany } from "./bridge.js";
import { DisplayPreferenceProvider } from "./display-preference.js";
import {
  createFixtureReviewState,
  type IndependentReviewView,
  type ReviewAction,
  type ReviewScreenState,
  reduceReviewState,
  reviewFindingSummary,
  roundLimitRecoveryRequired,
  unresolvedBlockingFindings,
} from "./model.js";
import { HostBridgeError } from "./native.js";
import {
  bulkFindingDecisionTargets,
  canExportReview,
  filterFindingQueue,
  findingQueueCounts,
  initialFindingQueueState,
  isOverrideEditorVisible,
  ReviewWorkspace,
} from "./review.js";
import { createReviewActionDispatcher } from "./review-dispatch.js";

const collectingState = () => ({
  ...createFixtureReviewState(),
  state: "collecting" as const,
  runId: "pending",
  setup: {
    ...createFixtureReviewState().setup,
    ready: true,
    nextSteps: [],
  },
});

describe("desktop trust-centered review", () => {
  it("shows live execution details and a stop control", () => {
    const state = {
      ...createFixtureReviewState(),
      state: "reviewing" as const,
      execution: {
        status: "running" as const,
        step: "critic" as const,
        provider: "openai",
        model: "gpt-5",
        attempt: 1,
        elapsedMs: 4_200,
        timeoutRemainingMs: 55_000,
      },
    };
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);

    expect(html).toContain("Stop review");
    expect(html).toContain("critic · openai/gpt-5 · attempt 1 · elapsed 4 s · run limit in 55s");
  });

  it("explains and offers recovery for an interrupted durable run", () => {
    const state = {
      ...createFixtureReviewState(),
      state: "revising" as const,
      execution: {
        status: "interrupted" as const,
        step: "revision" as const,
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        attempt: 1,
        elapsedMs: 0,
        timeoutRemainingMs: null,
      },
    };
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);

    expect(html).toContain("Resume interrupted review");
    expect(html).toContain("previous app session ended");
  });

  it("says why an interrupted run could not continue instead of blaming the last session", () => {
    const state = {
      ...createFixtureReviewState(),
      state: "drafting" as const,
      execution: {
        status: "interrupted" as const,
        step: "author" as const,
        provider: "mistral",
        model: "mistral-5-flash",
        attempt: 1,
        elapsedMs: 0,
        timeoutRemainingMs: null,
        failure: "The candidate knowledge selection changed.",
      },
    };
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);

    expect(html).toContain("Resume interrupted review");
    expect(html).toContain(
      "The review could not continue: The candidate knowledge selection changed.",
    );
    expect(html).not.toContain("previous app session ended");
  });

  it("acknowledges a pending review start without claiming step progress", () => {
    const html = renderToStaticMarkup(
      <ReviewWorkspace
        state={collectingState()}
        onAction={() => undefined}
        pendingReviewAction={{ action: "start", elapsedSeconds: 4 }}
      />,
    );

    expect(html).toContain('disabled=""');
    expect(html).toContain("Starting review…");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Elapsed 4 s.");
    expect(html).toContain("Keep this window open");
    expect(html).not.toContain("author step");
    expect(html).not.toContain("critic step");
  });

  it("clears the pending projection after deferred success", async () => {
    let resolveOperation!: () => void;
    const operation = new Promise<void>((resolve) => {
      resolveOperation = resolve;
    });
    const projections: Array<{ action: "start"; elapsedSeconds: number } | null> = [];
    const dispatcher = createReviewActionDispatcher(
      (pending) => projections.push(pending as { action: "start"; elapsedSeconds: number } | null),
      () => 1_000,
    );

    expect(dispatcher.dispatch({ type: "start" }, () => operation)).toBe(true);
    expect(projections.at(-1)).toEqual({ action: "start", elapsedSeconds: 0 });
    resolveOperation();
    await operation;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(projections.at(-1)).toBeNull();
  });

  it("clears the pending projection after deferred failure", async () => {
    let rejectOperation!: (reason: unknown) => void;
    const operation = new Promise<void>((_, reject) => {
      rejectOperation = reject;
    });
    const projections: unknown[] = [];
    const dispatcher = createReviewActionDispatcher((pending) => projections.push(pending));

    expect(dispatcher.dispatch({ type: "start" }, () => operation)).toBe(true);
    rejectOperation(new Error("provider failure"));
    await operation.catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(projections.at(-1)).toBeNull();
  });

  it("suppresses duplicate review actions while the first is in flight", async () => {
    let resolveOperation!: () => void;
    const operation = new Promise<void>((resolve) => {
      resolveOperation = resolve;
    });
    const dispatcher = createReviewActionDispatcher(() => undefined);
    let calls = 0;
    const run = () => {
      calls += 1;
      return operation;
    };

    expect(dispatcher.dispatch({ type: "start" }, run)).toBe(true);
    expect(dispatcher.dispatch({ type: "start" }, run)).toBe(false);
    await Promise.resolve();
    expect(calls).toBe(1);
    resolveOperation();
    await operation;
  });

  it("shows honest onboarding for a real workspace without inputs", () => {
    const state = {
      ...createFixtureReviewState(),
      state: "collecting" as const,
      runId: "pending",
      setup: {
        fixtureMode: false,
        jobDescriptionReady: false,
        evidenceSourceCount: 0,
        writingPolicyStatus: "none" as const,
        writingPolicy: null,
        retrievalStatus: "not-indexed" as const,
        indexedEvidenceChunkCount: 0,
        selectedEvidenceChunkCount: 0,
        selectedEvidenceSourceCount: 0,
        requiredSections: ["Summary", "Experience"],
        ready: false,
        nextSteps: ["Add a target job description.", "Add at least one candidate evidence source."],
      },
      providerTransmissionPreflight: {
        ...createFixtureReviewState().providerTransmissionPreflight,
        required: true,
        acknowledged: false,
        acknowledgedAt: null,
        fingerprint: "a".repeat(64),
        author: {
          company: "anthropic",
          model: "claude-sonnet-4-5",
          endpoint: "https://api.anthropic.com/v1/messages",
        },
        critic: {
          company: "openai",
          model: "gpt-5",
          endpoint: "https://api.openai.com/v1/responses",
        },
      },
    };
    const html = renderToStaticMarkup(
      <ReviewWorkspace
        state={state}
        onAction={() => undefined}
        onSelectFiles={() => undefined}
        onAddUrl={() => undefined}
      />,
    );

    expect(html).toContain("Bring your career evidence into the loop");
    expect(html).toContain("Add job description");
    expect(html).toContain("Review and fetch job URL");
    expect(html).toContain("Writing policy");
    expect(html).toContain("Choose policy file");
    expect(html).toContain("kept separate from career evidence");
    // The disabled button names the first unmet condition; the checklist under it says the rest.
    expect(html).toContain("Start review · add the job description first");
    expect(html).toContain('aria-describedby="start-checklist"');
    expect(html).toContain(
      'title="Can&#x27;t start yet: Add a target job description. Acknowledge provider transmission above. Add at least one candidate evidence source."',
    );
    expect(html).toContain("Before you can start");
    expect(html).toContain(
      '<span class="start-check-label">Add at least one candidate evidence source.</span>',
    );
    expect(html).toContain(
      '<span class="start-check-detail">Acknowledge provider transmission above.</span>',
    );
    expect(html).toContain("Acknowledgement required");
    expect(html).toContain("selected candidate-source excerpts");
    expect(html).toContain("complete candidate corpus");
    expect(html).toContain("https://api.anthropic.com/v1/messages");
    expect(html).toContain("Acknowledge provider transmission");
    expect(html.match(/disabled=""/gu)?.length).toBeGreaterThanOrEqual(2);
  });

  it("separates opportunity policy overrides and enables them only for a reviewed brief", () => {
    const base = createFixtureReviewState();
    const render = (reviewedOpportunity: { briefId: string; version: number } | null) =>
      renderToStaticMarkup(
        <ReviewWorkspace
          state={{
            ...base,
            state: "collecting",
            runId: "pending",
            setup: { ...base.setup, reviewedOpportunity },
          }}
          onAction={() => undefined}
          onSelectFiles={() => undefined}
        />,
      );
    const withoutReview = render(null);
    const withReview = render({ briefId: "brief-1", version: 2 });
    expect(withoutReview).toContain("Import opportunity override");
    expect(withoutReview).toContain(
      "Importing an opportunity override does not change the global policy.",
    );
    expect(withoutReview).toMatch(
      /<button class="button button-outline" type="button" disabled="" title="Review an opportunity before importing an override\."[^>]*>Import opportunity override/s,
    );
    expect(withReview).toContain(
      'title="Import a policy version for this reviewed opportunity without changing the global policy."',
    );
    expect(withReview).toContain("Import opportunity override");
  });

  it("keeps the retrieval fallback wording on the run, not on a setup card", () => {
    const base = collectingState();
    const collectingHtml = renderToStaticMarkup(
      <ReviewWorkspace
        state={{
          ...base,
          setup: {
            ...base.setup,
            retrievalStatus: "not-indexed",
            indexedEvidenceChunkCount: 0,
            selectedEvidenceChunkCount: 0,
            selectedEvidenceSourceCount: 0,
          },
        }}
        onAction={() => undefined}
      />,
    );
    const activeFallbackHtml = renderToStaticMarkup(
      <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
        <ReviewWorkspace
          state={{
            ...createFixtureReviewState(),
            setup: {
              ...createFixtureReviewState().setup,
              retrievalStatus: "fallback",
              indexedEvidenceChunkCount: 3,
              selectedEvidenceChunkCount: 2,
              selectedEvidenceSourceCount: 1,
            },
          }}
          onAction={() => undefined}
        />
      </DisplayPreferenceProvider>,
    );

    expect(collectingHtml).not.toContain("Evidence will be indexed when the review starts");
    expect(activeFallbackHtml).toContain(
      "No lexical match; using 2 bounded fallback excerpts from career evidence",
    );
  });

  it("keeps workspace-level setup off the application screen", () => {
    const base = collectingState();
    const html = renderToStaticMarkup(
      <ReviewWorkspace
        state={{
          ...base,
          setup: { ...base.setup, fixtureMode: false },
          providerTransmissionPreflight: { ...base.providerTransmissionPreflight, required: true },
        }}
        onAction={() => undefined}
        onOpenHome={() => undefined}
      />,
    );

    // Application-level setup stays: the target job and the writing policy.
    expect(html).toContain("Target job description");
    expect(html).toContain("Writing policy");
    // Workspace-level setup moved to Home: no provider card, no Career evidence card, no key editor.
    expect(html).not.toContain("Manage provider authentication");
    expect(html).not.toContain("Provider API key");
    expect(html).not.toContain("API key (");
    expect(html).not.toContain("<strong>Your documents</strong>");
    expect(html).not.toContain("<strong>Provider authentication</strong>");
    expect(html).not.toContain('title="Provider authentication"');
    // The way to it is stated beside Start, and navigates Home.
    expect(html).toContain("Sign-in is under Settings");
    expect(html).toContain("Open provider sign-in");
  });

  it("does not offer a Home button when the host has no Home", () => {
    const base = collectingState();
    const html = renderToStaticMarkup(
      <ReviewWorkspace
        state={{
          ...base,
          setup: { ...base.setup, fixtureMode: false },
          providerTransmissionPreflight: { ...base.providerTransmissionPreflight, required: true },
        }}
        onAction={() => undefined}
      />,
    );
    expect(html).toContain("Sign-in is under Settings");
    expect(html).not.toContain("Open provider sign-in");
  });

  it("makes paused progress, provider exposure, and unresolved findings visible", () => {
    const state = createFixtureReviewState();
    const html = renderToStaticMarkup(
      <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
        <ReviewWorkspace state={state} onAction={() => undefined} />
      </DisplayPreferenceProvider>,
    );

    expect(html).toContain("paused");
    expect(html).toContain("Local only");
    expect(html).toContain("not-allowed");
    expect(state.providerTransmissionPreflight.dataClass).toBe("synthetic-demo-material");
    expect(html).not.toContain("critic-only");
    const disputed = {
      ...state,
      findings: state.findings.map((finding) => ({
        ...finding,
        agreement: "user-disputed" as const,
      })),
    };
    expect(
      renderToStaticMarkup(<ReviewWorkspace state={disputed} onAction={() => undefined} />),
    ).toContain("You disputed this finding");
    expect(html).toContain("Resolve or override 1 blocking finding before approval.");
    expect(html).toContain('disabled=""');
    // Export waits in one line until the draft is approved.
    expect(html).toContain('<p class="export-later"><strong>Export locally</strong>');
    expect(html).not.toContain("Export as Markdown");
    expect(html).toContain("source linked");
    expect(html).toContain("not linked to candidate materials");
    expect(html).not.toContain(">verified<");
    expect(html).not.toContain(">unverified<");
  });

  it("shows persisted rubric readiness blockers and keeps approval disabled after accepted warnings", () => {
    const fixture = createFixtureReviewState();
    const state: ReviewScreenState = {
      ...fixture,
      state: "awaiting-approval",
      findings: fixture.findings
        .filter((finding) => finding.severity === "warning")
        .map((finding) => ({ ...finding, decision: "accepted" as const })),
      approvalReadiness: {
        artifactId: fixture.artifact.id,
        artifactVersion: fixture.artifact.version,
        applicationReady: false,
        blockers: [
          {
            code: "unmet-rubric-threshold",
            dimension: "relevance",
            score: 0,
            threshold: 0.8,
          },
        ],
      },
    };
    const html = renderToStaticMarkup(
      <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
        <ReviewWorkspace state={state} onAction={() => undefined} />
      </DisplayPreferenceProvider>,
    );

    expect(html).toContain("Final CV checks block approval");
    expect(html).toContain("Relevance score 0%; 80% required");
    expect(html).toContain(
      "Accepting or rejecting a finding records your decision but does not change the draft, so the check behind it stays unmet until a revision fixes it.",
    );
    expect(html).toContain("Final CV checks passed");
    expect(html).toMatch(/title="Approve artifact \(Alt\+A\)" disabled=""/u);
    // The footer states the blocker in place and offers the override, folded until asked for.
    expect(html).toContain("Not ready: relevance 0% (80% needed)");
    expect(html).toContain(
      'aria-expanded="false" aria-controls="approval-override-form">Approve with override…</button>',
    );
    expect(html).not.toContain('aria-label="Reason for approving past final CV checks"');
  });

  it("offers no final-check override while blocking findings remain", () => {
    const fixture = createFixtureReviewState();
    const state: ReviewScreenState = {
      ...fixture,
      state: "awaiting-approval",
      approvalReadiness: {
        artifactId: fixture.artifact.id,
        artifactVersion: fixture.artifact.version,
        applicationReady: false,
        blockers: [{ code: "report-error" }],
      },
    };
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);

    expect(html).not.toContain("Approve with override");
  });

  it("shows an approval made past final CV checks as overridden", () => {
    const fixture = createFixtureReviewState();
    const state: ReviewScreenState = {
      ...fixture,
      state: "approved",
      approval: "approved",
      findings: fixture.findings
        .filter((finding) => finding.severity === "warning")
        .map((finding) => ({ ...finding, decision: "accepted" as const })),
      approvalReadiness: {
        artifactId: fixture.artifact.id,
        artifactVersion: fixture.artifact.version,
        applicationReady: false,
        blockers: [{ code: "disputed-dimension", dimension: "accuracy" }],
        overridden: true,
      },
    };
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);

    expect(html).not.toContain("Final CV checks block approval");
    expect(html).not.toContain("Approve with override");
    expect(html).toContain("Final CV checks overridden with a recorded reason");
    expect(html).toMatch(/title="Export as Markdown \(Alt\+E\)"(?! disabled)/u);
  });

  it("ignores readiness projected for an older artifact version", () => {
    const fixture = createFixtureReviewState();
    const state: ReviewScreenState = {
      ...fixture,
      state: "awaiting-approval",
      findings: fixture.findings
        .filter((finding) => finding.severity === "warning")
        .map((finding) => ({ ...finding, decision: "accepted" as const })),
      approvalReadiness: {
        artifactId: fixture.artifact.id,
        artifactVersion: fixture.artifact.version - 1,
        applicationReady: false,
        blockers: [
          {
            code: "unmet-rubric-threshold",
            dimension: "relevance",
            score: 0,
            threshold: 0.8,
          },
        ],
      },
    };
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);

    expect(html).not.toContain("Final CV checks block approval");
    expect(html).not.toContain("Final CV checks passed");
    expect(html).toMatch(/title="Approve artifact \(Alt\+A\)"(?! disabled)/u);
  });

  it("shows bounded provider recovery actions without exposing provider payloads", () => {
    const state = {
      ...createFixtureReviewState(),
      state: "provider-error" as const,
      providerFailure: {
        code: "timeout" as const,
        explanation: "The provider did not respond before the request timed out.",
        provider: "openai",
        model: "gpt-5",
        step: "critic" as const,
        role: "critic" as const,
        attempt: 2,
        maxAttempts: 3,
        retryAvailable: true,
        automaticRetry: false,
        retryNotBefore: null,
        availableActions: ["retry", "stop"] as const,
        diagnostics: [{ code: "invalid_type", path: "sections.0.blocks" }],
      },
    };
    const html = renderToStaticMarkup(
      <ReviewWorkspace
        state={state}
        onAction={() => undefined}
        errorMessage="The review action could not be completed."
      />,
    );

    expect(html).toContain("Waiting for you");
    expect(html).toContain('class="error-banner" role="alert"');
    expect(html).toContain("The review action could not be completed.");
    expect(html).toContain("Retry critic");
    expect(html).not.toContain("Return to review");
    expect(html).toContain("Stop run");
    expect(html).toContain("Validation details");
    expect(html).toContain("sections.0.blocks: invalid_type");
    expect(reduceReviewState(state, { type: "resume" }).state).toBe("reviewing");
    expect(reduceReviewState(state, { type: "recover-to-review" }).state).toBe("provider-error");
    expect(reduceReviewState(state, { type: "stop" }).state).toBe("stopped");
  });

  it("keeps retry disabled while the provider cooldown is active", () => {
    const state = {
      ...createFixtureReviewState(),
      state: "provider-error" as const,
      providerFailure: {
        code: "rate-limit" as const,
        explanation: "The provider rate limit was reached. Wait briefly before retrying.",
        provider: "openai",
        model: "gpt-5",
        step: "critic" as const,
        role: "critic" as const,
        attempt: 1,
        maxAttempts: 3,
        retryAvailable: true,
        automaticRetry: false,
        retryNotBefore: new Date(Date.now() + 5_000).toISOString(),
        availableActions: ["retry", "stop"] as const,
        diagnostics: [],
      },
    };

    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);

    expect(html).toContain("Retry critic in 5 seconds");
    expect(html).toContain("Retry is paused until the provider retry window opens");
    expect(html).toContain('disabled=""');
    expect(html).toContain("Provider recovery remains before approval");
  });

  it("says the host retries a failed step itself, and offers no retry when none is left", () => {
    const failure = {
      code: "invalid-response" as const,
      explanation: "The provider returned a response that could not be validated.",
      provider: "anthropic",
      model: "claude-test-author",
      step: "author" as const,
      role: "author" as const,
      attempt: 1,
      maxAttempts: 3,
      retryAvailable: false,
      automaticRetry: true,
      retryNotBefore: null,
      availableActions: ["stop"] as const,
      diagnostics: [],
    };
    const state = (providerFailure: typeof failure | ReturnType<typeof noRetry>) => ({
      ...createFixtureReviewState(),
      state: "provider-error" as const,
      providerFailure,
    });
    const noRetry = () => ({ ...failure, attempt: 3, automaticRetry: false });

    const retrying = renderToStaticMarkup(
      <ReviewWorkspace state={state(failure)} onAction={() => undefined} />,
    );
    const exhausted = renderToStaticMarkup(
      <ReviewWorkspace state={state(noRetry())} onAction={() => undefined} />,
    );

    expect(retrying).toContain("Retrying on its own");
    expect(retrying).toContain("Attempt 2 of 3 is starting.");
    expect(retrying).toContain("waiting is safe");
    expect(retrying).not.toContain("Retry author");
    expect(exhausted).toContain("Can&#x27;t recover");
    expect(exhausted).toContain("This run has no retry left. Stop it, then start a new review.");
    expect(exhausted).not.toContain("Retry author");
    expect(exhausted).toContain("Stop run");
  });

  it("names the critic's call that failed the author step", () => {
    const html = renderToStaticMarkup(
      <ReviewWorkspace
        state={{
          ...createFixtureReviewState(),
          state: "provider-error" as const,
          providerFailure: {
            code: "quota-exhausted" as const,
            explanation: "The provider account's credit is used up.",
            provider: "openai",
            model: "gpt-test-critic",
            step: "author" as const,
            role: "critic" as const,
            attempt: 1,
            maxAttempts: 3,
            retryAvailable: false,
            automaticRetry: false,
            retryNotBefore: null,
            availableActions: ["stop"] as const,
            diagnostics: [],
          },
        }}
        onAction={() => undefined}
      />,
    );

    expect(html).toContain("openai · gpt-test-critic · critic call in the author step · attempt");
  });

  it("shows pending finding feedback and disables every decision button", () => {
    const state = {
      ...createFixtureReviewState(),
      findings: createFixtureReviewState().findings.map((finding) => ({
        ...finding,
        rationale: "Existing rationale for test coverage.",
      })),
    };
    const html = renderToStaticMarkup(
      <ReviewWorkspace
        state={state}
        onAction={() => undefined}
        pendingReviewAction={{ action: "finding-decision", elapsedSeconds: 2 }}
      />,
    );

    expect(html).toContain('role="status" aria-live="polite"');
    expect(html).toContain("Saving finding decision… Elapsed 2 s.");
    for (const decision of ["Accept", "Reject", "Defer", "Override"]) {
      expect(html).toContain(`disabled="">${decision}</button>`);
    }
  });

  it("summarizes and filters findings as an actionable review queue", () => {
    const findings = createFixtureReviewState().findings;

    expect(findingQueueCounts(findings)).toEqual({
      needsAction: 2,
      blocking: 1,
      warnings: 1,
      resolved: 0,
    });
    expect(filterFindingQueue(findings, "blocking").map((finding) => finding.id)).toEqual([
      "finding-unsupported-claim",
    ]);
    expect(initialFindingQueueState(findings)).toEqual({
      filter: "needs-action",
      expandedFindingId: "finding-unsupported-claim",
    });

    const html = renderToStaticMarkup(
      <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
        <ReviewWorkspace state={createFixtureReviewState()} onAction={() => undefined} />
      </DisplayPreferenceProvider>,
    );
    expect(html).toContain("0 of 2 resolved · 2 need action");
    expect(html).toContain("Needs action");
    expect(html).toContain("Blocking");
    expect(html).toContain("Warnings");
    expect(html).toContain("Resolved");
    // The panel disclosures carry aria-expanded too; only the finding rows count here.
    const findingRows = html.match(/<button class="finding-summary"[^>]*>/gu) ?? [];
    expect(findingRows.filter((row) => row.includes('aria-expanded="true"'))).toHaveLength(1);
    expect(findingRows.filter((row) => row.includes('aria-expanded="false"'))).toHaveLength(1);
    expect(html).not.toContain("Override rationale (required)");
  });

  it("offers bulk decisions for every actionable finding in the active queue", () => {
    const state = createFixtureReviewState();

    expect(bulkFindingDecisionTargets(state.findings, "needs-action", "accepted")).toEqual([
      "finding-unsupported-claim",
      "finding-coverage",
    ]);
    expect(bulkFindingDecisionTargets(state.findings, "warnings", "accepted")).toEqual([
      "finding-coverage",
    ]);
    expect(bulkFindingDecisionTargets(state.findings, "resolved", "accepted")).toEqual([]);

    const html = renderToStaticMarkup(
      <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
        <ReviewWorkspace
          state={state}
          onAction={() => undefined}
          onBulkFindingDecision={() => undefined}
        />
      </DisplayPreferenceProvider>,
    );
    expect(html).toContain("Apply to all 2 shown");
    expect(html).toContain("Accept all");
    expect(html).toContain("Reject all");
    expect(html).toContain("Defer all");
    expect(html).not.toContain("Override all");
  });

  it("reports and disables a bulk decision while it is being saved", () => {
    const html = renderToStaticMarkup(
      <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
        <ReviewWorkspace
          state={createFixtureReviewState()}
          onAction={() => undefined}
          onBulkFindingDecision={() => undefined}
          pendingBulkFindingCount={2}
          pendingReviewAction={{ action: "finding-decision", elapsedSeconds: 3 }}
        />
      </DisplayPreferenceProvider>,
    );

    expect(html).toContain("Saving 2 finding decisions… Elapsed 3 s.");
    for (const decision of ["Accept all", "Reject all", "Defer all"]) {
      expect(html).toContain(`disabled="">${decision}</button>`);
    }
  });

  it("sends bulk finding decisions in one action, so the host rebuilds the review once", async () => {
    const initial = createFixtureReviewState();
    const receivedStates: ReviewScreenState[] = [];
    const receivedActions: ReviewAction[] = [];

    const result = await dispatchFindingDecisions(
      initial,
      initial.findings.map((finding) => finding.id),
      "accepted",
      async (state, action) => {
        receivedStates.push(state);
        receivedActions.push(action);
        return reduceReviewState(state, action);
      },
    );

    expect(receivedActions).toEqual([
      {
        type: "finding-decisions",
        findingIds: ["finding-unsupported-claim", "finding-coverage"],
        decision: "accepted",
      },
    ]);
    expect(receivedStates).toHaveLength(1);
    expect(result.findings.map((finding) => finding.decision)).toEqual(["accepted", "accepted"]);
  });

  it("keeps fully resolved findings compact by default", () => {
    const initial = createFixtureReviewState();
    const resolved = {
      ...initial,
      findings: initial.findings.map((finding, index) => ({
        ...finding,
        decision: index === 0 ? ("overridden" as const) : ("rejected" as const),
        ...(index === 0 ? { rationale: "Verified against the candidate source." } : {}),
      })),
    };

    expect(initialFindingQueueState(resolved.findings)).toEqual({
      filter: "resolved",
      expandedFindingId: null,
    });
    const html = renderToStaticMarkup(
      <ReviewWorkspace state={resolved} onAction={() => undefined} />,
    );
    expect(html).toContain("2 of 2 resolved · all findings resolved");
    // Below the header, whose closed Run details button is not a finding.
    const belowHeader = html.slice(html.indexOf("</header>"));
    expect(belowHeader.match(/aria-expanded="false"/gu)).toHaveLength(2);
    expect(html).not.toContain("Linked claim:");
  });

  it("keeps an accepted blocking finding actionable until the artifact is revised", () => {
    const initial = createFixtureReviewState();
    const accepted = reduceReviewState(initial, {
      type: "finding-decision",
      findingId: "finding-unsupported-claim",
      decision: "accepted",
    });
    // The fixture sits at its round limit; one round earlier a revision can still fix it.
    const awaitingApproval = { ...accepted, state: "awaiting-approval" as const, round: 1 };

    expect(unresolvedBlockingFindings(awaitingApproval)).toHaveLength(1);
    expect(reduceReviewState(awaitingApproval, { type: "approve" }).approval).toBe("pending");

    const html = renderToStaticMarkup(
      <ReviewWorkspace state={awaitingApproval} onAction={() => undefined} />,
    );
    expect(html).toContain("Accepted · waiting for a revision");
    expect(html).toContain("Request a revision for 1 accepted blocking finding");
    expect(html).toMatch(/aria-keyshortcuts="Alt\+A"[^>]*disabled=""/u);
  });

  it("reveals override rationale only for the explicitly edited finding", () => {
    expect(isOverrideEditorVisible("finding-a", "finding-a")).toBe(true);
    expect(isOverrideEditorVisible("finding-a", "finding-b")).toBe(false);
    expect(isOverrideEditorVisible(null, "finding-a")).toBe(false);
  });

  it("does not describe an absent artifact as validated or approvable", () => {
    const initial = createFixtureReviewState();
    const state = {
      ...initial,
      state: "stopped" as const,
      artifact: {
        ...initial.artifact,
        id: "artifact-unavailable",
        version: 0,
        sections: [],
        claims: [],
      },
      previousArtifact: null,
      findings: [],
    };
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);

    expect(html).toContain("No draft: this review stopped");
    expect(html).toContain("Not evaluated");
    expect(html).toContain("Start a new review");
    expect(html).toContain(
      "Approval and export are unavailable until the author produces a valid draft.",
    );
    expect(html).not.toContain("All findings have a recorded decision.");
    expect(html).not.toContain("No unresolved blocking findings.");
    expect(html).toContain("Approve artifact");
    expect(html).toMatch(/aria-keyshortcuts="Alt\+A"[^>]*disabled=""/u);
  });

  it("requires an explicit override before approval can be committed", () => {
    const initial = createFixtureReviewState();
    expect(unresolvedBlockingFindings(initial)).toHaveLength(1);
    const blocked = reduceReviewState(initial, { type: "approve" });
    expect(blocked.state).toBe("paused");

    const overridden = reduceReviewState(initial, {
      type: "finding-decision",
      findingId: "finding-unsupported-claim",
      decision: "overridden",
      rationale: "Verified against the candidate's original source.",
    });
    const readyForApproval = { ...overridden, state: "awaiting-approval" as const };
    const approved = reduceReviewState(readyForApproval, { type: "approve" });
    expect(approved.state).toBe("approved");
    expect(approved.approval).toBe("approved");
  });

  it("tells the person to wait, not to act, while a review round is still running", () => {
    const fixture = createFixtureReviewState();
    const state = {
      ...fixture,
      state: "revising" as const,
      round: 2,
      reviewComplete: false,
      execution: { ...fixture.execution, status: "running" as const, step: "revision" as const },
      setup: {
        ...fixture.setup,
        autopilot: true,
        retrievalStatus: "not-indexed" as const,
        evidenceSourceCount: 3,
        selectedEvidenceChunkCount: 0,
        selectedEvidenceSourceCount: 0,
      },
    };

    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);
    expect(html).toContain("Review in progress · nothing to do yet");
    expect(html).toContain("The author is revising version 2 for round 2.");
    expect(html).toContain("Autopilot keeps going until the draft is ready");
    expect(html).toContain("validation-in-progress");
    expect(html).not.toContain("validation-blocked");
    expect(html).not.toContain("has not been critiqued yet");
    expect(html).not.toContain("Independent critique did not complete");
    expect(html).toContain("2 open");
    expect(html).not.toContain("need action");
    expect(html).toContain("nothing here needs you yet");
    expect(html).toContain("Your career evidence is indexed and searched as the review runs");
    expect(html).not.toContain("Candidate material is not indexed");
    expect(html).not.toMatch(/0(<!-- -->)? excerpts/u);
    expect(html).toMatch(/3(<!-- -->)? source/u);
  });

  it("reads an exported run as done, offering a new review instead of run controls", () => {
    const fixture = createFixtureReviewState();
    const state = {
      ...fixture,
      state: "exported" as const,
      approval: "approved" as const,
      findings: [],
      exportPath: "exports/run-demo-1.md",
      setup: { ...fixture.setup, autopilot: true },
    };

    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);
    expect(html).toContain("Run history");
    expect(html).toContain("Done · approved and exported");
    expect(html).not.toContain("Run progress");
    expect(html).not.toContain("Autopilot: run all");
    expect(html).not.toContain("Stop review");
    expect(html).toMatch(
      /<button class="button button-primary" type="button">Start a new review</u,
    );
    expect(html).toContain("This run, its approval and its export are kept.");
  });

  it("offers to export an exported run again, with or without a readable export path", () => {
    const fixture = createFixtureReviewState();
    const exported = {
      ...fixture,
      state: "exported" as const,
      approval: "approved" as const,
      findings: [],
    };
    const exportAgainButton =
      /aria-keyshortcuts="Alt\+E" title="Export as Markdown again \(Alt\+E\)">Export again…<kbd>/u;

    const readable = { ...exported, exportPath: "exports/run-demo-1.md" };
    expect(canExportReview(readable, null)).toBe(true);
    const readableHtml = renderToStaticMarkup(
      <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
        <ReviewWorkspace state={readable} onAction={() => undefined} />
      </DisplayPreferenceProvider>,
    );
    expect(readableHtml).toMatch(exportAgainButton);
    // The status line names the file, so the export section doesn't repeat it.
    expect(readableHtml).not.toContain('class="export-path"');
    expect(readableHtml).toContain(">Exported to exports/run-demo-1.md</p>");
    expect(readableHtml).toContain("Next: nothing left · the CV is exported");

    const missing = { ...exported, exportPath: null };
    expect(canExportReview(missing, null)).toBe(true);
    const missingHtml = renderToStaticMarkup(
      <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
        <ReviewWorkspace state={missing} onAction={() => undefined} />
      </DisplayPreferenceProvider>,
    );
    expect(missingHtml).toMatch(exportAgainButton);
    expect(missingHtml).toContain(
      "The previous export can&#x27;t be found. Export again to save a new copy.",
    );
    expect(missingHtml).not.toContain("Available after approval");
    expect(missingHtml).toContain(">Exported · the previous export can&#x27;t be found</p>");
    expect(missingHtml).not.toContain("ready to export");
    expect(missingHtml).toContain("Next: export again to save a new copy");
    expect(missingHtml).not.toContain("Next: export<");
    expect(reduceReviewState(missing, { type: "export" })).toMatchObject({
      state: "exported",
      exportPath: `exports/${fixture.runId}.md`,
    });
  });

  it("offers a new review after an approved or budget-exhausted run", () => {
    const fixture = createFixtureReviewState();
    for (const runState of ["approved", "budget-exhausted"] as const) {
      const state = { ...fixture, state: runState, findings: [] };
      const html = renderToStaticMarkup(
        <ReviewWorkspace state={state} onAction={() => undefined} />,
      );
      expect(html).toMatch(
        /<button class="button button-primary" type="button">Start a new review</u,
      );
    }
  });

  it("shows no version or approval on a run stopped before its first draft (#4121)", () => {
    const fixture = createFixtureReviewState();
    const state = {
      ...fixture,
      state: "budget-exhausted" as const,
      findings: [],
      reviewComplete: false,
      previousArtifact: null,
      artifact: { ...fixture.artifact, version: 0, sections: [], claims: [] },
    };
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);

    expect(html).toContain("No draft: this review reached its limit");
    expect(html).toContain("No draft, so there is nothing to approve");
    expect(html).not.toMatch(/<h2>Version/u);
    expect(html).not.toContain("Needs your OK");
    expect(html).toMatch(
      /<button class="button button-outline" type="button"[^>]*>Start a new review</u,
    );
  });

  it("asks the person to resume when a paused review has not critiqued the draft", () => {
    const state = { ...createFixtureReviewState(), reviewComplete: false };

    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);
    expect(html).toContain("Version 2 has not been critiqued yet");
    expect(html).toContain("Resume the review so the critic can check it.");
    expect(html).not.toContain("Review in progress");
  });

  it("keeps legacy approval unexportable when independent review is incomplete", () => {
    const state = {
      ...createFixtureReviewState(),
      state: "approved" as const,
      approval: "approved" as const,
      reviewComplete: false,
      findings: [],
    };

    expect(canExportReview(state, null)).toBe(false);
    expect(reduceReviewState(state, { type: "export" })).toEqual(state);
    expect(
      reduceReviewState({ ...state, state: "awaiting-approval" }, { type: "request-revision" }),
    ).toEqual({
      ...state,
      state: "awaiting-approval",
    });
    const html = renderToStaticMarkup(<ReviewWorkspace state={state} onAction={() => undefined} />);
    expect(html).toContain("Version 2 has not been critiqued yet");
    expect(html).toContain("approval and export need a finished critique.");
    expect(html).not.toContain("Independent critique did not complete");
    expect(html).toContain("Unavailable until independent critique completes");
    expect(html).not.toContain("Available now");
    expect(html).not.toContain("All findings have a recorded decision.");
    expect(html).toContain("Export as Markdown");
    expect(html).toMatch(/aria-keyshortcuts="Alt\+E"[^>]*disabled=""/u);
  });

  it("distinguishes non-blocking warnings from approval blockers", () => {
    const initial = createFixtureReviewState();
    const warningOnly = {
      ...initial,
      state: "awaiting-approval" as const,
      findings: initial.findings.map((finding) =>
        finding.severity === "error"
          ? {
              ...finding,
              decision: "overridden" as const,
              rationale: "Verified against the candidate's original source.",
            }
          : finding,
      ),
    };

    expect(reviewFindingSummary(warningOnly)).toMatchObject({
      blocking: [],
      warnings: [{ id: "finding-coverage" }],
      status: "warnings",
    });
    const html = renderToStaticMarkup(
      <ReviewWorkspace state={warningOnly} onAction={() => undefined} />,
    );
    expect(html).toContain("1 unresolved warning");
    expect(html).toContain("Approval is available with 1 unresolved non-blocking warning");
    expect(reduceReviewState(warningOnly, { type: "approve" }).approval).toBe("approved");
  });

  it("does not accept an override without a rationale", () => {
    const initial = createFixtureReviewState();
    const unchanged = reduceReviewState(initial, {
      type: "finding-decision",
      findingId: "finding-unsupported-claim",
      decision: "overridden",
    });
    expect(unchanged.findings[0]?.decision).toBe("pending");
  });

  it("only acknowledges the currently projected provider policy", () => {
    const initial = {
      ...createFixtureReviewState(),
      providerTransmissionPreflight: {
        ...createFixtureReviewState().providerTransmissionPreflight,
        required: true,
        acknowledged: false,
        fingerprint: "b".repeat(64),
      },
    };
    expect(
      reduceReviewState(initial, {
        type: "acknowledge-provider-transmission",
        fingerprint: "a".repeat(64),
      }).providerTransmissionPreflight.acknowledged,
    ).toBe(false);
    expect(
      reduceReviewState(initial, {
        type: "acknowledge-provider-transmission",
        fingerprint: "b".repeat(64),
      }).providerTransmissionPreflight.acknowledged,
    ).toBe(true);
  });

  it("keeps export unavailable until after approval", () => {
    const state = createFixtureReviewState();
    expect(reduceReviewState(state, { type: "export" }).state).toBe("paused");
    const approved = {
      ...state,
      state: "approved" as const,
      approval: "approved" as const,
      findings: state.findings.map((finding) => ({ ...finding, decision: "overridden" as const })),
    };
    expect(reduceReviewState(approved, { type: "export" }).state).toBe("exported");
  });

  it("makes an in-flight Markdown export visible and prevents duplicate actions", () => {
    const initial = createFixtureReviewState();
    const approved = {
      ...initial,
      state: "approved" as const,
      approval: "approved" as const,
      findings: initial.findings.map((finding) => ({
        ...finding,
        decision: "overridden" as const,
      })),
    };

    const html = renderToStaticMarkup(
      <ReviewWorkspace
        state={approved}
        onAction={() => undefined}
        pendingReviewAction={{ action: "export", elapsedSeconds: 3 }}
        errorMessage="The Markdown file could not be written."
      />,
    );

    expect(html).toContain("Exporting Markdown…");
    expect(html).toContain("Elapsed 3 s.");
    expect(html).toContain("Choose a destination in the Save As dialog");
    expect(html).toContain("the approved artifact will be written after you confirm.");
    expect(html).not.toContain("while the approved artifact is written");
    expect(html).toContain("The Markdown file could not be written.");
    expect(html).toContain('class="error-banner approval-action-error" role="alert"');
    expect(html).toContain('disabled=""');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
  });
});

describe("desktop candidate profile run selection", () => {
  it("injects only the exact selected reviewed profile into a new start action", () => {
    const selected = { profileId: "profile-1", version: 3 };
    expect(reviewActionWithCandidateProfile({ type: "start" }, selected)).toEqual({
      type: "start",
      candidateProfile: selected,
    });
    expect(reviewActionWithCandidateProfile({ type: "resume" }, selected)).toEqual({
      type: "resume",
    });
    expect(reviewActionWithCandidateProfile({ type: "start" }, null)).toEqual({ type: "start" });
  });

  it("blocks a packaged collecting start until a reviewed profile is selected", () => {
    expect(candidateProfileStartDisabledReason(true, null)).toBe(
      candidateProfileStartBlockerMessage(),
    );
    expect(candidateProfileStartDisabledReason(true, { profileId: "profile-1", version: 2 })).toBe(
      null,
    );
    expect(candidateProfileStartDisabledReason(false, null)).toBe(null);
    expect(candidateProfileStartDisabledReason(false, null, true)).toContain(
      "Wait for candidate knowledge selection",
    );
  });
});

/**
 * The trust strip is the last thing a person reads before approving, so its
 * independence claim must be the record the run kept. It used to be a company
 * comparison computed here, which reported "independent" for two vendors
 * serving one base model — the exact over-claim ADR 0005 was written to remove.
 */
describe("desktop approval gate independence", () => {
  const withIndependence = (independentReview: IndependentReviewView | null) => {
    const fixture = createFixtureReviewState();
    return {
      ...fixture,
      providerExposure: { ...fixture.providerExposure, independentReview },
    };
  };
  const render = (independentReview: IndependentReviewView | null) =>
    renderToStaticMarkup(
      <ReviewWorkspace state={withIndependence(independentReview)} onAction={() => undefined} />,
    );

  it("never labels a completed critique as independent", () => {
    // `reviewComplete` says a critique finished, not that it was independent.
    const html = render({
      authorLineage: "openweights:llama-4-70b",
      criticLineage: "openweights:llama-4-70b",
      lineagesDistinct: false,
      required: true,
      overrideRationale: "Comparing two deployments of one base model on purpose.",
    });

    expect(html).not.toContain("Independent critique completed");
    expect(html).toContain("Critique completed");
  });

  it("reports an overridden shared lineage as not independent at the gate", () => {
    const html = render({
      authorLineage: "openweights:llama-4-70b",
      criticLineage: "openweights:llama-4-70b",
      lineagesDistinct: false,
      required: true,
      overrideRationale: "Comparing two deployments of one base model on purpose.",
    });

    expect(html).toContain(
      "Shared lineage overridden on a recorded rationale; critique was not independent",
    );
  });

  it("reports distinct lineages at the gate as a claim", () => {
    const html = render({
      authorLineage: "anthropic:claude-sonnet-4-5",
      criticLineage: "openai:gpt-5",
      lineagesDistinct: true,
      required: true,
      overrideRationale: null,
    });

    expect(html).toContain("Author and critic lineages differ, as claimed");
  });

  it("does not claim independence at the gate when nothing was recorded", () => {
    const html = render(null);

    expect(html).not.toContain("Independent critique completed");
    expect(html).toContain("Independence claim recorded");
  });
});

describe("desktop trust strip independence", () => {
  const withIndependence = (independentReview: IndependentReviewView | null) => {
    const fixture = createFixtureReviewState();
    return {
      ...fixture,
      providerExposure: { ...fixture.providerExposure, independentReview },
    };
  };
  const render = (independentReview: IndependentReviewView | null) =>
    renderToStaticMarkup(
      <ReviewWorkspace state={withIndependence(independentReview)} onAction={() => undefined} />,
    );

  it("reports distinct lineages as a claim rather than as proof", () => {
    const html = render({
      authorLineage: "anthropic:claude-sonnet-4-5",
      criticLineage: "openai:gpt-5",
      lineagesDistinct: true,
      required: true,
      overrideRationale: null,
    });

    expect(html).toContain("trust-badge-independent");
    expect(html).toContain("lineages differ");
    expect(html).toContain(
      "Author and critic lineages differ, as claimed. A lineage is an operator label that nothing verifies; two labels can name the same weights.",
    );
    expect(html).toContain("claimed lineage");
    expect(html).toContain("anthropic:claude-sonnet-4-5");
    expect(html).toContain("openai:gpt-5");
    expect(html).not.toContain("Override rationale");
  });

  it("never presents an overridden shared lineage as independent", () => {
    // Two companies, one lineage: the false accept the company comparison made
    // silently. The badge must not read as independent in any form.
    const html = render({
      authorLineage: "openweights:llama-4-70b",
      criticLineage: "openweights:llama-4-70b",
      lineagesDistinct: false,
      required: true,
      overrideRationale: "No second lineage is available offline; a human reviewed the critique.",
    });

    expect(html).toContain("trust-badge-shared");
    expect(html).not.toContain("trust-badge-independent");
    expect(html).not.toContain("lineages differ");
    expect(html).toContain("overridden");
    expect(html).toContain(
      "Author and critic share one lineage, so this critique was not independent; the run proceeded on a recorded rationale.",
    );
    expect(html).toContain("Override rationale");
    expect(html).toContain(
      "No second lineage is available offline; a human reviewed the critique.",
    );
    // The renderer no longer says anything about companies.
    expect(html).not.toContain("same company");
    expect(html).not.toContain("provider diversity not met");
  });

  it("says a shared lineage with no rationale was not independent", () => {
    const html = render({
      authorLineage: "local:mistral-small",
      criticLineage: "local:mistral-small",
      lineagesDistinct: false,
      required: true,
      overrideRationale: null,
    });

    expect(html).toContain("trust-badge-shared");
    expect(html).not.toContain("trust-badge-independent");
    expect(html).toContain("not independent");
    expect(html).toContain(
      "Author and critic share one lineage, and no override rationale was recorded, so this critique was not independent.",
    );
    expect(html).not.toContain("Override rationale");
  });

  it("says nothing was recorded when the run carries no independence claim", () => {
    const html = render(null);

    expect(html).toContain("trust-badge-unrecorded");
    expect(html).not.toContain("trust-badge-independent");
    expect(html).not.toContain("trust-badge-shared");
    expect(html).toContain("not recorded");
    expect(html).toContain(
      "No lineage claim was recorded. Either no run has started yet, or the run predates independence being recorded.",
    );
    expect(html).not.toContain("claimed lineage");
    expect(html).not.toContain("Override rationale");
  });

  it("keeps independence not being required distinct from independence holding", () => {
    const notRequiredAndShared = render({
      authorLineage: "local:mistral-small",
      criticLineage: "local:mistral-small",
      lineagesDistinct: false,
      required: false,
      overrideRationale: null,
    });

    expect(notRequiredAndShared).toContain("trust-badge-unrecorded");
    expect(notRequiredAndShared).not.toContain("trust-badge-independent");
    expect(notRequiredAndShared).toContain("not required");
    expect(notRequiredAndShared).toContain(
      "Independent review was not required for this run; the claimed lineages are the same.",
    );

    const notRequiredAndDistinct = render({
      authorLineage: "anthropic:claude-sonnet-4-5",
      criticLineage: "openai:gpt-5",
      lineagesDistinct: true,
      required: false,
      overrideRationale: null,
    });

    expect(notRequiredAndDistinct).not.toContain("trust-badge-independent");
    expect(notRequiredAndDistinct).toContain(
      "Independent review was not required for this run; the claimed lineages differ.",
    );
  });
});

/**
 * Choosing the two models before the workspace exists.
 *
 * The form is presentational and every answer it shows arrives as a prop, so
 * these render it directly rather than driving `App`: what is worth asserting
 * is the wording and the blocking, not React's own effect scheduling.
 */
describe("desktop workspace setup", () => {
  const findElement = (
    node: ReactNode,
    predicate: (element: ReactElement) => boolean,
  ): ReactElement | undefined => {
    for (const child of Children.toArray(node)) {
      if (!isValidElement(child)) continue;
      if (predicate(child)) return child;
      const nested = findElement(
        (child.props as { readonly children?: ReactNode }).children,
        predicate,
      );
      if (nested !== undefined) return nested;
    }
    return undefined;
  };

  const ready = (
    authorLineage: string,
    criticLineage: string,
    lineagesDistinct: boolean,
  ): IndependencePreviewState => ({
    status: "ready",
    result: { authorLineage, criticLineage, lineagesDistinct },
  });

  const idleDiscovery: Readonly<Record<ModelCompany, ModelDiscoveryState>> = {
    anthropic: { status: "idle" },
    openai: { status: "idle" },
    zai: { status: "idle" },
    google: { status: "idle" },
    mistral: { status: "idle" },
    local: { status: "idle" },
  };

  const noFilters = (
    draft: WorkspaceSetupDraft,
  ): Readonly<Record<ModelSide, ModelFilterState>> => ({
    author: { company: draft.authorCompany, text: "" },
    critic: { company: draft.criticCompany, text: "" },
  });

  const renderForm = (
    draft: WorkspaceSetupDraft,
    preview: IndependencePreviewState,
    discovery: Readonly<Record<ModelCompany, ModelDiscoveryState>> = idleDiscovery,
    modelFilters: Readonly<Record<ModelSide, ModelFilterState>> = noFilters(draft),
    editMode = false,
  ) =>
    renderToStaticMarkup(
      <WorkspaceSetupForm
        draft={draft}
        discovery={discovery}
        preview={preview}
        typingOwnModel={{ author: false, critic: false }}
        modelFilters={modelFilters}
        busy={false}
        editMode={editMode}
        onDraftChange={() => undefined}
        onModelFilterChange={() => undefined}
        onTypeOwnModel={() => undefined}
        onCreate={() => undefined}
        {...(editMode ? { onSave: () => undefined, onCancel: () => undefined } : {})}
        onCreateDemo={() => undefined}
        onOpen={() => undefined}
      />,
    );

  const named: WorkspaceSetupDraft = {
    ...initialWorkspaceSetupDraft,
    authorModel: "claude-sonnet-4-5",
    criticModel: "gpt-5",
  };

  it("warns under the models when a local model writes, not when it reviews", () => {
    const localWriter = renderForm(
      { ...named, authorCompany: "local", authorModel: "qwen3:32b" },
      { status: "idle" },
    );
    const localReviewer = renderForm(
      { ...named, criticCompany: "local", criticModel: "qwen3:32b" },
      { status: "idle" },
    );

    expect(localWriter).toContain("Local models have not passed Redakloop&#x27;s quality check");
    expect(localReviewer).not.toContain("Local models have not passed");
    expect(renderForm(named, { status: "idle" })).not.toContain("Local models have not passed");
  });

  it("offers a company and a model for each side, and keeps the demo path", () => {
    const html = renderForm(initialWorkspaceSetupDraft, { status: "idle" });

    expect(html).toContain("Author model");
    expect(html).toContain("Critic model");
    expect(html).toContain('aria-label="Author company"');
    expect(html).toContain('aria-label="Critic company"');
    expect(html).toContain('aria-label="Author model"');
    expect(html).toContain('aria-label="Critic model"');
    for (const company of ["anthropic", "openai", "local"]) {
      expect(html).toContain(`value="${company}"`);
    }
    expect(html).toContain("Create workspace");
    expect(html).toContain("Try demo workspace");
    expect(html).toContain("Open workspace");
    expect(html).toContain("Maximum review rounds");
    expect(html).toContain('aria-label="Maximum review rounds"');
    // Nothing is claimed about a pairing that has not been named yet.
    expect(html).toContain(
      "Name an author model and a critic model, and this will say whether the pairing counts as independent.",
    );
    expect(html).not.toContain("as claimed");
  });

  it("lists discovered models and keeps a way to name one that is not listed", () => {
    const html = renderForm(named, ready("anthropic:claude-sonnet-4-5", "openai:gpt-5", true), {
      ...idleDiscovery,
      anthropic: {
        status: "ready",
        models: ["claude-sonnet-4-5", "claude-haiku-4-5"],
        source: "live",
        truncated: false,
      },
    });

    expect(html).toContain('<option value="claude-haiku-4-5">claude-haiku-4-5</option>');
    expect(html).toContain(`<option value="${otherModelOptionValue}">Other model…</option>`);
    expect(html).toContain("2 models listed by the provider");
  });

  /**
   * A provider that answers with 118 ids, which is the size that made the
   * plain select unusable. The two families are deliberately disjoint, so a
   * filter that matches one can be checked to have hidden the other.
   */
  const manyModels: readonly string[] = [
    ...Array.from({ length: 60 }, (_, index) => `gpt-5-preview-${index}`),
    ...Array.from({ length: 58 }, (_, index) => `o4-mini-${index}`),
  ];

  const filteredCritic = (
    draft: WorkspaceSetupDraft,
    text: string,
    models: readonly string[] = manyModels,
  ) =>
    renderForm(
      draft,
      { status: "idle" },
      {
        ...idleDiscovery,
        openai: { status: "ready", models, source: "live", truncated: false },
      },
      { ...noFilters(draft), critic: { company: "openai", text } },
    );

  it("narrows a long list to what was typed, and says how many are shown", () => {
    expect(manyModels).toHaveLength(118);
    const narrowed = filterModelOptions(manyModels, "GPT-5-preview-1", "");

    // Matching is case-insensitive and on any part of the id.
    expect(narrowed.options).toContain("gpt-5-preview-1");
    expect(narrowed.options).toContain("gpt-5-preview-19");
    expect(narrowed.options).not.toContain("o4-mini-1");
    expect(narrowed.matched).toBe(11);
    expect(narrowed.note).toBe("Showing 11 of 118 models matching “GPT-5-preview-1”.");
    // An empty filter is not a filter: everything stays, and nothing is said.
    expect(filterModelOptions(manyModels, "  ", "").options).toBe(manyModels);
    expect(filterModelOptions(manyModels, "  ", "").note).toBe("");

    const html = filteredCritic({ ...named, criticModel: "gpt-5-preview-3" }, "preview-3");
    expect(html).toContain('<option value="gpt-5-preview-3" selected="">gpt-5-preview-3</option>');
    expect(html).toContain('<option value="gpt-5-preview-30">gpt-5-preview-30</option>');
    expect(html).not.toContain(">o4-mini-3<");
    expect(html).toContain("Showing 11 of 118 models matching “preview-3”.");
    // Filtering is presentation: the provider's own count is still reported.
    expect(html).toContain("118 models listed by the provider");
    expect(html).toContain('aria-label="Filter Critic models"');
    // The author side is typing its id, so there is no list to filter there.
    expect(html).not.toContain('aria-label="Filter Author models"');

    const unfilteredHtml = filteredCritic({ ...named, criticModel: "gpt-5-preview-3" }, "");
    expect(unfilteredHtml).toContain(
      'id="setup-model-filter-note-critic" class="setup-note setup-filter-note" role="status" aria-live="polite"></p>',
    );
  });

  it("keeps the chosen model listed even when the filter does not match it", () => {
    const kept = filterModelOptions(manyModels, "o4-mini-2", "gpt-5-preview-7");

    expect(kept.options).toContain("gpt-5-preview-7");
    expect(kept.options).toContain("o4-mini-2");
    expect(kept.matched).toBe(11);
    expect(kept.keptSelected).toBe(true);
    expect(kept.note).toBe(
      "Showing 11 of 118 models matching “o4-mini-2”, and the model you chose.",
    );
    // The provider's order is kept, so the option does not jump about either.
    expect(kept.options.indexOf("gpt-5-preview-7")).toBeLessThan(kept.options.indexOf("o4-mini-2"));
    const unlisted = filterModelOptions(manyModels, "o4", "not-listed");
    expect(unlisted.keptSelected).toBe(true);
    expect(unlisted.options.at(-1)).toBe("not-listed");

    const html = filteredCritic({ ...named, criticModel: "gpt-5-preview-7" }, "o4-mini-2");
    expect(html).toContain('<option value="gpt-5-preview-7" selected="">gpt-5-preview-7</option>');
    expect(html).toContain(`<option value="${otherModelOptionValue}">Other model…</option>`);
  });

  it("keeps an unlisted typed id selected when discovery later produces a list", () => {
    const selected = "gpt-private-deployment";
    const unfiltered = filterModelOptions(manyModels, "", selected);

    expect(unfiltered.options.slice(0, manyModels.length)).toEqual(manyModels);
    expect(unfiltered.options.at(-1)).toBe(selected);
    expect(unfiltered.keptSelected).toBe(true);

    const unfilteredHtml = filteredCritic({ ...named, criticModel: selected }, "");
    expect(unfilteredHtml).toContain(
      `<option value="${selected}" selected="">${selected}</option>`,
    );

    const filteredHtml = filteredCritic({ ...named, criticModel: selected }, "o4-mini-2");
    expect(filteredHtml).toContain(`<option value="${selected}" selected="">${selected}</option>`);
    expect(filteredHtml).toContain(
      "Showing 11 of 118 models matching “o4-mini-2”, and the model you chose.",
    );
  });

  it("says what to do when nothing matches rather than showing an empty list", () => {
    expect(filterModelOptions(manyModels, "llama", "").note).toBe(
      "No model id contains “llama”. Clear the filter to see all 118 models, or choose “Other model…” to type an id.",
    );
    expect(filterModelOptions(manyModels, "llama", "gpt-5-preview-7").note).toBe(
      "No model id contains “llama”, so only the model you chose is listed. Clear the filter to see all 118 models, or choose “Other model…” to type an id.",
    );
    expect(filterModelOptions(["gpt-5"], "llama", "").note).toBe(
      "No model id contains “llama”. Clear the filter to see all 1 model, or choose “Other model…” to type an id.",
    );

    const html = filteredCritic(named, "llama");
    expect(html).toContain("setup-filter-empty");
    expect(html).toContain("No model id contains “llama”, so only the model you chose is listed.");
    // The escape hatch survives a filter that matched nothing at all.
    expect(html).toContain(`<option value="${otherModelOptionValue}">Other model…</option>`);
    // An empty list never stops a workspace being created.
    expect(html).not.toContain('type="submit" disabled=""');
  });

  it("clears that side's real filter state whenever its provider changes", () => {
    let currentDraft = { ...named };
    let currentFilters: Readonly<Record<ModelSide, ModelFilterState>> = {
      ...noFilters(currentDraft),
      critic: { company: "openai", text: "gpt" },
    };
    const form = () =>
      WorkspaceSetupForm({
        draft: currentDraft,
        discovery: idleDiscovery,
        preview: { status: "idle" },
        typingOwnModel: { author: false, critic: false },
        modelFilters: currentFilters,
        busy: false,
        onDraftChange: (next) => {
          currentDraft = next;
        },
        onModelFilterChange: (side, filter) => {
          currentFilters = { ...currentFilters, [side]: filter };
        },
        onTypeOwnModel: () => undefined,
      });
    const criticFields = () => {
      const fields = findElement(
        form(),
        (element) => (element.props as { readonly side?: ModelSide }).side === "critic",
      );
      expect(fields).toBeDefined();
      return fields as ReactElement<{
        readonly onCompanyChange: (company: ModelCompany) => void;
        readonly onFilterChange: (text: string) => void;
      }>;
    };

    expect(modelFilterText(currentFilters.critic, "openai")).toBe("gpt");
    criticFields().props.onCompanyChange("anthropic");
    expect(currentFilters.critic).toEqual({ company: "anthropic", text: "" });
    criticFields().props.onFilterChange("claude");
    expect(currentFilters.critic).toEqual({ company: "anthropic", text: "claude" });
    criticFields().props.onCompanyChange("openai");
    expect(currentFilters.critic).toEqual({ company: "openai", text: "" });
    expect(modelFilterText(currentFilters.critic, "openai")).toBe("");
  });

  it("filters what is offered without touching what is submitted", () => {
    const chosen: WorkspaceSetupDraft = { ...named, criticModel: "gpt-5-preview-7" };

    // The filter is not part of the draft, so there is nothing it could send.
    expect(Object.keys(chosen)).not.toContain("filter");
    expect(workspaceModelSelection(chosen).criticModel).toBe("gpt-5-preview-7");
    // A filter that hides the chosen id and one that shows it render the same
    // selection, and neither reaches the create path.
    expect(filteredCritic(chosen, "o4")).toContain(
      '<option value="gpt-5-preview-7" selected="">gpt-5-preview-7</option>',
    );
    expect(filteredCritic(chosen, "")).toContain(
      '<option value="gpt-5-preview-7" selected="">gpt-5-preview-7</option>',
    );
    expect(workspaceSetupBlocker(chosen, { status: "idle" })).toBeNull();
  });

  it("falls back to a typed model id and says why discovery failed", () => {
    const failed: ModelDiscoveryState = {
      status: "unavailable",
      reason: "No API key is configured for this provider. Add one before listing its models.",
    };

    expect(modelInputMode("anthropic", failed, false, false)).toBe("text");
    expect(modelDiscoveryNote("anthropic", failed, false)).toBe(
      "Models could not be listed. No API key is configured for this provider. Add one before listing its models. Type the model id instead; this does not stop the workspace being created.",
    );
    expect(
      modelInputMode(
        "anthropic",
        { status: "ready", models: [], source: "live", truncated: false },
        false,
        false,
      ),
    ).toBe("text");
    expect(modelInputMode("anthropic", { status: "idle" }, false, false)).toBe("text");

    const html = renderForm(named, { status: "idle" }, { ...idleDiscovery, anthropic: failed });
    expect(html).toContain("No API key is configured for this provider.");
    expect(html).toContain("this does not stop the workspace being created");
    // A discovery failure never disables creation.
    expect(html).not.toContain('type="submit" disabled=""');
  });

  it("offers registered exact ids only in unavailable or empty discovery fallbacks", () => {
    const unavailable: Readonly<Record<ModelCompany, ModelDiscoveryState>> = {
      ...idleDiscovery,
      anthropic: { status: "unavailable", reason: "Discovery is unavailable." },
      openai: { status: "unavailable", reason: "Discovery is unavailable." },
    };
    const draftWithArbitraryIds = {
      ...named,
      authorModel: "private/deployment:rev-7",
      criticModel: "custom-critic-model",
    };
    const setup = renderForm(draftWithArbitraryIds, { status: "idle" }, unavailable);
    const edit = renderForm(
      draftWithArbitraryIds,
      { status: "idle" },
      unavailable,
      undefined,
      true,
    );
    const wrongRole = renderForm(
      { ...draftWithArbitraryIds, authorCompany: "openai" },
      { status: "idle" },
      unavailable,
    );
    const empty = renderForm(
      draftWithArbitraryIds,
      { status: "idle" },
      {
        ...idleDiscovery,
        anthropic: { status: "ready", models: [], source: "live", truncated: false },
        openai: { status: "ready", models: [], source: "live", truncated: false },
      },
    );

    for (const html of [setup, edit, empty]) {
      expect(html).toContain('list="setup-model-suggestions-author"');
      expect(html).toContain(
        'value="claude-haiku-5-5" label="Economy tier · Author profile · registered for Author"',
      );
      expect(html).toContain(
        'value="gpt-6-luna" label="Economy tier · Critic profile · registered for Critic"',
      );
      expect(html).toContain('value="private/deployment:rev-7"');
      expect(html).toContain('value="custom-critic-model"');
      expect(html).toContain(
        "Catalog entries show their review dates; CLI-specific live availability has not been reverified",
      );
      expect(html).toContain("account or plan availability or CV quality");
      expect(html).toContain("DeepInfra, Google, and Mistral.");
    }
    expect(edit).not.toContain("Workspace name");
    expect(wrongRole).toContain(
      'value="gpt-6-luna" label="Economy tier · Critic profile · not registered for Author"',
    );
  });

  it("keeps successful discovery canonical and leaves local endpoints typed", () => {
    const discovered: Readonly<Record<ModelCompany, ModelDiscoveryState>> = {
      ...idleDiscovery,
      anthropic: {
        status: "ready",
        models: ["claude-from-live"],
        source: "live",
        truncated: false,
      },
      openai: {
        status: "ready",
        models: ["gpt-from-live"],
        source: "live",
        truncated: false,
      },
      zai: { status: "ready", models: ["glm-from-live"], source: "live", truncated: false },
    };
    const live = renderForm(named, { status: "idle" }, discovered);
    const glm = renderForm(
      { ...named, authorCompany: "zai", authorModel: "zai-org/GLM-5.3-Flash" },
      { status: "idle" },
      {
        ...idleDiscovery,
        zai: { status: "unavailable", reason: "Manual exact id required." },
      },
    );
    const gemini = renderForm(
      { ...named, authorCompany: "google", authorModel: "gemini-3.8-flash" },
      { status: "idle" },
      {
        ...idleDiscovery,
        google: { status: "unavailable", reason: "Manual exact id required." },
      },
    );
    const glmLive = renderForm(
      { ...named, authorCompany: "zai", authorModel: "glm-from-live" },
      { status: "idle" },
      discovered,
    );
    const local = renderForm(
      {
        ...named,
        authorCompany: "local",
        criticCompany: "local",
        localEndpoint: "http://127.0.0.1:11434/v1",
      },
      { status: "idle" },
      { ...idleDiscovery, local: { status: "unavailable", reason: "Use a local endpoint." } },
    );

    expect(live).toContain('value="claude-from-live"');
    expect(live).toContain('value="gpt-from-live"');
    expect(live).not.toContain("setup-model-suggestions");
    expect(glm).toContain("Z.ai (DeepInfra)");
    expect(glm).toContain('value="zai-org/GLM-5.3-Flash"');
    expect(glm).toContain("registered for Author");
    expect(gemini).toContain("Google (Gemini)");
    expect(gemini).toContain('value="gemini-3.8-flash"');
    expect(gemini).toContain("registered for Author");
    expect(glmLive).toContain('value="glm-from-live"');
    expect(local).not.toContain("setup-model-suggestions");
    expect(local).toContain('aria-label="Local model server address"');
  });

  it("reveals a local endpoint field and states what a local address may be", () => {
    const local: WorkspaceSetupDraft = { ...named, authorCompany: "local", authorModel: "qwen3" };

    expect(requiresLocalEndpoint(initialWorkspaceSetupDraft)).toBe(false);
    expect(requiresLocalEndpoint(local)).toBe(true);
    const html = renderForm(local, ready("local:qwen3", "openai:gpt-5", true));

    expect(html).toContain('aria-label="Local model server address"');
    expect(html).toContain("only a loopback address is accepted");
    expect(html).toContain("http://127.0.0.1:11434/v1");
  });

  it("stops asking a local server for models once the workspace names its own", () => {
    const listed: ModelDiscoveryState = {
      status: "ready",
      models: ["qwen3-coder-30b"],
      source: "live",
      truncated: false,
    };

    expect(modelInputMode("local", listed, false, false)).toBe("list");
    expect(modelInputMode("local", listed, true, false)).toBe("text");
    expect(modelDiscoveryNote("local", listed, true)).toContain(
      "Model discovery can only ask the default local server until this workspace exists",
    );
  });

  it("turns a refused local address into something correctable", () => {
    const local: WorkspaceSetupDraft = {
      ...named,
      criticCompany: "local",
      criticModel: "qwen3",
      localEndpoint: "http://10.0.0.4:11434/v1",
    };

    expect(
      workspaceSetupFailureMessage(
        new HostBridgeError("invalid-input", "The desktop command input is invalid."),
        local,
      ),
    ).toBe(
      "The desktop command input is invalid. Check the local model server address: it must be on this machine, such as http://127.0.0.1:11434/v1, and carry no username or password.",
    );
    expect(
      workspaceSetupFailureMessage(
        new HostBridgeError("operation-failed", "The desktop operation could not be completed."),
        local,
      ),
    ).toBe("The desktop operation could not be completed.");
    expect(
      workspaceSetupFailureMessage(
        new HostBridgeError("invalid-input", "The desktop command input is invalid."),
        named,
      ),
    ).toBe("The desktop command input is invalid.");
  });

  it("reports distinct lineages as a claim rather than as proof", () => {
    const html = renderForm(named, ready("anthropic:claude-sonnet-4-5", "openai:gpt-5", true));

    expect(html).toContain("trust-badge-independent");
    expect(html).toContain("lineages differ");
    expect(html).toContain(
      "Author and critic lineages differ, as claimed. A lineage is an operator label that nothing verifies; two labels can name the same weights.",
    );
    expect(html).toContain(
      "Claimed lineages: author anthropic:claude-sonnet-4-5; critic openai:gpt-5",
    );
    expect(html).not.toContain("Why is one lineage on both sides acceptable?");
    expect(html).not.toContain('type="submit" disabled=""');
  });

  it("blocks a shared lineage and unblocks it on a recorded rationale", () => {
    const shared = ready("anthropic:claude-sonnet-4-5", "anthropic:claude-sonnet-4-5", false);

    expect(sharedLineageBlocksCreation(shared, "")).toBe(true);
    expect(workspaceSetupBlocker(named, shared)).toBe(
      "Record why one lineage on both sides is acceptable before creating the workspace.",
    );
    const blocked = renderForm(named, shared);
    expect(blocked).toContain("trust-badge-shared");
    expect(blocked).not.toContain("trust-badge-independent");
    expect(blocked).toContain(
      "Author and critic would share one lineage, so this critique would not be independent. Choose a different model on one side, or record why one lineage on both sides is acceptable.",
    );
    expect(blocked).toContain("Why is one lineage on both sides acceptable? (required)");
    expect(blocked).toContain('aria-label="Independence override rationale"');
    expect(blocked).toContain('type="submit" disabled=""');

    const rationale = "One vendor is the only offline route; a person reads every critique.";
    const overridden: WorkspaceSetupDraft = {
      ...named,
      independenceOverrideRationale: rationale,
    };
    expect(sharedLineageBlocksCreation(shared, rationale)).toBe(false);
    expect(workspaceSetupBlocker(overridden, shared)).toBeNull();
    const proceeds = renderForm(overridden, shared);
    expect(proceeds).toContain(
      "Author and critic would share one lineage, so this critique would not be independent; the workspace will record your rationale.",
    );
    expect(proceeds).not.toContain("trust-badge-independent");
    expect(proceeds).not.toContain('type="submit" disabled=""');
    expect(workspaceModelSelection(overridden).independenceOverrideRationale).toBe(rationale);
  });

  it("never works the verdict out for itself", () => {
    // Two identical selections the domain reported as distinct, and two
    // different companies it reported as one lineage. A renderer that compared
    // anything itself would contradict the record in one of these.
    const identical: WorkspaceSetupDraft = {
      ...initialWorkspaceSetupDraft,
      criticCompany: "anthropic",
      authorModel: "claude-sonnet-4-5",
      criticModel: "claude-sonnet-4-5",
    };
    expect(renderForm(identical, ready("house-a", "house-b", true))).toContain(
      "Author and critic lineages differ, as claimed",
    );
    expect(
      renderForm(named, ready("openweights:llama-4-70b", "openweights:llama-4-70b", false)),
    ).toContain("would share one lineage");
  });

  it("does not claim anything when the pairing could not be checked", () => {
    const summary = independencePreviewSummary(
      { status: "unavailable", reason: "This host cannot check a pairing." },
      "",
    );

    expect(summary.tone).toBe("unrecorded");
    expect(summary.detail).toContain("This pairing could not be checked.");
    expect(summary.detail).toContain("the run itself refuses a shared lineage");
    expect(summary.lineages).toBeNull();
    expect(independencePreviewSummary({ status: "loading" }, "").mark).toBe("checking");

    const html = renderForm(named, { status: "unavailable", reason: "Nothing answered." });
    expect(html).toContain("trust-badge-unrecorded");
    // An unanswerable check must never stop a workspace being created.
    expect(html).not.toContain('type="submit" disabled=""');
  });

  it("requires a name and both models before creating anything", () => {
    expect(workspaceSetupBlocker({ ...named, name: "  " }, { status: "idle" })).toBe(
      "Name the workspace before creating it.",
    );
    // The form starts on the balanced pair, so it can be created as-is.
    expect(workspaceSetupBlocker(initialWorkspaceSetupDraft, { status: "idle" })).toBeNull();
    expect(initialWorkspaceSetupDraft).toMatchObject({
      authorCompany: "anthropic",
      authorModel: "claude-sonnet-5-5",
      criticCompany: "openai",
      criticModel: "gpt-6.1-terra",
    });
    expect(
      workspaceSetupBlocker(
        { ...initialWorkspaceSetupDraft, authorModel: "", criticModel: "" },
        { status: "idle" },
      ),
    ).toBe("Name an author model and a critic model before creating the workspace.");
    expect(workspaceSetupBlocker(named, { status: "idle" })).toBeNull();
    expect(workspaceSetupBlocker({ ...named, maxRounds: 0 }, { status: "idle" })).toBe(
      "Choose a maximum round count between 1 and 20.",
    );
  });

  it("keeps edit mode focused on model settings", () => {
    const html = renderForm(named, { status: "idle" }, idleDiscovery, noFilters(named), true);

    expect(html).toContain("Save models");
    expect(html).toContain("Cancel");
    expect(html).not.toContain("Workspace name");
    expect(html).not.toContain("Maximum review rounds");
    expect(html).not.toContain("Try demo workspace");
    expect(html).not.toContain("Open workspace");
  });

  it("requires a rationale for a shared pair in edit mode, independent of setup-only fields", () => {
    const invalidSetupFields = { ...named, name: "", maxRounds: 0 };
    const shared = ready("same-lineage", "same-lineage", false);
    const blocked = renderForm(
      invalidSetupFields,
      shared,
      idleDiscovery,
      noFilters(invalidSetupFields),
      true,
    );
    const overridden = {
      ...invalidSetupFields,
      independenceOverrideRationale: "Same team owns both deployments.",
    };
    const allowed = renderForm(overridden, shared, idleDiscovery, noFilters(overridden), true);

    expect(blocked).toContain("Record why one lineage on both sides is acceptable");
    expect(blocked).toMatch(/type="submit"[^>]*disabled=""/u);
    expect(allowed).not.toMatch(/type="submit"[^>]*disabled=""/u);
  });

  it("explains and repairs an empty round opened past the configured limit", () => {
    const initial = createFixtureReviewState();
    const stranded = {
      ...initial,
      state: "awaiting-approval" as const,
      round: 3,
      reviewComplete: false,
      providerTransmissionPreflight: {
        ...initial.providerTransmissionPreflight,
        budget: { ...initial.providerTransmissionPreflight.budget, maxRounds: 2 },
      },
    };

    expect(roundLimitRecoveryRequired(stranded)).toBe(true);
    const html = renderToStaticMarkup(
      <ReviewWorkspace state={stranded} onAction={() => undefined} />,
    );
    expect(html).toContain("Round limit recovery required");
    expect(html).toContain("Round 3 was opened after the configured maximum of 2");
    expect(html).toContain("Return to reviewed Round 2");
    expect(html).toMatch(/title="Request revision \(Alt\+R\)"[^>]*disabled=""/u);

    const recovered = reduceReviewState(stranded, { type: "recover-round-limit" });
    expect(recovered).toMatchObject({ round: 2, reviewComplete: true });
    expect(roundLimitRecoveryRequired(recovered)).toBe(false);
  });

  it("keeps the last fully reviewed artifact approvable when the round cap is reached", () => {
    const initial = createFixtureReviewState();
    const capped = {
      ...initial,
      state: "awaiting-approval" as const,
      round: 2,
      reviewComplete: true,
      findings: initial.findings.map((finding) => ({
        ...finding,
        decision: "rejected" as const,
      })),
      providerTransmissionPreflight: {
        ...initial.providerTransmissionPreflight,
        budget: { ...initial.providerTransmissionPreflight.budget, maxRounds: 2 },
      },
    };

    const html = renderToStaticMarkup(
      <ReviewWorkspace state={capped} onAction={() => undefined} />,
    );
    expect(html).toMatch(/class="gate-blocker [^"]+"[^>]*>[^<]* · No revision left<\/p>/u);
    expect(html).toMatch(/title="Request revision \(Alt\+R\)"[^>]*disabled=""/u);
    expect(html).toMatch(/title="Approve artifact \(Alt\+A\)"/u);
  });
});
