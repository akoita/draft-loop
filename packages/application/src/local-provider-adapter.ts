import type { ModelSelection } from "@draft-loop/domain";
import {
  AnthropicAdapter,
  AnthropicClaudeUserSessionAdapter,
  type AnthropicClient,
  type AnthropicRefusalFallback,
  createDeepInfraGLMAdapter,
  createDeepInfraGLMClient,
  createGoogleGeminiAdapter,
  createGoogleGeminiClient,
  createMistralAdapter,
  createMistralClient,
  type DeepInfraGLMClient,
  deepInfraGLMModelId,
  type GoogleGeminiClient,
  googleGeminiCompany,
  isGoogleGemini4ModelId,
  isGoogleGeminiSupportedModelId,
  isMistralSupportedModelId,
  type JsonObject,
  type LocalClient,
  LocalModelAdapter,
  type MistralClient,
  type ModelPricing,
  type ModelRequest,
  type ModelResponse,
  mistralCompany,
  OpenAIAdapter,
  type OpenAIClient,
  OpenAICodexUserSessionAdapter,
  ProviderAdapterError,
  type RetryOptions,
  type UserSessionProcessRunner,
} from "@draft-loop/providers";
import OpenAI from "openai";
import { createAnthropicSdkClient } from "./anthropic-sdk-client.js";
import { developmentProviderRetry } from "./development-provider-retry.js";
import type { ProviderCredentialResolver } from "./glm-provider-routing.js";
import type { ModelCallMeter } from "./model-call-meter.js";
import { catalogModelPricing } from "./provider-model-pricing.js";

export type { ProviderCredentialResolver } from "./glm-provider-routing.js";

/** Concrete local driver shared by CLI and the native desktop host. */
/**
 * Builds the whole Anthropic route instead of an API-key client, as the hosted model gateway does
 * with Claude on Vertex AI. No Claude API key is read here; the route resolves what it needs.
 */
export type AnthropicRouteFactory = (options: {
  readonly configuredModel: ModelSelection;
  readonly pricing?: ModelPricing;
  readonly retry?: RetryOptions;
}) => {
  readonly execute: (request: ModelRequest<JsonObject>) => Promise<ModelResponse<JsonObject>>;
};

export interface ProviderClientFactories {
  readonly anthropic?: (apiKey: string) => AnthropicClient;
  /** Replaces the API-key route for Anthropic models; the desktop and the CLI leave it unset. */
  readonly anthropicRoute?: AnthropicRouteFactory;
  /**
   * Not a factory: the deployment's Claude refusal fallback for one call on the API-key route
   * (#3275), or undefined when that call's model has none. The desktop and the CLI leave it unset.
   */
  readonly anthropicRefusalFallback?: (
    model: ModelSelection,
  ) => AnthropicRefusalFallback | undefined;
  readonly openai?: (apiKey: string) => OpenAIClient;
  readonly deepinfra?: (apiKey: string) => DeepInfraGLMClient;
  readonly google?: (apiKey: string) => GoogleGeminiClient;
  readonly mistral?: (apiKey: string) => MistralClient;
  /**
   * Builds the local transport. Receives the workspace's configured endpoint,
   * or `undefined` when the workspace leaves the adapter default in place.
   */
  readonly local?: (endpoint: string | undefined) => LocalClient;
  /**
   * Not a factory: the host's meter for the extraction calls, such as the worker's usage log
   * (#2806). The desktop and the CLI leave it unset.
   */
  readonly meter?: ModelCallMeter;
}

export interface ProviderUserSessionRunners {
  readonly anthropic?: UserSessionProcessRunner;
  readonly openai?: UserSessionProcessRunner;
}

export type { AnthropicClient, LocalClient, OpenAIClient };

type ProviderAuthModeConfiguration = Readonly<
  Record<"anthropic" | "openai", "api-key" | "user-session">
>;

/** Resolve the literal transport company; model lineage remains a separate concern. */
function providerId(
  model: ModelSelection,
): "anthropic" | "openai" | "local" | "deepinfra" | "google" | "mistral" {
  if (model.company === mistralCompany) {
    if (isMistralSupportedModelId(model.modelId)) return "mistral";
    throw new ProviderAdapterError(
      "mistral",
      "invalid-request",
      "The configured Mistral model is unsupported.",
      { retryable: false },
    );
  }
  if (model.company === googleGeminiCompany) {
    if (isGoogleGeminiSupportedModelId(model.modelId)) return "google";
    throw new ProviderAdapterError(
      "google",
      "invalid-request",
      "The configured Google model is unsupported.",
      { retryable: false },
    );
  }
  if (model.company === "zai") {
    if (model.modelId === deepInfraGLMModelId) return "deepinfra";
    throw new ProviderAdapterError(
      "deepinfra",
      "invalid-request",
      "The configured Z.ai model is unsupported.",
      { retryable: false },
    );
  }
  const { company } = model;
  if (company === "anthropic") return "anthropic";
  if (company === "openai") return "openai";
  if (company === "local") return "local";
  throw new ProviderAdapterError(
    "anthropic",
    "invalid-request",
    "The workspace provider configuration is unsupported.",
    { retryable: false },
  );
}

export async function createProviderAdapter(
  config: { readonly localEndpoint?: string; readonly retry?: RetryOptions },
  model: ModelSelection,
  allowProviderData: boolean,
  resolveCredential: ProviderCredentialResolver,
  providerClientFactories?: ProviderClientFactories,
  providerAuthModeConfiguration: ProviderAuthModeConfiguration = {
    anthropic: "api-key",
    openai: "api-key",
  },
  userSessionRunners?: ProviderUserSessionRunners,
  userSessionTimeoutMs?: number,
  localClaudeCategoryCaptureParent?: string,
) {
  const provider = providerId(model);
  if (!allowProviderData) {
    throw new ProviderAdapterError(
      provider,
      "policy",
      "Provider transmission is not approved for this request.",
      { retryable: false },
    );
  }
  if (provider === "local") {
    const client: LocalClient =
      providerClientFactories?.local?.(config.localEndpoint) ??
      (config.localEndpoint === undefined ? {} : { endpoint: config.localEndpoint });
    return new LocalModelAdapter<JsonObject, JsonObject>(client, {
      configuredModel: model,
      ...(config.retry === undefined ? {} : { retry: config.retry }),
    });
  }
  if (provider === "deepinfra") {
    const apiKey = await resolveCredential("deepinfra");
    if (apiKey === undefined || apiKey.trim() === "") {
      throw new ProviderAdapterError(
        provider,
        "authentication",
        "The DeepInfra API credential is not configured.",
        { retryable: false },
      );
    }
    const client = providerClientFactories?.deepinfra?.(apiKey) ?? createDeepInfraGLMClient(apiKey);
    return createDeepInfraGLMAdapter<JsonObject, JsonObject>(client, {
      configuredModel: model,
      retry: config.retry ?? developmentProviderRetry,
      pricing: {
        inputUsdPerMillionTokens: 0.15,
        outputUsdPerMillionTokens: 0.5,
        cachedInputUsdPerMillionTokens: 0.03,
      },
    });
  }
  if (provider === "google") {
    const apiKey = await resolveCredential("google");
    if (apiKey === undefined || apiKey.trim() === "") {
      throw new ProviderAdapterError(
        provider,
        "authentication",
        "The Gemini API credential is not configured.",
        { retryable: false },
      );
    }
    const client = providerClientFactories?.google?.(apiKey) ?? createGoogleGeminiClient(apiKey);
    return createGoogleGeminiAdapter<JsonObject, JsonObject>(client, {
      configuredModel: model,
      retry: config.retry ?? developmentProviderRetry,
      // Gemini 4 is priced from the catalog. For the Flash models: Google's paid-tier list prices
      // through 2026-12-31; they double from 2027-01-01.
      pricing: (isGoogleGemini4ModelId(model.modelId) ? catalogModelPricing(model) : undefined) ?? {
        inputUsdPerMillionTokens: 0.75,
        outputUsdPerMillionTokens: 3.75,
        cachedInputUsdPerMillionTokens: 0.075,
      },
    });
  }
  const pricing = catalogModelPricing(model);
  const pricingOption = pricing === undefined ? {} : { pricing };
  if (provider === "mistral") {
    const apiKey = await resolveCredential("mistral");
    if (apiKey === undefined || apiKey.trim() === "") {
      throw new ProviderAdapterError(
        provider,
        "authentication",
        "The Mistral API credential is not configured.",
        { retryable: false },
      );
    }
    const client = providerClientFactories?.mistral?.(apiKey) ?? createMistralClient(apiKey);
    return createMistralAdapter<JsonObject, JsonObject>(client, {
      configuredModel: model,
      retry: config.retry ?? developmentProviderRetry,
      ...pricingOption,
    });
  }
  if (provider === "anthropic") {
    if (providerAuthModeConfiguration.anthropic === "user-session") {
      return new AnthropicClaudeUserSessionAdapter<JsonObject, JsonObject>({
        configuredModel: model,
        ...(userSessionRunners?.anthropic === undefined
          ? {}
          : { runner: userSessionRunners.anthropic }),
        ...(userSessionTimeoutMs === undefined ? {} : { timeoutMs: userSessionTimeoutMs }),
        ...(localClaudeCategoryCaptureParent === undefined
          ? {}
          : { localClaudeCategoryCaptureParent }),
      });
    }
    if (providerClientFactories?.anthropicRoute !== undefined) {
      return providerClientFactories.anthropicRoute({
        configuredModel: model,
        ...(config.retry === undefined ? {} : { retry: config.retry }),
        ...pricingOption,
      });
    }
    const apiKey = await resolveCredential("anthropic");
    if (apiKey === undefined || apiKey.trim() === "") {
      throw new ProviderAdapterError(
        provider,
        "authentication",
        "The provider credential is not configured.",
        { retryable: false },
      );
    }
    const client = providerClientFactories?.anthropic?.(apiKey) ?? createAnthropicSdkClient(apiKey);
    const refusalFallback = providerClientFactories?.anthropicRefusalFallback?.(model);
    return new AnthropicAdapter<JsonObject, JsonObject>(client, {
      configuredModel: model,
      ...(config.retry === undefined ? {} : { retry: config.retry }),
      ...pricingOption,
      ...(refusalFallback === undefined ? {} : { refusalFallback }),
    });
  }
  if (providerAuthModeConfiguration.openai === "user-session") {
    return new OpenAICodexUserSessionAdapter<JsonObject, JsonObject>({
      configuredModel: model,
      ...(userSessionRunners?.openai === undefined ? {} : { runner: userSessionRunners.openai }),
      ...(userSessionTimeoutMs === undefined ? {} : { timeoutMs: userSessionTimeoutMs }),
    });
  }
  const apiKey = await resolveCredential("openai");
  if (apiKey === undefined || apiKey.trim() === "") {
    throw new ProviderAdapterError(
      provider,
      "authentication",
      "The provider credential is not configured.",
      { retryable: false },
    );
  }
  const client = providerClientFactories?.openai?.(apiKey) ?? new OpenAI({ apiKey, maxRetries: 0 });
  return new OpenAIAdapter<JsonObject, JsonObject>(client, {
    configuredModel: model,
    retry: { ...config.retry, maxRetries: config.retry?.maxRetries ?? 0 },
    ...pricingOption,
  });
}
