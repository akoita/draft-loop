import { describe, expect, it } from "vitest";
import { ingestUrl, withoutLinkedInPage } from "./index.js";

const agreement =
  "By clicking Continue to join or sign in, you agree to LinkedIn’s User Agreement , Privacy Policy , and Cookie Policy .";
const signIn = [
  "Email or phone",
  "Password",
  "Show",
  "Forgot password?",
  "Sign in",
  "Sign in with Email",
  "or",
  "New to LinkedIn? Join now",
  agreement,
];
const join = [
  "## Join or sign in to find your next job",
  "Join to apply for the CDI - Data Engineer - Lyon role at Example Ledger",
  ...signIn,
];
const ad = [
  "Mission",
  "You build the ledgers our customers read every day.",
  "Show more",
  "care than anyone about data quality.",
  "### What you bring",
  "Python and SQL.",
  "Sign in",
  "Salary: 50 000€ to 60 000€",
];
const page = [
  "CDI - Data Engineer - Lyon at Example Ledger — Lyon, Auvergne-Rhône-Alpes, France | LinkedIn Jobs",
  "## LinkedIn respects your privacy",
  "Accept",
  "Reject",
  "### CDI - Data Engineer - Lyon",
  "Example Ledger",
  "Apply",
  ...join,
  "# CDI - Data Engineer - Lyon",
  "#### Example Ledger Lyon, Auvergne-Rhône-Alpes, France 1 day ago 66 applicants See who Example Ledger has hired for this role",
  "No longer accepting applications",
  "Apply",
  ...join,
  "Save",
  "Report this job",
  "### Use AI to assess how you fit",
  "Get AI-powered advice on this job and more exclusive features.",
  "Am I a good fit for this job?",
  "Tailor my resume",
  "## Sign in to tailor your resume",
  ...signIn,
  ...ad,
  "Show more",
  "Show less",
  "### Seniority level",
  "Mid-Senior level",
  "### Employment type",
  "Full-time",
  "Referrals increase your chances of interviewing at Example Ledger by 2x",
  "See who you know",
  "## Similar jobs",
  "### Head of Data",
  "#### Another Employer",
  "Show more",
  "Show less",
  "## Sign in to see who you already know at Example Ledger",
  ...signIn,
];
const cleaned = [
  "# CDI - Data Engineer - Lyon",
  "Company: Example Ledger",
  "Location: Lyon, Auvergne-Rhône-Alpes, France",
  "No longer accepting applications",
  ...ad,
  "### Seniority level",
  "Mid-Senior level",
  "### Employment type",
  "Full-time",
].join("\n");

describe("a LinkedIn job page's text", () => {
  it("keeps the whole ad and leaves out what surrounds it", () => {
    expect(withoutLinkedInPage(page.join("\n"))).toBe(cleaned);
    expect(withoutLinkedInPage(cleaned)).toBe(cleaned);
  });

  it("reads the employer and place from the other form of the page title", () => {
    const other = [
      "Example Ledger hiring CDI - Data Engineer - Lyon in Lyon, France | LinkedIn",
      ...page.slice(1),
    ].join("\n");
    expect(withoutLinkedInPage(other)).toContain(
      "Company: Example Ledger\nLocation: Lyon, France\n",
    );
  });

  it.each([
    ["another site's page", page.slice(1)],
    ["no job heading", page.filter((line) => !line.startsWith("# "))],
    ["no sign-in form after the heading", page.filter((line) => line !== agreement)],
    ["no criteria", page.filter((line) => !/^### (?:Seniority|Employment)/u.test(line))],
    ["no end", page.slice(0, page.indexOf("Full-time") + 1)],
    [
      "an empty ad",
      [
        ...page.slice(0, page.indexOf("Mission")),
        ...page.slice(page.indexOf("Salary: 50 000€ to 60 000€") + 1),
      ],
    ],
  ])("returns the text unchanged with %s", (_case, lines) => {
    expect(withoutLinkedInPage(lines.join("\n"))).toBe(lines.join("\n"));
  });

  it("is applied to a fetched job page", async () => {
    const html = `<html><body>${page
      .map((line) => {
        const level = /^#+/u.exec(line)?.[0].length;
        return level === undefined
          ? `<p>${line}</p>`
          : `<h${level}>${line.slice(level + 1)}</h${level}>`;
      })
      .join("")}</body></html>`;
    const read = (preferJobPostingData: boolean) =>
      ingestUrl("https://jobs.example.com/view/1", {
        approved: true,
        approval: true,
        preferJobPostingData,
        resolveHostname: async () => ["93.184.216.34"],
        fetcher: async () =>
          new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }),
      });
    expect((await read(true)).source?.text).toBe(cleaned);
    expect((await read(false)).source?.text).toContain("Similar jobs");
  });
});
