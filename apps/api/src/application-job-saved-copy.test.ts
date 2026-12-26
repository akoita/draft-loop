import { describe, expect, it } from "vitest";
import { applicationJob } from "./application-lifecycle-routes.js";

const saved = [
  "Data Engineer at Example Ledger — Lyon, France | LinkedIn Jobs",
  "Accept",
  "# Data Engineer",
  "By clicking Continue to join or sign in, you agree to LinkedIn’s User Agreement.",
  "You build the ledgers.",
  "Show more",
  "Show less",
  "### Seniority level",
  "Mid-Senior level",
  "## Similar jobs",
  "### Head of Data",
].join("\n");
const clean =
  "# Data Engineer\nCompany: Example Ledger\nLocation: Lyon, France\nYou build the ledgers.\n### Seniority level\nMid-Senior level";

const job = (text: string, first: string) =>
  applicationJob({
    jobSource: {
      kind: "approved-url",
      url: "https://jobs.example.com/view/1",
      page: { text, finalUrl: "https://jobs.example.com/view/1", fetchedAt: "2030-01-05" },
      firstPage: {
        text: first,
        finalUrl: "https://jobs.example.com/view/1",
        fetchedAt: "2030-01-04",
      },
    },
  } as unknown as Parameters<typeof applicationJob>[0]);

describe("a job page copy saved before its surroundings were left out", () => {
  it("is read back with only its ad", () => {
    expect(job(saved, "An earlier ad")).toMatchObject({
      text: clean,
      earlier: { text: "An earlier ad", savedAt: "2030-01-04" },
    });
  });

  it("offers no earlier copy that only differed by those surroundings", () => {
    expect(job(clean, saved)).toMatchObject({ text: clean, earlier: null });
  });
});
