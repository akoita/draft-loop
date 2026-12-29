import { randomUUID } from "node:crypto";
import type { ApplicationPlanner, AuthorAgent, CriticAgent } from "@draft-loop/orchestrator";
import {
  type ApplicationPlan,
  type ApplicationPlanReview,
  type ApplicationPlanState,
  applicationPlanStateSchema,
  guidingApplicationPlan,
} from "@draft-loop/schemas/application-plan";
import type { AuditTrailStoragePort, JsonValue } from "@draft-loop/storage";
import {
  createProviderApplicationPlanner,
  type ProviderApplicationPlannerDependencies,
} from "./application-plan-agent.js";
import { CliUserError } from "./cli-user-error.js";
import type { RunCriticFallback } from "./critic-fallback.js";
import type { ExpiredCertification } from "./expired-certifications.js";
import type { ProviderCriticAgentDependencies } from "./provider-critic-agent.js";
import type { PreferredRequirementEvidence } from "./requirement-achievement-plan.js";
import type { RoleFrame } from "./role-frame.js";
import type { RecordAuthorInput } from "./run-author-input.js";
import type { RecordCallEvidence } from "./run-call-evidence.js";
import { type RunCostForecast, runCostForecastAttributes } from "./run-cost-forecast.js";
import type { RunCvSelectionHook } from "./run-cv-selection.js";
import type { RunPhaseTracer } from "./run-phase-spans.js";
import type { RequirementEvidenceGradeHook } from "./run-requirement-evidence-grade.js";
import type { WriterEdits } from "./writing-loop/line-format.js";

export const applicationPlanEventType = "run.application-plan";

/** The application plan of a run as Run details shows it, read back from run history. */
export interface RunApplicationPlan {
  /** The plan the draft follows: the revision when the critic asked for one. */
  readonly plan: ApplicationPlan;
  /** The critic's review, or `null` while the plan step is still unfinished. */
  readonly review: ApplicationPlanReview | null;
  /** Whether the author revised the plan after the review. */
  readonly revised: boolean;
}

/** The agents a run's engine is given; the planner is absent when the run does not plan. */
export interface RunAgents {
  readonly author: AuthorAgent;
  readonly critic: CriticAgent;
  readonly planner?: ApplicationPlanner;
}

/** What a run records while it works: its author input and, when it plans, its application plan. */
export interface RunRecorders {
  readonly recordAuthorInput: RecordAuthorInput;
  /** Records which evidence each plan, writer and critic call was sent (#3386). */
  readonly recordCallEvidence?: RecordCallEvidence;
  /** Absent turns the plan step off for the run. */
  readonly recordApplicationPlan?: (runId: string, state: ApplicationPlanState) => Promise<void>;
  /** Receives the run's content-free spans; absent records none. */
  readonly tracer?: RunPhaseTracer;
  /** Grades the run's requirement-evidence map on the critic step (#2996); absent grades none. */
  readonly evidenceGrade?: RequirementEvidenceGradeHook;
  /** The map's candidates per requirement for the writer's plan (#2983); absent uses words. */
  readonly preferredEvidence?: () => Promise<PreferredRequirementEvidence | undefined>;
  /** The map's candidates per requirement for the critic (#2983); absent uses words. */
  readonly criticMapEvidence?: () => Promise<PreferredRequirementEvidence | undefined>;
  /** Selects from the profile's ledger before the plan (#3543); absent selects nothing. */
  readonly cvSelection?: RunCvSelectionHook;
  /** The run's role frame for the writer's role presence check (#3483); absent checks none. */
  readonly roleFrame?: () => Promise<RoleFrame | undefined>;
  /** The imported certifications that have expired (#4231); absent checks none. */
  readonly expiredCertifications?: () => Promise<readonly ExpiredCertification[]>;
  /** The CV the candidate's assistant wrote for the run (#4385), in place of a first draft. */
  readonly submittedCv?: (runId: string) => Promise<WriterEdits | undefined>;
  /** The deployment's fallback critic (#3131); absent keeps the configured critic only. */
  readonly criticFallback?: RunCriticFallback;
}

/** The recorders of a run; planning is on unless the run options turn it off. */
export function runRecorders(
  storage: Pick<AuditTrailStoragePort, "appendAuditEvent">,
  workspaceId: string,
  recordAuthorInput: RecordAuthorInput,
  applicationPlan: boolean | undefined,
  tracer?: RunPhaseTracer,
): RunRecorders {
  return {
    recordAuthorInput,
    ...(tracer === undefined ? {} : { tracer }),
    ...(applicationPlan === false
      ? {}
      : {
          recordApplicationPlan: (runId: string, state: ApplicationPlanState) =>
            recordRunApplicationPlan(storage, workspaceId, runId, state),
        }),
  };
}

/** The plan step for a run's provider agents, or `undefined` when the run does not plan. */
export function recordedApplicationPlanner(
  recorders: RunRecorders | undefined,
  deps: Omit<ProviderApplicationPlannerDependencies, "record" | "userError">,
): ApplicationPlanner | undefined {
  if (recorders?.recordApplicationPlan === undefined) return undefined;
  const { tracer } = recorders;
  return createProviderApplicationPlanner({
    ...deps,
    userError: (message) => new CliUserError(message),
    record: recorders.recordApplicationPlan,
    recordCallEvidence: recorders.recordCallEvidence,
    ...(recorders.preferredEvidence === undefined
      ? {}
      : { preferredEvidence: recorders.preferredEvidence }),
    ...(recorders.criticMapEvidence === undefined
      ? {}
      : { criticMapEvidence: recorders.criticMapEvidence }),
    ...(recorders.cvSelection === undefined ? {} : { cvSelection: recorders.cvSelection }),
    ...(tracer === undefined
      ? {}
      : {
          recordCostForecast: (forecast: RunCostForecast) =>
            tracer.startSpan("run_phase", runCostForecastAttributes(forecast)).end("ok"),
        }),
  });
}

/** The critic's run-scoped dependencies from the run recorders: the map's grade and its use. */
export function criticRecorderDependencies(
  recorders: RunRecorders | undefined,
): Pick<
  ProviderCriticAgentDependencies,
  "evidenceGrade" | "mapEvidence" | "recordCallEvidence" | "ledgerEntries" | "restoreCvSelection"
> {
  return {
    recordCallEvidence: recorders?.recordCallEvidence,
    ...(recorders?.cvSelection === undefined
      ? {}
      : {
          restoreCvSelection: recorders.cvSelection.restore,
          ledgerEntries: recorders.cvSelection.ledgerEntries,
        }),
    ...(recorders?.evidenceGrade === undefined ? {} : { evidenceGrade: recorders.evidenceGrade }),
    ...(recorders?.criticMapEvidence === undefined
      ? {}
      : { mapEvidence: recorders.criticMapEvidence }),
  };
}

/** Append the `run.application-plan` audit event; each completed call of the plan step appends one. */
export async function recordRunApplicationPlan(
  storage: Pick<AuditTrailStoragePort, "appendAuditEvent">,
  workspaceId: string,
  runId: string,
  state: ApplicationPlanState,
): Promise<void> {
  await storage.appendAuditEvent({
    id: `application-plan:${runId}:${randomUUID()}`,
    workspaceId,
    eventType: applicationPlanEventType,
    entityType: "run",
    entityId: runId,
    payload: JSON.parse(JSON.stringify(state)) as JsonValue,
    createdAt: new Date().toISOString(),
  });
}

/** The recorded plan view, or `undefined` when the payload does not have the recorded shape. */
export function parseRunApplicationPlanPayload(payload: unknown): RunApplicationPlan | undefined {
  const parsed = applicationPlanStateSchema.safeParse(payload);
  if (!parsed.success) return undefined;
  return {
    plan: guidingApplicationPlan(parsed.data),
    review: parsed.data.review,
    revised: parsed.data.revisedPlan !== null,
  };
}
