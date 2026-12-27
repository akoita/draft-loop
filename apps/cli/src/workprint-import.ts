import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { CliUserError } from "@draft-loop/application";
import type { WorkJournalNoteInput } from "@draft-loop/schemas/work-journal";
import {
  workJournalNoteFromWorkprintUnit,
  workprintUnitSchema,
  workprintUnitsResponseSchema,
} from "@draft-loop/schemas/workprint-unit";
import type { ServerFetch } from "./server-client.js";

/**
 * The Workprint pull (#3648): read the kept units a Workprint grant covers from Workprint's local
 * read API (`workprint serve`, Workprint ADR 0008) and map each to a pending work journal note.
 * The grant token is a credential: it is read from the environment or a file, sent only to the
 * loopback read API, and never printed, stored or logged.
 */

export const defaultWorkprintUrl = "http://127.0.0.1:7319";

const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** The read API's address, refused unless it is plain HTTP(S) on a loopback host. */
export function workprintBaseUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CliUserError(`--workprint-url ${raw} is not an address.`);
  }
  const loopback = loopbackHosts.has(url.hostname) || /^127(?:\.\d{1,3}){3}$/u.test(url.hostname);
  if (
    !loopback ||
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new CliUserError(
      "--workprint-url must be Workprint's read API on this machine, such as http://127.0.0.1:7319. Workprint serves loopback addresses only.",
    );
  }
  return url;
}

/** The grant token, from `--workprint-token-file` or `WORKPRINT_GRANT_TOKEN`. */
export async function readWorkprintGrantToken(
  tokenFile: string | undefined,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<string> {
  const token =
    tokenFile === undefined
      ? environment.WORKPRINT_GRANT_TOKEN
      : await readFile(resolve(tokenFile), "utf8").catch(() => {
          throw new CliUserError(`The grant token file ${tokenFile} could not be read.`);
        });
  const trimmed = token?.trim() ?? "";
  if (trimmed.length === 0) {
    throw new CliUserError(
      "No Workprint grant token. Set WORKPRINT_GRANT_TOKEN or pass --workprint-token-file; `workprint grant add redakloop` makes one.",
    );
  }
  return trimmed;
}

export interface WorkprintNote {
  readonly unitId: string;
  readonly note: WorkJournalNoteInput;
}

export interface WorkprintSkip {
  /** The unit's id when the unit could be read; never its content. */
  readonly unitId?: string;
  readonly reason: string;
}

export interface WorkprintRead {
  readonly grantId: string;
  readonly notes: readonly WorkprintNote[];
  readonly skipped: readonly WorkprintSkip[];
}

/** Reads `GET /v1/units` with the grant token and maps every unit it returns. */
export async function readWorkprintNotes(
  baseUrl: URL,
  token: string,
  fetchImpl: ServerFetch,
): Promise<WorkprintRead> {
  let response: Response;
  try {
    response = await fetchImpl(new URL("/v1/units", baseUrl).toString(), {
      method: "GET",
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      // A redirect could carry the token off this machine.
      redirect: "error",
    });
  } catch {
    throw new CliUserError(
      `Workprint's read API at ${baseUrl.origin} could not be reached. Start it with \`workprint serve\`.`,
    );
  }
  if (response.status === 401) {
    throw new CliUserError(
      "Workprint refused the grant token (401): it is wrong or was revoked. `workprint grant list` shows your grants; make a new one with `workprint grant add redakloop`.",
    );
  }
  if (!response.ok) {
    throw new CliUserError(`Workprint's read API answered ${response.status}.`);
  }
  const parsed = workprintUnitsResponseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new CliUserError("Workprint's read API answered something other than a list of units.");
  }
  const notes: WorkprintNote[] = [];
  const skipped: WorkprintSkip[] = [];
  for (const raw of parsed.data.units) {
    const unit = workprintUnitSchema.safeParse(raw);
    if (!unit.success) {
      const id =
        typeof raw === "object" && raw !== null && typeof (raw as { id?: unknown }).id === "string"
          ? (raw as { id: string }).id
          : undefined;
      skipped.push({
        ...(id === undefined ? {} : { unitId: id }),
        reason: "it does not match Workprint's unit schema (workprint-unit-v1)",
      });
      continue;
    }
    const mapped = workJournalNoteFromWorkprintUnit(unit.data);
    if (mapped.ok) notes.push({ unitId: unit.data.id, note: mapped.note });
    else skipped.push({ unitId: unit.data.id, reason: mapped.reason });
  }
  return { grantId: parsed.data.grant.id, notes, skipped };
}
