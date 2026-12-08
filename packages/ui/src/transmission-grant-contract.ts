/**
 * Whether the person already agreed to send their documents to a model company (#3599). The
 * simple path rebuilds the Career profile on its own only for a company the current grant names;
 * the host reads the grant, and only the companies' names cross the bridge.
 */

export interface TransmissionGrantInput {
  readonly workspaceId: string;
}

export interface TransmissionGrantResult {
  /** The companies the current grant names; empty when none was given or it was withdrawn. */
  readonly providers: readonly string[];
}

const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const providerPattern = /^[a-z][a-z0-9-]{0,31}$/u;

function record(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : undefined;
}

export function validateTransmissionGrantInput(value: unknown): TransmissionGrantInput | undefined {
  const raw = record(value);
  if (raw === undefined || Object.keys(raw).some((key) => key !== "workspaceId")) return undefined;
  const { workspaceId } = raw;
  return typeof workspaceId === "string" && identifierPattern.test(workspaceId)
    ? { workspaceId }
    : undefined;
}

export function normalizeTransmissionGrantResult(
  value: unknown,
): TransmissionGrantResult | undefined {
  const raw = record(value);
  if (raw === undefined || !Array.isArray(raw.providers) || raw.providers.length > 8)
    return undefined;
  const providers = raw.providers.filter(
    (provider): provider is string =>
      typeof provider === "string" && providerPattern.test(provider),
  );
  return providers.length === raw.providers.length ? { providers } : undefined;
}
