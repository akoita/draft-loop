import type { ApiClient, ApiSchemas } from "@draft-loop/client-core/api-client";
import { ApiRequestError } from "@draft-loop/client-core/api-client";
import { ScreensI18nProvider } from "@draft-loop/ui/i18n";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  keepLaterSharedReviews,
  sharedReviewFromHash,
  sharedReviewLink,
} from "./shared-review-link.js";
import { openSharedReview, SharedReviewPage } from "./shared-review-page.js";
import { orderedFindings, type SharedReview, SharedReviewView } from "./shared-review-view.js";

const token = "Ab_-".repeat(10).concat("xyz");

const review: SharedReview = {
  candidateName: "Camille Laurent",
  job: "Platform Engineer, Example Ledger",
  version: 3,
  shows: { contactDetails: false, evidenceQuotes: false, decisions: false },
  sections: [
    {
      id: "header",
      title: "Header",
      kind: "header",
      blocks: [{ id: "name", type: "paragraph", text: "Camille Laurent" }],
    },
    {
      id: "experience",
      title: "Experience",
      kind: "experience",
      blocks: [{ id: "one", type: "bullet", text: "Built billing services." }],
    },
  ],
  findings: [
    { id: "w", code: "length", severity: "warning", message: "Shorten this role." },
    {
      id: "b",
      code: "unsupported",
      severity: "error",
      message: "No document shows this claim.",
      sectionId: "experience",
    },
  ],
};

const opened: ApiSchemas["OpenedSharedReview"] = {
  review,
  copiedAt: "2026-12-26T12:00:00.000Z",
  expiresAt: "2027-01-25T12:00:00.000Z",
};

function render(node: ReactNode, locale: "en" | "fr" = "en"): string {
  return renderToStaticMarkup(<ScreensI18nProvider locale={locale}>{node}</ScreensI18nProvider>);
}

const answering = (answer: () => Promise<unknown>) => ({ call: answer }) as unknown as ApiClient;

describe("a shared review's link", () => {
  it("keeps its secret after the # and reads back", () => {
    const link = sharedReviewLink("https://app.example", token);
    expect(link).toBe(`https://app.example/#shared=${token}`);
    expect(sharedReviewFromHash(new URL(link).hash)).toBe(token);
  });

  it("ignores anything that is not a link's token", () => {
    for (const hash of ["", "#shared=", "#shared=short", `#shared=${token}x`, "#review=run-1"]) {
      expect(sharedReviewFromHash(hash)).toBeUndefined();
    }
  });
});

describe("a link that reaches a page already open", () => {
  it("is kept until the person has signed in, and other fragments are not", () => {
    const kept: string[] = [];
    const location = { hash: "" };
    let changed = () => {};
    keepLaterSharedReviews(
      {
        location,
        addEventListener: (_type: string, listener: unknown) => {
          changed = listener as () => void;
        },
      },
      { read: () => kept.at(-1), keep: (value) => kept.push(value), forget: () => {} },
    );
    location.hash = "#review=run-1";
    changed();
    expect(kept).toEqual([]);
    location.hash = `#shared=${token}`;
    changed();
    expect(kept).toEqual([token]);
  });
});

describe("opening a shared review", () => {
  it("tells a refusal apart from a server that did not answer", async () => {
    expect(
      await openSharedReview(
        answering(async () => opened),
        token,
      ),
    ).toEqual({
      kind: "open",
      opened,
    });
    const refused = new ApiRequestError(404, "shared_review_unavailable", "No.");
    expect(
      await openSharedReview(
        answering(() => Promise.reject(refused)),
        token,
      ),
    ).toEqual({
      kind: "unavailable",
    });
    expect(
      await openSharedReview(
        answering(() => Promise.reject(new TypeError("offline"))),
        token,
      ),
    ).toEqual({ kind: "failed" });
  });
});

describe("the reader's page", () => {
  const page = (initial: Parameters<typeof SharedReviewPage>[0]["initial"], locale?: "en" | "fr") =>
    render(
      <SharedReviewPage
        client={answering(async () => opened)}
        token={token}
        onClose={() => {}}
        {...(initial === undefined ? {} : { initial })}
      />,
      locale,
    );

  it("says whose CV it is, which version and until when", () => {
    const html = page({ kind: "open", opened });
    expect(html).toContain("Shared with you · read-only");
    expect(html).toContain("Platform Engineer, Example Ledger");
    expect(html).toMatch(/Shared by Camille Laurent · Version 3, copied .+ · available until /u);
    expect(html).toContain("Report a problem");
  });

  it("gives one refusal that does not say why", () => {
    const html = page({ kind: "unavailable" });
    expect(html).toContain("This review is not available.");
    expect(html).not.toContain("Camille");
  });

  it("speaks French", () => {
    expect(page({ kind: "open", opened }, "fr")).toContain("Partagé avec vous · lecture seule");
  });
});

describe("the shared CV and its findings", () => {
  it("puts blocking findings first and names their section", () => {
    expect(orderedFindings(review.findings).map(({ id }) => id)).toEqual(["b", "w"]);
    const html = render(<SharedReviewView review={review} />);
    expect(html).toContain("In: Experience");
    expect(html).toContain("Findings · 2");
    expect(html).toContain("Contact details hidden");
  });

  it("offers nothing that changes the review", () => {
    const html = render(<SharedReviewView review={review} />);
    // The only buttons switch between the CV and the findings on a phone.
    expect(html.match(/<button/gu)).toHaveLength(2);
    expect(html).not.toMatch(/<(input|textarea|select|form)/u);
  });

  it("shows decisions and quotes only when the copy holds them", () => {
    const plain = render(<SharedReviewView review={review} />);
    expect(plain).not.toContain("Not decided yet");
    expect(plain).not.toContain("From their documents");
    const [header, experience] = review.sections;
    if (header === undefined || experience === undefined) throw new Error("fixture");
    const html = render(
      <SharedReviewView
        review={{
          ...review,
          shows: { contactDetails: true, evidenceQuotes: true, decisions: true },
          sections: [
            header,
            {
              ...experience,
              blocks: [
                { id: "one", type: "bullet", text: "Built it.", quotes: ["I built the service."] },
              ],
            },
          ],
          findings: [
            {
              id: "b",
              code: "unsupported",
              severity: "error",
              message: "No document shows this claim.",
              decision: "overridden",
              reason: "It is in my notes.",
            },
          ],
        }}
      />,
    );
    expect(html).toContain("I built the service.");
    expect(html).toContain("Kept as it is");
    expect(html).toContain("It is in my notes.");
    expect(html).not.toContain("Contact details hidden");
  });
});
