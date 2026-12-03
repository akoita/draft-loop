#!/usr/bin/env node
import process from "node:process";
import { setTimeout } from "node:timers";
import { pathToFileURL, URLSearchParams } from "node:url";

/**
 * Seeds the account a directory reviewer signs in with (#2663): one workspace on the scripted
 * fixtures, so nothing calls a model, holding three applications for a fictional candidate and one
 * approved CV exported as Markdown. Running it again is the reset: it erases every workspace the
 * account holds, then seeds a fresh one. Only synthetic text; no real person's data.
 *
 * It signs in as the reviewer through the provider's password grant, and creates the reviewer's
 * organisation with the operator token the first time (docs/operations/directory-listing.md).
 */

export const reviewerOrganisation = "directory-review";

/** The fictional candidate's career source, the only evidence the workspace holds. */
export const reviewerCareer = [
  "# Alex Example",
  "",
  "## Platform Engineer, Example Ledger (2020-2024)",
  "",
  "- Built TypeScript services with deterministic testing.",
  "- Moved nightly batch jobs to an event queue, cutting the run from four hours to forty minutes.",
  "",
  "## Software Engineer, Northwind Traders (2016-2020)",
  "",
  "- Maintained the order API and its PostgreSQL schema.",
  "",
].join("\n");

/** The three sample jobs; the first gets the approved, exported CV. */
export const reviewerJobs = [
  {
    name: "Platform Engineer, Example Ledger",
    posting:
      "Platform Engineer at Example Ledger. Build TypeScript services with deterministic testing, and own the event queue that replaced our batch jobs.",
    requirement: "Build TypeScript services with deterministic testing",
  },
  {
    name: "Backend Engineer, Contoso Health",
    posting:
      "Backend Engineer at Contoso Health. Maintain PostgreSQL schemas and the order API that clinics use every day.",
    requirement: "Maintain PostgreSQL schemas and a public API",
  },
  {
    name: "Site Reliability Engineer, Fabrikam Analytics",
    posting:
      "Site Reliability Engineer at Fabrikam Analytics. Run event-driven services in production and shorten batch runtimes.",
    requirement: "Run event-driven services in production",
  },
];

/** What the script needs, from the environment by default. */
export function reviewerOptionsFromEnvironment(environment = process.env) {
  const required = [
    "DRAFT_LOOP_API_URL",
    "DRAFT_LOOP_OWNER_TOKEN",
    "DRAFT_LOOP_SIGN_IN_ISSUER",
    "DRAFT_LOOP_SIGN_IN_CLIENT_ID",
    "DRAFT_LOOP_REVIEWER_USERNAME",
    "DRAFT_LOOP_REVIEWER_PASSWORD",
    "DRAFT_LOOP_REVIEWER_EMAIL",
  ];
  const missing = required.filter((name) => !environment[name]);
  if (missing.length > 0) throw new Error(`Set ${missing.join(", ")}.`);
  return {
    apiUrl: environment.DRAFT_LOOP_API_URL.replace(/\/+$/u, ""),
    ownerToken: environment.DRAFT_LOOP_OWNER_TOKEN,
    issuer: environment.DRAFT_LOOP_SIGN_IN_ISSUER.replace(/\/+$/u, ""),
    clientId: environment.DRAFT_LOOP_SIGN_IN_CLIENT_ID,
    username: environment.DRAFT_LOOP_REVIEWER_USERNAME,
    password: environment.DRAFT_LOOP_REVIEWER_PASSWORD,
    email: environment.DRAFT_LOOP_REVIEWER_EMAIL,
    organisationId: environment.DRAFT_LOOP_REVIEWER_ORGANISATION || reviewerOrganisation,
  };
}

/**
 * Erases the reviewer's workspaces and seeds a new one. Returns the new workspace's id, its
 * applications' ids and the exported CV's id.
 */
export async function resetReviewerWorkspace(options, dependencies = {}) {
  const fetchImpl = dependencies.fetch ?? globalThis.fetch;
  const now = dependencies.now ?? (() => new Date());
  const wait = dependencies.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const log = dependencies.log ?? ((line) => process.stdout.write(`${line}\n`));
  const reviewAttempts = dependencies.reviewAttempts ?? 180;

  const call = async (token, method, path, body, headers = {}) => {
    const response = await fetchImpl(`${options.apiUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    const text = await response.text();
    let parsed;
    try {
      parsed = text === "" ? {} : JSON.parse(text);
    } catch {
      parsed = {};
    }
    return { status: response.status, body: parsed };
  };
  const expectStatus = (result, allowed, what) => {
    if (!allowed.includes(result.status)) {
      throw new Error(
        `${what} answered ${result.status}: ${result.body?.error?.code ?? "no code"}` +
          (result.body?.error?.message ? ` (${result.body.error.message})` : "."),
      );
    }
    return result.body;
  };

  // 1. The organisation and its plan, as the operator; a later run finds it there (409).
  expectStatus(
    await call(options.ownerToken, "POST", "/v1/operator/organisations", {
      organisationId: options.organisationId,
      name: "Directory review",
      firstOwnerEmail: options.email,
    }),
    [201, 409],
    "Creating the reviewer's organisation",
  );
  expectStatus(
    await call(
      options.ownerToken,
      "PUT",
      `/v1/operator/organisations/${options.organisationId}/plan`,
      {
        planId: "internal",
      },
    ),
    [200],
    "Setting the reviewer's plan",
  );

  // 2. The reviewer's own sign-in.
  const signIn = await fetchImpl(`${options.issuer}/protocol/openid-connect/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "password",
      client_id: options.clientId,
      username: options.username,
      password: options.password,
      scope: "openid email",
    }),
  });
  if (signIn.status !== 200) throw new Error(`The reviewer's sign-in answered ${signIn.status}.`);
  const token = (await signIn.json()).access_token;
  const member = (method, path, body, headers) => call(token, method, path, body, headers);

  // 3. The reset: erase every workspace the account holds.
  const listed = expectStatus(await member("GET", "/v1/workspaces"), [200], "Listing workspaces");
  for (const { id } of listed.workspaces ?? []) {
    expectStatus(
      await member("DELETE", `/v1/workspaces/${id}`, { confirm: id }),
      [200, 202, 204],
      `Erasing workspace ${id}`,
    );
    log(`Erased workspace ${id}.`);
  }

  // 4. A fresh workspace on the scripted fixtures, with consent recorded as the smoke does.
  const stamp = now().toISOString().replace(/[-:]/gu, "").slice(0, 13).replace("T", "-");
  const workspaceId = `review-${stamp}`;
  const workspacePath = `/v1/workspaces/${workspaceId}`;
  expectStatus(
    await member("PUT", workspacePath, { fixtureMode: true }),
    [201],
    "Creating the workspace",
  );
  for (const consent of [
    { kind: "material-storage", action: "granted", basis: "contract" },
    {
      kind: "provider-transmission",
      action: "granted",
      basis: "candidate-consent",
      providers: ["anthropic", "openai"],
    },
  ]) {
    expectStatus(
      await member("POST", `${workspacePath}/consents`, consent),
      [201],
      "Recording consent",
    );
  }
  const base = expectStatus(
    await member("POST", "/v1/knowledge-bases", { displayName: "Alex Example", workspaceId }),
    [201],
    "Creating the career base",
  );
  expectStatus(
    await member("POST", `/v1/knowledge-bases/${base.id}/sources?name=career.md`, reviewerCareer, {
      "content-type": "text/markdown",
    }),
    [201],
    "Adding the career source",
  );
  expectStatus(
    await member("PUT", `${workspacePath}/knowledge-selection`, { knowledgeBaseIds: [base.id] }),
    [200],
    "Selecting the career base",
  );

  // 5. Three applications, each with a reviewed brief.
  const applications = [];
  const briefs = [];
  for (const [index, job] of reviewerJobs.entries()) {
    const application = expectStatus(
      await member("POST", `${workspacePath}/applications`, {
        name: job.name,
        jobText: job.posting,
      }),
      [201],
      `Adding ${job.name}`,
    );
    const created = expectStatus(
      await member("POST", `${workspacePath}/opportunities`, {
        applicationId: application.id,
        sources: [
          {
            id: "posting",
            kind: "pasted-content",
            classification: "job-posting",
            content: job.posting,
          },
        ],
      }),
      [201],
      `Reading the job for ${job.name}`,
    );
    const briefPath = `${workspacePath}/opportunities/${created.brief.id}`;
    const edited = expectStatus(
      await member("PATCH", briefPath, {
        expectedVersion: created.brief.version,
        patch: {
          role: { value: job.name.split(",")[0], sourceIds: ["posting"] },
          requirements: [
            {
              id: `requirement-${index + 1}`,
              text: job.requirement,
              priority: "critical",
              sourceIds: ["posting"],
            },
          ],
        },
      }),
      [200],
      `Editing the brief for ${job.name}`,
    );
    const reviewed = expectStatus(
      await member("POST", `${briefPath}/review`, { expectedVersion: edited.brief.version }),
      [200],
      `Reviewing the brief for ${job.name}`,
    );
    applications.push(application.id);
    briefs.push({ briefId: reviewed.brief.id, version: reviewed.brief.version });
  }

  // 6. A CV run on the first, on the fixtures: decided, approved and exported as Markdown.
  const begun = expectStatus(
    await member(
      "POST",
      `${workspacePath}/runs`,
      { applicationId: applications[0], opportunityBrief: briefs[0] },
      { "idempotency-key": `${workspaceId}-cv` },
    ),
    [201],
    "Starting the CV run",
  );
  const runPath = `${workspacePath}/runs/${begun.runId}`;
  let state = "";
  for (let attempt = 0; attempt < reviewAttempts; attempt += 1) {
    state = expectStatus(await member("GET", runPath), [200], "Reading the run").state;
    if (state === "awaiting-approval") break;
    await wait(1_000);
  }
  if (state !== "awaiting-approval") throw new Error(`The CV run stayed ${state}.`);
  const review = expectStatus(
    await member("GET", `${runPath}/review`),
    [200],
    "Reading the review",
  );
  for (const finding of review.findings ?? []) {
    const decide = () =>
      member("PUT", `${runPath}/findings/${encodeURIComponent(finding.id)}/decision`, {
        decision: finding.severity === "error" ? "overridden" : "accepted",
        rationale: "Synthetic reviewer account: checked against the source.",
      });
    // While the run's draft history is still being saved, a decision answers a retryable 409.
    let decided = await decide();
    if (decided.status === 409 && decided.body?.error?.code === "not_ready") {
      await wait(1_000);
      decided = await decide();
    }
    expectStatus(decided, [200], "Deciding a finding");
  }
  let approved = await member("POST", `${runPath}/approve`, {});
  if (approved.status === 409 && approved.body?.error?.code === "readiness_blocked") {
    approved = await member("POST", `${runPath}/approve`, {
      readinessOverrideRationale:
        "Synthetic reviewer account: the operator accepts the open checks.",
    });
  }
  expectStatus(approved, [200], "Approving the CV");
  const exported = expectStatus(
    await member(
      "POST",
      `${runPath}/exports`,
      { format: "markdown" },
      { "idempotency-key": `${workspaceId}-export` },
    ),
    [201],
    "Exporting the CV",
  );
  log(
    `Seeded workspace ${workspaceId}: ${applications.length} applications, CV export ${exported.id}.`,
  );
  return { workspaceId, applications, exportId: exported.id };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await resetReviewerWorkspace(reviewerOptionsFromEnvironment());
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
