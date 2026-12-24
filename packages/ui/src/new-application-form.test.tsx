import type { ReactNode } from "react";
import { renderToStaticMarkup as renderPlain } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationSummaryView } from "./application-contract.js";
import { DisplayPreferenceProvider } from "./display-preference.js";
import {
  type CreateApplication,
  NewApplicationFormView,
  submitNewApplication,
} from "./new-application-form.js";
import { emptyNewApplicationDraft, replaceJobDraft } from "./new-application-model.js";

/** The form as Show everything shows it; the simple path's own tests render it plainly. */
function renderToStaticMarkup(node: ReactNode): string {
  return renderPlain(
    <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
      {node}
    </DisplayPreferenceProvider>,
  );
}

const application: ApplicationSummaryView = {
  id: "app-1",
  name: "Acme — Platform Engineer",
  jobSourceKind: "pasted-text",
  status: "drafting",
  isDefault: false,
  createdAt: "2026-10-08T10:00:00.000Z",
  updatedAt: "2026-10-08T10:00:00.000Z",
  runCount: 0,
  briefCount: 0,
  exportCount: 0,
  latestRunId: null,
  archivedAt: null,
  modelProfiles: null,
  nameChosen: true,
  suggestedName: null,
};

const none = () => undefined;
const props = {
  draft: emptyNewApplicationDraft,
  busy: false,
  errorMessage: null,
  onDraftChange: none,
  onSubmit: none,
  onCancel: none,
};
const submitDisabled = /<button[^>]*type="submit"[^>]*disabled=""/u;

describe("New application form", () => {
  it("replaces a job in its job posting part alone, filled with the current description", () => {
    const draft = replaceJobDraft({
      workspaceId: "workspace-1",
      origin: "url",
      text: "Platform Engineer at Example Ledger",
      truncated: false,
      url: "https://jobs.example.test/1",
      savedAt: null,
      copySource: "page",
      earlier: null,
    });
    expect(draft).toMatchObject({ jobKind: "text", jobUrl: "https://jobs.example.test/1" });
    expect(draft.urlApproved).toBe(false);

    const html = renderToStaticMarkup(
      <NewApplicationFormView {...props} draft={draft} purpose="replace-job" languageChoice />,
    );
    expect(html).toContain("Replace the job description");
    expect(html).toContain("Cancel keeps the current description");
    expect(html).toContain("Platform Engineer at Example Ledger");
    expect(html).toContain("Attach file");
    expect(html).toContain("Replace and extract again");
    expect(html).not.toContain("Company and role");
    expect(html).not.toContain("Create application");
    expect(html).not.toMatch(submitDisabled);
    // Only an address with nothing to edit opens on the address.
    expect(
      replaceJobDraft({
        workspaceId: "workspace-1",
        origin: "url",
        text: null,
        truncated: false,
        url: "https://jobs.example.test/1",
        savedAt: null,
        copySource: null,
        earlier: null,
      }).jobKind,
    ).toBe("url");
  });

  it("is a modal that asks for a name and pasted text, and says what is missing", () => {
    const html = renderToStaticMarkup(<NewApplicationFormView {...props} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("New application");
    expect(html).toContain("Paste the job description");
    expect(html).toContain("Name the application");
    expect(html).toContain("Create application");
    expect(html).toMatch(submitDisabled);
    expect(html).toContain('aria-describedby="new-application-problem"');
    const ready = renderToStaticMarkup(
      <NewApplicationFormView
        {...props}
        draft={{ ...emptyNewApplicationDraft, name: "Acme", jobText: "Role" }}
      />,
    );
    expect(ready).not.toMatch(submitDisabled);
    expect(ready).not.toContain('id="new-application-problem"');
  });

  it("puts the job first on the simple path and folds what Redakloop fills in", () => {
    const html = renderPlain(<NewApplicationFormView {...props} />);
    const more = html.indexOf("More options");
    expect(html.indexOf("Paste the job description")).toBeLessThan(more);
    expect(html.indexOf("Company and role")).toBeGreaterThan(more);
    expect(html).not.toMatch(/<details[^>]* open/u);
  });

  it("asks only for the name and the job, not requirements, a profile or a start", () => {
    const html = renderToStaticMarkup(<NewApplicationFormView {...props} />);
    expect(html).not.toContain("Career profile");
    expect(html).not.toContain("Start review");
    expect(html).not.toContain("Extract");
  });

  it("offers a job page address that needs the person's approval", () => {
    const draft = { ...emptyNewApplicationDraft, name: "Acme", jobKind: "url" as const };
    const html = renderToStaticMarkup(<NewApplicationFormView {...props} draft={draft} />);
    expect(html).toContain("Job page address");
    expect(html).toContain("I approve Redakloop fetching this page");
    expect(html).toContain("never before");
    expect(html).toContain("web address");
    expect(html).toMatch(submitDisabled);
    const unapproved = renderToStaticMarkup(
      <NewApplicationFormView
        {...props}
        draft={{ ...draft, jobUrl: "https://jobs.example.test/1" }}
      />,
    );
    expect(unapproved).toContain("Allow Redakloop to fetch this page");
    expect(unapproved).toMatch(submitDisabled);
    const approved = renderToStaticMarkup(
      <NewApplicationFormView
        {...props}
        draft={{ ...draft, jobUrl: "https://jobs.example.test/1", urlApproved: true }}
      />,
    );
    expect(approved).not.toMatch(submitDisabled);
  });

  it("offers pasted text and a file, but no job page, from a host that fetches none", () => {
    const html = renderToStaticMarkup(
      <NewApplicationFormView {...props} jobPagesAllowed={false} />,
    );
    expect(html).toContain("Paste the job description");
    expect(html).toContain("Paste text");
    expect(html).toContain("Attach file");
    expect(html).not.toContain("Job page address");
  });

  it("takes an attached job file, and says why a chosen file was refused", () => {
    const draft = { ...emptyNewApplicationDraft, name: "Acme", jobKind: "file" as const };
    const html = renderToStaticMarkup(<NewApplicationFormView {...props} draft={draft} />);
    expect(html).toContain('type="file"');
    expect(html).toContain('accept=".pdf,.docx,.md,.markdown,.txt"');
    expect(html).toContain("Attach the job description file.");
    expect(html).toMatch(submitDisabled);
    const refused = renderToStaticMarkup(
      <NewApplicationFormView
        {...props}
        draft={{ ...draft, jobFileProblem: "Attach a PDF, DOCX, Markdown or plain text file." }}
      />,
    );
    expect(refused).toContain("Attach a PDF, DOCX, Markdown or plain text file.");
    const ready = renderToStaticMarkup(
      <NewApplicationFormView
        {...props}
        draft={{
          ...draft,
          jobFile: { name: "role.md", mediaType: "text/markdown", bytes: Uint8Array.of(0x23) },
        }}
      />,
    );
    expect(ready).toContain("role.md is ready.");
    expect(ready).not.toMatch(submitDisabled);
  });

  it("keeps the same size whichever job option is chosen", () => {
    for (const jobKind of ["text", "url", "file"] as const) {
      const html = renderToStaticMarkup(
        <NewApplicationFormView {...props} draft={{ ...emptyNewApplicationDraft, jobKind }} />,
      );
      // A hidden copy of the pasted-text field holds the tallest option's height in every option.
      expect(html).toMatch(
        /class="new-application-field new-application-job-sizer" aria-hidden="true"/u,
      );
      // The problem line stays in place, empty or not, so the buttons never move.
      expect(html).toContain('class="subtle new-application-problem"');
    }
    const ready = renderToStaticMarkup(
      <NewApplicationFormView
        {...props}
        draft={{ ...emptyNewApplicationDraft, name: "Acme", jobText: "Build things." }}
      />,
    );
    expect(ready).toContain('class="subtle new-application-problem"');
    expect(ready).not.toContain('id="new-application-problem"');
  });

  it("shows a creation failure inline and a busy state", () => {
    const html = renderToStaticMarkup(
      <NewApplicationFormView
        {...props}
        draft={{ ...emptyNewApplicationDraft, name: "Acme", jobText: "Role" }}
        errorMessage="The pasted job description is empty."
        busy
      />,
    );
    expect(html).toMatch(/role="alert"[^>]*>The pasted job description is empty\./u);
    expect(html).toContain("Creating…");
    expect(html).toMatch(submitDisabled);
  });
});

describe("creating the application", () => {
  it("hands the port the trimmed name and the pasted text", async () => {
    const create = vi.fn<CreateApplication>(async () => application);
    const outcome = await submitNewApplication(
      { ...emptyNewApplicationDraft, name: "  Acme  ", jobText: "Role text" },
      create,
    );
    expect(create).toHaveBeenCalledWith("Acme", "Role text");
    expect(outcome).toEqual({ kind: "created", application });
  });

  it("hands the port the approved, trimmed URL", async () => {
    const create = vi.fn<CreateApplication>(async () => application);
    await submitNewApplication(
      {
        ...emptyNewApplicationDraft,
        name: "Acme",
        jobKind: "url",
        jobUrl: " https://jobs.example.test/1 ",
        urlApproved: true,
      },
      create,
    );
    expect(create).toHaveBeenCalledWith("Acme", { url: "https://jobs.example.test/1" });
  });

  it("hands the port the attached file", async () => {
    const create = vi.fn<CreateApplication>(async () => application);
    const file = { name: "role.txt", mediaType: "text/plain", bytes: Uint8Array.of(0x52) };
    await submitNewApplication(
      { ...emptyNewApplicationDraft, name: "Acme", jobKind: "file", jobFile: file },
      create,
    );
    expect(create).toHaveBeenCalledWith("Acme", { file });
  });

  it("calls nothing for an invalid draft or an unapproved URL", async () => {
    const create = vi.fn<CreateApplication>(async () => application);
    expect(await submitNewApplication(emptyNewApplicationDraft, create)).toMatchObject({
      kind: "invalid",
      problem: expect.stringMatching(/Name/u),
    });
    expect(
      await submitNewApplication(
        {
          ...emptyNewApplicationDraft,
          name: "Acme",
          jobKind: "url",
          jobUrl: "https://jobs.example.test/1",
        },
        create,
      ),
    ).toMatchObject({ kind: "invalid", problem: expect.stringMatching(/Allow Redakloop/u) });
    expect(create).not.toHaveBeenCalled();
  });

  it("reports the host's refusal, or a fallback when it gives no reason", async () => {
    const draft = { ...emptyNewApplicationDraft, name: "Acme", jobText: "Role" };
    expect(
      await submitNewApplication(draft, async () => {
        throw new Error("The pasted job description is empty.");
      }),
    ).toEqual({ kind: "failed", message: "The pasted job description is empty." });
    expect(
      await submitNewApplication(draft, async () => {
        throw "unknown";
      }),
    ).toEqual({ kind: "failed", message: "The application could not be created." });
  });
});
