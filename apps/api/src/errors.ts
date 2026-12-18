import {
  CliUserError,
  ExportRenderingQaError,
  HostedKnowledgeIntakeError,
  type HostedKnowledgeIntakeErrorCode,
  opportunityBriefNotFoundErrorMessage,
  opportunityBriefVersionStaleErrorMessage,
  RunActionError,
  type RunActionErrorCode,
  RunHistoryNotReadyError,
  RunModelProfileError,
  WorkspaceNotFoundError,
} from "@draft-loop/application";
import { WorkJournalError, type WorkJournalErrorCode } from "@draft-loop/application/work-journal";
import { RunTransitionError } from "@draft-loop/orchestrator";
import {
  CandidateRecordAccessError,
  type CandidateRecordAccessErrorCode,
} from "@draft-loop/storage/candidate-records";
import { ConsentLedgerError } from "@draft-loop/storage/consent-ledger";
import {
  ContentScreeningStoreError,
  type ContentScreeningStoreErrorCode,
} from "@draft-loop/storage/content-screening";
import { RecordArchiveError } from "@draft-loop/storage/record-archive";
import {
  TenantDirectoryError,
  type TenantDirectoryErrorCode,
} from "@draft-loop/storage/tenant-directory";
import { WorkJournalStoreError } from "@draft-loop/storage/work-journal-notes";
import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import { z } from "zod";

import {
  MaterialQuarantinedError,
  MaterialUnscreenedError,
  quarantinedMaterialSchema,
  unscreenedMaterialSchema,
} from "./content-screening-views.js";
import { EntitlementRefusedError, entitlementRefusalStatus } from "./entitlement-gate.js";
import { IdempotencyConflictError, IdempotencyInProgressError } from "./idempotency.js";
import { profileRefusal } from "./profile-errors.js";

/**
 * The one error shape every route answers with. It names what went wrong and never echoes the
 * request: bodies can hold candidate material, and headers can hold the owner's token.
 */
export const apiErrorSchema = z
  .object({
    error: z.object({
      code: z.string(),
      message: z.string(),
      issues: z
        .array(z.object({ path: z.string(), message: z.string() }))
        .optional()
        .describe("Which fields failed validation, by path; values are never repeated."),
      quarantined: z
        .array(quarantinedMaterialSchema)
        .optional()
        .describe(
          "With material_quarantined, the stored screening results that hold the request; each resultId is what a release names.",
        ),
      unscreened: z
        .array(unscreenedMaterialSchema)
        .optional()
        .describe(
          "With material_unscreened, the material that has no stored screening result, by ids only.",
        ),
      role: z
        .enum(["author", "critic"])
        .optional()
        .describe(
          "With model_tier_unknown and model_tier_not_in_plan, the model role the refusal is about.",
        ),
      tier: z
        .string()
        .optional()
        .describe("With model_tier_not_in_plan, the tier the plan does not include."),
      cap: z
        .enum(["concurrent", "per_day"])
        .optional()
        .describe("With run_cap_reached, which of the plan's run caps is reached."),
      limit: z
        .union([z.number().int(), z.enum(["seats", "candidateRecords"])])
        .optional()
        .describe(
          "With run_cap_reached, the plan's cap as a number. With plan_limit_reached, which limit is reached: seats or candidateRecords.",
        ),
      value: z
        .number()
        .int()
        .optional()
        .describe("With plan_limit_reached, the plan's limit for the item named by limit."),
      estimate: z
        .number()
        .int()
        .optional()
        .describe("With credits_insufficient, the most credits the run can need."),
      remaining: z
        .number()
        .int()
        .optional()
        .describe("With credits_insufficient, the credits the organisation has left."),
      params: z
        .record(z.string(), z.union([z.string(), z.number()]))
        .optional()
        .describe(
          "Names and numbers the code's text needs, such as the resource not_found is about, so a screen can word the refusal in its own language. Never content.",
        ),
    }),
  })
  .meta({ id: "ApiError" });

export type ApiError = z.infer<typeof apiErrorSchema>;

/** A refusal; `params` carries the names and numbers a screen needs to word it itself (#2323). */
export function apiError(
  code: string,
  message: string,
  params?: Readonly<Record<string, string | number>>,
): ApiError {
  return { error: { code, message, ...(params === undefined ? {} : { params: { ...params } }) } };
}

/** The run was saved but not queued; a retry with the same Idempotency-Key queues it. */
export class RunQueueUnavailableError extends Error {
  constructor(options?: ErrorOptions) {
    super(
      "The run was saved but could not be queued. Retry with the same Idempotency-Key.",
      options,
    );
    this.name = "RunQueueUnavailableError";
  }
}

/** Which consent a refused request lacked; each is the API's error code. */
export type ConsentRequiredCode = "storage_consent_required" | "transmission_consent_required";

const consentRequiredMessages: Readonly<Record<ConsentRequiredCode, string>> = {
  storage_consent_required:
    "The candidate record has no current material storage consent; record one before uploading.",
  transmission_consent_required:
    "The candidate record's current provider transmission consent does not name every provider " +
    "the workspace's models use; record one that does before running.",
};

/** A request refused because the candidate record's current consent does not cover it (D7). */
export class ConsentRequiredError extends Error {
  readonly code: ConsentRequiredCode;

  constructor(code: ConsentRequiredCode) {
    super(consentRequiredMessages[code]);
    this.name = "ConsentRequiredError";
    this.code = code;
  }
}

/** Intake's refusals by HTTP status; the codes are the API's error codes too. */
const intakeStatus: Readonly<Record<HostedKnowledgeIntakeErrorCode, number>> = {
  knowledge_base_not_found: 404,
  source_empty: 400,
  source_file_unavailable: 409,
  source_not_found: 404,
  source_too_large: 413,
  unsupported_media_type: 415,
};

/** Refused run actions by HTTP status; the codes are the API's error codes too. */
const runActionStatus: Readonly<Record<RunActionErrorCode, number>> = {
  run_not_found: 404,
  review_closed: 409,
  review_target_not_found: 404,
  export_not_found: 404,
  export_integrity: 409,
};

/** The screening store's refusals by HTTP status; the codes are the API's error codes too. */
const contentScreeningStatus: Readonly<Record<ContentScreeningStoreErrorCode, number>> = {
  invalid_input: 400,
  subject_not_found: 404,
  result_not_found: 404,
  result_superseded: 409,
  not_releasable: 409,
};

/** The tenant directory's refusals by HTTP status; the codes are the API's error codes too. */
const tenantDirectoryStatus: Readonly<Record<TenantDirectoryErrorCode, number>> = {
  invalid_input: 400,
  organisation_exists: 409,
  organisation_not_found: 404,
  member_exists: 409,
  member_limit_reached: 409,
  member_not_found: 404,
  last_owner: 409,
  forbidden: 403,
};

/** Record access's refusals by HTTP status; the codes are the API's error codes too. */
const recordAccessStatus: Readonly<Record<CandidateRecordAccessErrorCode, number>> = {
  invalid_input: 400,
  member_not_found: 404,
};

/** The work journal's refusals by HTTP status; the codes are the API's error codes too. */
const workJournalStatus: Readonly<Record<WorkJournalErrorCode, number>> = {
  invalid_note: 422,
  secret_like_content: 422,
  link_not_https: 422,
  metric_without_how_measured: 422,
  amend_not_pending: 409,
  outcome_without_proof: 422,
  internal_identifier: 422,
  not_consented: 403,
  outcome_not_accepted: 403,
  rate_limited: 429,
  note_not_found: 404,
  note_not_pending: 409,
  note_quarantined: 409,
  approval_unavailable: 503,
  kinds_differ: 409,
  invalid_card: 422,
  contributor_identity: 422,
  private_card_with_links: 422,
};

export function sendNotFound(_request: FastifyRequest, reply: FastifyReply): void {
  void reply.code(404).send(apiError("not_found", "No such route.", { resource: "route" }));
}

export function sendError(error: FastifyError, request: FastifyRequest, reply: FastifyReply): void {
  if (hasZodFastifySchemaValidationErrors(error)) {
    void reply.code(400).send({
      error: {
        code: "invalid_request",
        message: "The request does not match the route's schema.",
        issues: error.validation.map((issue) => ({
          path: issue.instancePath === "" ? "/" : issue.instancePath,
          message: issue.message ?? "Invalid value.",
        })),
      },
    } satisfies ApiError);
    return;
  }
  if (error instanceof IdempotencyConflictError) {
    void reply.code(409).send(apiError("idempotency_conflict", error.message));
    return;
  }
  if (error instanceof IdempotencyInProgressError) {
    void reply
      .code(409)
      .header("retry-after", "1")
      .send(apiError("idempotency_in_progress", error.message));
    return;
  }
  if (error instanceof RunQueueUnavailableError) {
    request.log.error(
      { err: { type: error.name, cause: (error.cause as Error | undefined)?.name } },
      "run queue unavailable",
    );
    void reply.code(503).send(apiError("queue_unavailable", error.message));
    return;
  }
  // A brief edited or reviewed since the client read it: reload and retry.
  if (error.message === opportunityBriefVersionStaleErrorMessage) {
    void reply
      .code(409)
      .send(apiError("brief_version_stale", "The job brief has a newer version; reload it."));
    return;
  }
  if (error.message === opportunityBriefNotFoundErrorMessage) {
    void reply.code(404).send(apiError("not_found", "No such job brief.", { resource: "brief" }));
    return;
  }
  const refusedProfile = profileRefusal(error);
  if (refusedProfile !== undefined) {
    void reply
      .code(refusedProfile.status)
      .send(apiError(refusedProfile.code, refusedProfile.message));
    return;
  }
  // The directory's messages are fixed and never quote an email, so they are safe to answer with.
  if (error instanceof TenantDirectoryError) {
    void reply.code(tenantDirectoryStatus[error.code]).send(apiError(error.code, error.message));
    return;
  }
  // Record access's messages are fixed and never quote an id, so they are safe to answer with.
  if (error instanceof CandidateRecordAccessError) {
    void reply.code(recordAccessStatus[error.code]).send(apiError(error.code, error.message));
    return;
  }
  // Quarantined material names its ids and verdicts only, so the answer can list it.
  if (error instanceof MaterialQuarantinedError) {
    void reply.code(409).send({
      error: {
        code: "material_quarantined",
        message: error.message,
        quarantined: [...error.quarantined],
      },
    } satisfies ApiError);
    return;
  }
  if (error instanceof MaterialUnscreenedError) {
    void reply.code(409).send({
      error: {
        code: "material_unscreened",
        message: error.message,
        unscreened: [...error.unscreened],
      },
    } satisfies ApiError);
    return;
  }
  // The store's messages are fixed and never quote the screened text, so they are safe to answer with.
  if (error instanceof ContentScreeningStoreError) {
    void reply
      .code(contentScreeningStatus[error.code])
      .send(apiError(error.code === "result_not_found" ? "not_found" : error.code, error.message));
    return;
  }
  // A refusal names a code, a role, a tier and numbers only, so the answer can carry them.
  if (error instanceof EntitlementRefusedError) {
    const { code, ...details } = error.refusal;
    void reply
      .code(entitlementRefusalStatus[code])
      .send({ error: { code, message: error.message, ...details } } satisfies ApiError);
    return;
  }
  if (error instanceof ConsentRequiredError) {
    void reply.code(409).send(apiError(error.code, error.message));
    return;
  }
  // The ledger's messages are fixed and never quote a note, so they are safe to answer with.
  if (error instanceof WorkJournalError) {
    void reply.code(workJournalStatus[error.code]).send({
      error: {
        code: error.code,
        message: error.message,
        ...(error.fields.length === 0
          ? {}
          : { issues: error.fields.map((path) => ({ path, message: "Invalid value." })) }),
      },
    } satisfies ApiError);
    return;
  }
  if (error instanceof WorkJournalStoreError) {
    void reply
      .code(error.code === "note_not_found" ? 404 : 409)
      .send(apiError(error.code, error.message));
    return;
  }
  if (error instanceof ConsentLedgerError) {
    void reply.code(400).send(apiError(error.code, error.message));
    return;
  }
  // An archive whose stored object is missing or changed; the message names no location.
  if (error instanceof RecordArchiveError) {
    void reply.code(409).send(apiError("archive_integrity", error.message));
    return;
  }
  if (error instanceof HostedKnowledgeIntakeError) {
    void reply.code(intakeStatus[error.code]).send(apiError(error.code, error.message));
    return;
  }
  // An action the run's state does not allow, such as approving a run that is still drafting.
  if (error instanceof RunTransitionError) {
    void reply.code(409).send(apiError(error.code, error.message));
    return;
  }
  // A run the caller's tenant does not have answers the same whether it never existed or belongs
  // to another organisation; the CLI's message quotes the id, so a fixed one replaces it.
  if (error instanceof RunActionError && error.code === "run_not_found") {
    void reply.code(404).send(apiError("not_found", "No such run.", { resource: "run" }));
    return;
  }
  if (error instanceof RunActionError) {
    void reply.code(runActionStatus[error.code]).send(apiError(error.code, error.message));
    return;
  }
  // A workspace not created yet; its message names a storage path, so a fixed one replaces it.
  if (error instanceof WorkspaceNotFoundError) {
    void reply
      .code(404)
      .send(apiError("not_found", "No such workspace.", { resource: "workspace" }));
    return;
  }
  // A refused export: the log names the failed checks so the cause can be found; the answer keeps
  // the person's message, which names at most undrawable code points (#1828).
  if (error instanceof ExportRenderingQaError) {
    request.log.warn(
      {
        format: error.format,
        failedChecks: error.failedChecks,
        undrawableCharacters: error.undrawableCharacters,
      },
      "export refused by rendering checks",
    );
    void reply.code(422).send(apiError("rejected", error.message));
    return;
  }
  // The application service's user errors are its stable, user-facing refusals, as is a run's
  // model profile pair that the registry or the workspace's models refuse.
  if (error instanceof CliUserError || error instanceof RunModelProfileError) {
    void reply.code(422).send(apiError("rejected", error.message));
    return;
  }
  // An approval or revision asked before the run's round and draft reach its history: refused
  // before the run changes, so a retry with the same key succeeds.
  if (error instanceof RunHistoryNotReadyError) {
    void reply
      .code(409)
      .header("retry-after", "1")
      .send(apiError("not_ready", "The run is still being saved; retry in a moment."));
    return;
  }
  // A row whose parent is not saved yet, such as a finding decided in the moment between a run
  // reaching review and its draft history being stored (#2210): retry shortly. The log names the
  // constraint, never a value.
  if (error.code === postgresForeignKeyViolation) {
    request.log.warn({ err: { code: error.code, constraint: constraintOf(error) } }, "not ready");
    void reply
      .code(409)
      .header("retry-after", "1")
      .send(apiError("not_ready", "The run is still being saved; retry in a moment."));
    return;
  }
  // The database restarting (its weekly maintenance, a failover) or out of connections: the
  // request did nothing and the next one after the restart succeeds, so say so (#3832).
  if (isDatabaseUnavailable(error)) {
    request.log.warn({ err: { type: error.name, code: error.code } }, "database unavailable");
    void reply
      .code(503)
      .header("retry-after", "30")
      .send(
        apiError(
          "service_unavailable",
          "Redakloop is briefly unavailable for maintenance or an update. It comes back on its own within a few minutes; your work is saved.",
        ),
      );
    return;
  }
  const status = error.statusCode ?? 500;
  if (status >= 400 && status < 500) {
    // Fastify's own client errors, such as a body over the size limit or malformed JSON. Their
    // codes are stable; their messages can quote the input, so a fixed one replaces them.
    void reply
      .code(status)
      .send(apiError(clientErrorCode(error), "The request could not be processed."));
    return;
  }
  // The logger's error serializer keeps the type, code and stack frames, never the message.
  request.log.error({ err: error, constraint: constraintOf(error) }, "request failed");
  void reply.code(500).send(apiError("internal", "The server could not complete the request."));
}

const postgresForeignKeyViolation = "23503";

/**
 * Postgres codes for a server that is shutting down, starting up or refusing connections, plus the
 * socket codes and pool messages node-postgres reports when it cannot reach the server at all.
 */
const databaseUnavailableCodes = new Set([
  "57P01", // admin_shutdown: maintenance or a restart ended the connection
  "57P02", // crash_shutdown
  "57P03", // cannot_connect_now: the server is starting up
  "53300", // too_many_connections
  "08000",
  "08001",
  "08003",
  "08004",
  "08006",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EHOSTUNREACH",
]);

const databaseUnavailableMessages = [
  "timeout exceeded when trying to connect",
  "Connection terminated",
  "connection terminated",
];

/** True when the error says the database could not be reached, not that a query was wrong. */
export function isDatabaseUnavailable(error: { code?: unknown; message?: unknown }): boolean {
  if (typeof error.code === "string" && databaseUnavailableCodes.has(error.code)) return true;
  const message = typeof error.message === "string" ? error.message : "";
  return databaseUnavailableMessages.some((part) => message.includes(part));
}

/** A database error's constraint name, which names a schema object and never a value. */
function constraintOf(error: FastifyError): string | undefined {
  const constraint = (error as { constraint?: unknown }).constraint;
  return typeof constraint === "string" ? constraint : undefined;
}

function clientErrorCode(error: FastifyError): string {
  if (error.code === "FST_ERR_CTP_BODY_TOO_LARGE") return "payload_too_large";
  if (error.code === "FST_ERR_CTP_INVALID_MEDIA_TYPE") return "unsupported_media_type";
  return "bad_request";
}
