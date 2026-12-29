import type { ModelCompany } from "@draft-loop/domain";
import {
  type ContextSnapshot,
  createContextSnapshot,
  type ModelConfigurationInput,
  type ModelSelection,
} from "@draft-loop/domain";
import type { ModelProfile } from "@draft-loop/domain/model-profile";
import type {
  DraftContinuationOffer,
  ResumeOptions,
  RunBudget,
  RunTracer,
} from "@draft-loop/orchestrator";
import { modelProfileSchema } from "@draft-loop/schemas/model-profile";
import {
  type SubmittedCv,
  type SubmittedCvLocation,
  submittedCvBudget,
} from "./assistant-cv/submitted-cv.js";
import type { RunCriticFallback } from "./critic-fallback.js";
import { isGoogleGemini4AuthorProfile } from "./gemini-4-profiles.js";
import { isGoogleGeminiAuthorProfile } from "./gemini-development-profile.js";
import { isDeepInfraGLMAuthorProfile } from "./glm-development-profile.js";
import type {
  CandidateProfileSelection,
  ModelProfileReferences,
  OpportunityBriefSelection,
  ResumeRunCommand,
  StartRunCommand,
} from "./index.js";
import type {
  ProviderClientFactories,
  ProviderCredentialResolver,
  ProviderUserSessionRunners,
} from "./local-provider-adapter.js";
import { isMistralAuthorProfile } from "./mistral-development-profile.js";
import { applyModelProfileEffort } from "./model-profile-efforts.js";
import { currentModelProfileReferences } from "./model-profile-supersession.js";
import type { ModelProfileRegistry } from "./model-profiles.js";
import { defaultModelProfileRegistry } from "./model-profiles.js";
import { requirementsSourcePreflightLine } from "./run-requirements-source.js";

export type RunProviderAuthMode = "api-key" | "user-session";
export type RunProviderAuthModeConfiguration = Readonly<
  Record<"anthropic" | "openai", RunProviderAuthMode>
>;

/** Options shared by begin, start, and resume; profile references are start-only. */
export interface RunOptions {
  readonly runId?: string;
  /** The application the run belongs to; omitted means the workspace's default application. */
  readonly applicationId?: string;
  /** The assistant's CV the run reviews instead of writing one (#4385); start-only. */
  readonly submittedCv?: SubmittedCv;
  readonly allowProviderData?: boolean;
  readonly opportunityBrief?: OpportunityBriefSelection;
  readonly candidateProfile?: CandidateProfileSelection;
  readonly modelProfiles?: ModelProfileReferences;
  readonly modelProfileRegistry?: ModelProfileRegistry;
  readonly writingPolicyOverrideChecksum?: string;
  readonly resolveCredential?: ProviderCredentialResolver;
  readonly providerClientFactories?: ProviderClientFactories;
  readonly providerAuthMode?: RunProviderAuthMode;
  readonly providerAuthModeConfiguration?: RunProviderAuthModeConfiguration;
  readonly userSessionRunners?: ProviderUserSessionRunners;
  readonly userSessionTimeoutMs?: number;
  readonly signal?: AbortSignal;
  /**
   * Plan the application before the first draft (#1304). On unless `false`; tests
   * that script provider calls turn it off.
   */
  readonly applicationPlan?: boolean;
  /** Receives the run's content-free spans (#2686); absent records none. */
  readonly tracer?: RunTracer;
  /** The deployment's fallback critic (#3131); absent keeps the configured critic only. */
  readonly criticFallback?: RunCriticFallback;
  /** The extra a resumed run may use once to reach its first draft (#4139); absent gives none. */
  readonly draftContinuation?: DraftContinuationOffer;
}

export type BeginStartRunOptions = Omit<RunOptions, "signal" | "writingPolicyOverrideChecksum">;
export type ResumeRunOptions = Omit<
  RunOptions,
  | "opportunityBrief"
  | "candidateProfile"
  | "submittedCv"
  | "modelProfiles"
  | "modelProfileRegistry"
  | "writingPolicyOverrideChecksum"
>;

/** Keep command projection beside the extracted run option contract. */
export function projectStartRunOptions(
  command: StartRunCommand,
  providerOptions: Omit<
    BeginStartRunOptions,
    | "runId"
    | "allowProviderData"
    | "opportunityBrief"
    | "candidateProfile"
    | "modelProfiles"
    | "writingPolicyOverrideChecksum"
    | "applicationId"
  >,
): BeginStartRunOptions {
  return {
    ...(command.runId === undefined ? {} : { runId: command.runId }),
    ...(command.applicationId === undefined ? {} : { applicationId: command.applicationId }),
    ...(command.submittedCv === undefined ? {} : { submittedCv: command.submittedCv }),
    ...(command.allowProviderData === undefined
      ? {}
      : { allowProviderData: command.allowProviderData }),
    ...(command.modelProfiles === undefined ? {} : { modelProfiles: command.modelProfiles }),
    ...(command.opportunityBrief === undefined
      ? {}
      : { opportunityBrief: command.opportunityBrief }),
    ...(command.candidateProfile === undefined
      ? {}
      : { candidateProfile: command.candidateProfile }),
    ...(command.writingPolicyOverrideChecksum === undefined
      ? {}
      : { writingPolicyOverrideChecksum: command.writingPolicyOverrideChecksum }),
    ...providerOptions,
  };
}

export function projectResumeRunOptions(
  command: ResumeRunCommand,
  providerOptions: Omit<
    ResumeRunOptions,
    "runId" | "allowProviderData" | "signal" | "tracer" | "criticFallback" | "draftContinuation"
  >,
): ResumeRunOptions {
  return {
    ...(command.runId === undefined ? {} : { runId: command.runId }),
    ...(command.allowProviderData === undefined
      ? {}
      : { allowProviderData: command.allowProviderData }),
    ...(command.signal === undefined ? {} : { signal: command.signal }),
    ...(command.tracer === undefined ? {} : { tracer: command.tracer }),
    ...(command.criticFallback === undefined ? {} : { criticFallback: command.criticFallback }),
    ...(command.draftContinuation === undefined
      ? {}
      : { draftContinuation: command.draftContinuation }),
    ...providerOptions,
  };
}

/** What the engine's resume takes from the options of a resumed run. */
export async function engineResumeOptions(
  options: Pick<ResumeRunOptions, "signal" | "draftContinuation">,
  context: ContextSnapshot,
  workspaceBudget: RunBudget,
  run: Omit<SubmittedCvLocation, "workspaceId">,
): Promise<ResumeOptions> {
  const { signal, draftContinuation } = options;
  const budget = await submittedCvBudget(
    { ...run, workspaceId: context.workspaceId },
    workspaceBudget,
  );
  return {
    context,
    budget,
    ...(signal === undefined ? {} : { signal }),
    ...(draftContinuation === undefined ? {} : { draftContinuation }),
  };
}

export class RunModelProfileError extends Error {
  constructor() {
    super("The selected model profiles are invalid or unsupported for the configured route.");
    this.name = "RunModelProfileError";
  }
}

export interface ResolvedRunModelProfiles {
  readonly author: ModelProfile;
  readonly critic: ModelProfile;
}

/** The largest output budget the provider adapters accept; a profile also stays within its model. */
const maximumProfileOutputTokens = 128_000;
/** The Claude CLI session's own output cap, below the API's. */
const maximumUserSessionOutputTokens = 32_768;
const verifiedSonnet45ModelIds = new Set(["claude-sonnet-4-5", "claude-sonnet-4-5-20250929"]);

export function validateProfileRoute(
  profile: ModelProfile,
  authModes: RunProviderAuthModeConfiguration,
): void {
  if (
    profile.runtime.maxOutputTokens > maximumProfileOutputTokens ||
    profile.runtime.maxOutputTokens > profile.knownLimits.maxOutputTokens
  ) {
    throw new RunModelProfileError();
  }
  if (profile.provider === "zai") {
    if (!isDeepInfraGLMAuthorProfile(profile)) throw new RunModelProfileError();
    return;
  }
  if (profile.provider === "google") {
    if (!isGoogleGeminiAuthorProfile(profile) && !isGoogleGemini4AuthorProfile(profile)) {
      throw new RunModelProfileError();
    }
    return;
  }
  if (profile.provider === "mistral") {
    if (!isMistralAuthorProfile(profile)) throw new RunModelProfileError();
    return;
  }
  if (profile.provider !== "anthropic" && profile.provider !== "openai") {
    throw new RunModelProfileError();
  }
  if (profile.provider === "openai" && profile.runtime.thinking.mode !== "provider-default") {
    throw new RunModelProfileError();
  }
  if (
    profile.provider === "anthropic" &&
    profile.runtime.thinking.mode === "budgeted" &&
    (profile.runtime.thinking.maxTokens < 1024 ||
      profile.runtime.thinking.maxTokens >= profile.runtime.maxOutputTokens)
  ) {
    throw new RunModelProfileError();
  }
  if (profile.provider === "openai" && authModes.openai === "user-session") {
    throw new RunModelProfileError();
  }
  if (profile.provider === "anthropic" && authModes.anthropic === "user-session") {
    if (profile.runtime.maxOutputTokens > maximumUserSessionOutputTokens) {
      throw new RunModelProfileError();
    }
    const verifiedSonnet45 = verifiedSonnet45ModelIds.has(profile.modelId);
    if (
      (profile.runtime.thinking.mode !== "provider-default" && !verifiedSonnet45) ||
      (verifiedSonnet45 && profile.runtime.effort !== "provider-default")
    ) {
      throw new RunModelProfileError();
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveOneProfile(
  reference: unknown,
  role: "author" | "critic",
  registry: ModelProfileRegistry,
): ModelProfile {
  if (
    !isRecord(reference) ||
    Object.keys(reference).some((key) => key !== "id" && key !== "version" && key !== "effort") ||
    typeof reference.id !== "string" ||
    !Number.isSafeInteger(reference.version) ||
    (reference.version as number) <= 0
  ) {
    throw new RunModelProfileError();
  }

  try {
    const parsed = modelProfileSchema.safeParse(
      registry.resolve(reference.id, reference.version as number, role),
    );
    if (
      !parsed.success ||
      parsed.data.id !== reference.id ||
      parsed.data.version !== reference.version ||
      !parsed.data.roles.includes(role)
    ) {
      throw new RunModelProfileError();
    }
    const chosen = applyModelProfileEffort(parsed.data, reference.effort);
    if (chosen === undefined) throw new RunModelProfileError();
    return chosen;
  } catch {
    throw new RunModelProfileError();
  }
}

/** Resolve once and reject profiles the selected provider/auth route cannot honor. */
export function resolveRunModelProfiles(
  references: unknown,
  registry: ModelProfileRegistry,
  authModes: RunProviderAuthModeConfiguration,
): ResolvedRunModelProfiles {
  if (
    !isRecord(references) ||
    Object.keys(references).some((key) => key !== "author" && key !== "critic")
  ) {
    throw new RunModelProfileError();
  }

  const resolved = {
    author: resolveOneProfile(references.author, "author", registry),
    critic: resolveOneProfile(references.critic, "critic", registry),
  };
  validateProfileRoute(resolved.author, authModes);
  validateProfileRoute(resolved.critic, authModes);
  return resolved;
}

export function resolveRequestedRunModelProfiles(
  references: unknown,
  registry: ModelProfileRegistry | undefined,
  authModes: RunProviderAuthModeConfiguration,
): ResolvedRunModelProfiles | undefined {
  if (references === undefined) return undefined;
  // A new run never starts on a superseded version, whichever saved pair named it (#3017).
  const current = isModelProfileReferences(references)
    ? currentModelProfileReferences(references)
    : references;
  return resolveRunModelProfiles(current, registry ?? defaultModelProfileRegistry, authModes);
}

function isModelProfileReferences(value: unknown): value is ModelProfileReferences {
  if (!isRecord(value)) return false;
  return [value.author, value.critic].every(
    (reference) =>
      isRecord(reference) &&
      typeof reference.id === "string" &&
      typeof reference.version === "number",
  );
}

function bindSelection(selection: ModelSelection, profile: ModelProfile): ModelSelection {
  const sameIdentity =
    selection.company === profile.provider && selection.modelId === profile.modelId;
  const { lineage, ...withoutLineage } = selection;
  return {
    ...withoutLineage,
    company: profile.provider,
    modelId: profile.modelId,
    ...(sameIdentity && lineage !== undefined ? { lineage } : {}),
    profile,
  };
}

/** Build a detached context snapshot without changing the workspace pairing. */
export function bindRunModelProfiles(
  context: ContextSnapshot,
  profiles: ResolvedRunModelProfiles,
): ContextSnapshot {
  const configuration: ModelConfigurationInput = {
    ...context.modelConfiguration,
    author: bindSelection(context.modelConfiguration.author, profiles.author),
    critic: bindSelection(context.modelConfiguration.critic, profiles.critic),
  };
  return createContextSnapshot({ ...context, modelConfiguration: configuration });
}

/** Recheck the saved route against current auth settings without consulting a registry. */
export function validateRecordedRunProfileRoute(
  context: ContextSnapshot,
  authModes: RunProviderAuthModeConfiguration,
): void {
  const authorSelection = context.modelConfiguration.author;
  const criticSelection = context.modelConfiguration.critic;
  const authorProfile = authorSelection.profile;
  const criticProfile = criticSelection.profile;
  if (authorProfile === undefined && criticProfile === undefined) return;
  if (authorProfile === undefined || criticProfile === undefined) {
    throw new RunModelProfileError();
  }

  for (const [selection, profile, role] of [
    [authorSelection, authorProfile, "author"],
    [criticSelection, criticProfile, "critic"],
  ] as const) {
    const parsed = modelProfileSchema.safeParse(profile);
    if (
      !parsed.success ||
      parsed.data.provider !== selection.company ||
      parsed.data.modelId !== selection.modelId ||
      !parsed.data.roles.includes(role)
    ) {
      throw new RunModelProfileError();
    }
    validateProfileRoute(parsed.data, authModes);
  }
}

export function runModelIdentity(
  configured: { readonly company: ModelCompany; readonly modelId: string },
  selection: ModelSelection,
): { readonly company: string; readonly modelId: string } {
  return selection.profile === undefined
    ? configured
    : { company: selection.company, modelId: selection.modelId };
}

export function runProviderPairingSummary(
  configured: {
    readonly author: { readonly company: string; readonly modelId: string };
    readonly critic: { readonly company: string; readonly modelId: string };
  },
  context?: ContextSnapshot,
): string {
  const author =
    context === undefined
      ? configured.author
      : runModelIdentity(configured.author, context.modelConfiguration.author);
  const critic =
    context === undefined
      ? configured.critic
      : runModelIdentity(configured.critic, context.modelConfiguration.critic);
  return `Provider pairing: author ${author.company}/${author.modelId}; critic ${critic.company}/${critic.modelId}`;
}

export function writeRunPreflight(
  config: {
    readonly authorCompany: string;
    readonly authorModel: string;
    readonly criticCompany: string;
    readonly criticModel: string;
    readonly fixtureMode: boolean;
  },
  write: (line: string) => void,
  runBudget: RunBudget,
  context?: ContextSnapshot,
): void {
  write(
    runProviderPairingSummary(
      {
        author: { company: config.authorCompany, modelId: config.authorModel },
        critic: { company: config.criticCompany, modelId: config.criticModel },
      },
      context,
    ),
  );
  if (context !== undefined) write(requirementsSourcePreflightLine(context));
  write(
    `Budget: maxRounds=${runBudget.maxRounds}${runBudget.maxCostUsd === undefined ? "" : `, maxCostUsd=${runBudget.maxCostUsd}`}${runBudget.maxDurationMs === undefined ? "" : `, maxDurationMs=${runBudget.maxDurationMs}`}`,
  );
  write(
    `Provider transmission: ${config.fixtureMode ? "disabled (offline fixture mode)" : "enabled only with --allow-provider-data"}`,
  );
}

export function criticOutputBudget(selection: ModelSelection): number {
  return selection.profile?.runtime.maxOutputTokens ?? 16_384;
}
