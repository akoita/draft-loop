import type { ApiClient } from "@draft-loop/client-core/api-client";
import { ScreensI18nProvider } from "@draft-loop/ui/i18n";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReviewShareWindow, type ReviewShareWindowProps } from "./review-share.js";
import {
  newShareOptions,
  reviewShareCalls,
  type Share,
  type ShareState,
  sameOptions,
  shareEmail,
} from "./review-share-model.js";

const share: Share = {
  token: "A".repeat(43),
  version: 3,
  audience: "selected",
  emails: ["lea@example.com"],
  options: newShareOptions,
  copiedAt: "2026-12-26T12:00:00.000Z",
  expiresAt: "2027-01-25T12:00:00.000Z",
};

const silent = { call: () => new Promise(() => {}) } as unknown as ApiClient;

function open(initial: ShareState, props: Partial<ReviewShareWindowProps> = {}, locale = "en") {
  return renderToStaticMarkup(
    <ScreensI18nProvider locale={locale === "fr" ? "fr" : "en"}>
      <ReviewShareWindow
        client={silent}
        workspaceId="search"
        runId="run-1"
        unsaved={false}
        onClose={() => {}}
        initial={initial}
        {...props}
      />
    </ScreensI18nProvider>,
  );
}

describe("the Share window", () => {
  it("starts a new share at its narrowest", () => {
    const html = open({ share: null, currentVersion: 3 });
    expect(html).toContain("Version 3 · read-only");
    expect(html).toMatch(
      /data-checked="true"[^>]*><input[^>]*checked=""[^>]*>.*?Selected accounts/u,
    );
    expect(html.match(/role="switch"[^>]*aria-checked="false"/gu)).toHaveLength(3);
    expect(html).not.toContain('aria-checked="true"');
    expect(html).toMatch(/<option value="30" selected="">After 30 days/u);
    expect(html).toContain("Create link");
    expect(html).not.toContain("Stop sharing");
  });

  it("shows a live share's people, link and end, and lets the person stop it", () => {
    const html = open({ share, currentVersion: 3 });
    expect(html).toContain("lea@example.com");
    expect(html).toContain(`/#shared=${share.token}`);
    expect(html).toContain("Copy link");
    expect(html).toContain("Stop sharing");
    expect(html).not.toContain("Readers still see");
  });

  it("says which version readers see once a newer one exists", () => {
    const html = open({ share, currentVersion: 4 });
    expect(html).toContain("You now have version 4.");
    expect(html).toContain("Readers still see version 3.");
    expect(html).toContain("Share version 4");
  });

  it("warns that unsaved edits are not in the copy", () => {
    expect(open({ share: null, currentVersion: 3 }, { unsaved: true })).toContain(
      "Readers get the saved text.",
    );
  });

  it("speaks French", () => {
    expect(open({ share: null, currentVersion: 3 }, {}, "fr")).toContain(
      "Partager cette relecture",
    );
  });
});

describe("the Share window's calls", () => {
  it("reads an email as the server keeps it", () => {
    expect(shareEmail("  Lea@Example.com ")).toBe("lea@example.com");
    for (const typed of ["", "lea", "lea@", "a b@example.com"]) {
      expect(shareEmail(typed)).toBeUndefined();
    }
  });

  it("notices a switch the readers do not see yet", () => {
    expect(sameOptions(newShareOptions, { ...newShareOptions })).toBe(true);
    expect(sameOptions(newShareOptions, { ...newShareOptions, decisions: true })).toBe(false);
  });

  it("changes only what it is asked to change", async () => {
    const sent: unknown[] = [];
    const client = {
      call: async (route: string, input: unknown) => {
        sent.push([route, input]);
        return share;
      },
    } as unknown as ApiClient;
    const path = { workspaceId: "search", runId: "run-1" };
    const calls = reviewShareCalls(client, path);
    await calls.change({ days: 7 });
    await calls.publish({ version: 4, audience: "all", emails: [], options: newShareOptions });
    expect(sent).toEqual([
      ["PATCH /v1/workspaces/{workspaceId}/runs/{runId}/share", { path, body: { days: 7 } }],
      [
        "PUT /v1/workspaces/{workspaceId}/runs/{runId}/share",
        { path, body: { version: 4, audience: "all", emails: [], options: newShareOptions } },
      ],
    ]);
  });
});
