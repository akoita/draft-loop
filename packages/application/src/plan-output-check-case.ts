import { createHash } from "node:crypto";

/*
 * A fictional job and a large fictional career history for the plan output check (#3390). Every
 * employer, product and figure is invented. The evidence is large on purpose: ten roles with
 * twelve accomplishments each, as a long career with full-source evidence sends.
 */

const employers = [
  "Harbourline Parcel",
  "Lindqvist Care Systems",
  "Tessellate Rail",
  "Morrow Grid Energy",
  "Quillfeather Books",
  "Saltmarsh Insurance",
  "Ostrava Freight Cloud",
  "Pennywhistle Payments",
  "Glasshouse Agritech",
  "Northwick Civic Data",
] as const;

const systems = [
  "the booking platform",
  "the billing service",
  "the event pipeline",
  "the partner API",
  "the mobile back end",
  "the reporting warehouse",
  "the identity service",
  "the scheduling engine",
  "the search service",
  "the deployment tooling",
  "the on-call process",
  "the data import jobs",
] as const;

const actions = [
  "Led the migration of",
  "Redesigned",
  "Cut the failure rate of",
  "Introduced contract tests for",
  "Halved the response time of",
  "Wrote the runbooks for",
  "Mentored four engineers on",
  "Negotiated the delivery plan for",
  "Moved to managed Postgres",
  "Added tracing and alerts to",
  "Reduced the monthly cloud cost of",
  "Set the security review for",
] as const;

const outcomes = [
  "so releases went from monthly to daily without a rollback in the following two quarters",
  "which removed the weekly manual reconciliation the finance team had run for three years",
  "after measuring where time went and agreeing the target with the product manager first",
  "and documented the trade-offs so the next team could change it without asking",
  "while keeping the old interface running until every partner had moved",
  "then presented the result to the directors with the cost and the remaining risk",
] as const;

export interface PlanOutputCheckEvidence {
  readonly id: string;
  readonly text: string;
}

function evidenceItems(): readonly PlanOutputCheckEvidence[] {
  const items: PlanOutputCheckEvidence[] = [];
  employers.forEach((employer, role) => {
    systems.forEach((system, index) => {
      const action = actions[(index + role) % actions.length];
      const outcome = outcomes[(index * 5 + role) % outcomes.length];
      const figure = 12 + ((role * 7 + index * 13) % 60);
      const text = `${employer}, ${2006 + role * 2} to ${2008 + role * 2}. ${action} ${system}, used by ${figure} teams, ${outcome}. The work touched ${figure * 3} services and ran for ${3 + (index % 9)} months.`;
      items.push({ id: createHash("sha256").update(text).digest("hex"), text });
    });
  });
  return items;
}

const requirementTexts = [
  "Lead a team of six to ten engineers",
  "Own the architecture of a multi-tenant platform",
  "Run production systems with on-call responsibility",
  "Migrate legacy services without downtime",
  "Design and document public APIs for partners",
  "Reduce infrastructure cost with measured targets",
  "Introduce automated testing and continuous delivery",
  "Mentor engineers and run design reviews",
  "Work with product and finance on delivery plans",
  "Operate Postgres at scale",
  "Set up observability: tracing, metrics and alerts",
  "Lead security reviews and handle audits",
  "Present trade-offs and risk to senior leadership",
  "Experience in a regulated industry",
] as const;

export const planOutputCheckCase = Object.freeze({
  jobDescription:
    "Head of Platform Engineering at a fictional logistics company. You lead the platform team, own the architecture of a multi-tenant platform, keep production reliable, and work with product, finance and security on what the company builds next.",
  requirements: requirementTexts.map((text, index) => ({
    id: `requirement-${index + 1}`,
    text,
    priority: index < 5 ? ("critical" as const) : ("high" as const),
  })),
  evidence: evidenceItems(),
});
