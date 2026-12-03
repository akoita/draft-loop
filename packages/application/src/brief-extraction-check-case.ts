import type { ListedResponsibility } from "./brief-extraction-coverage.js";

/*
 * A fictional job posting with nine responsibilities and six qualifications (#3387). The first
 * four responsibilities are build tasks; the last five are about measuring, auditing, deciding and
 * team practice, the kind an extraction is most likely to leave out. The employer, the product
 * and every line are invented.
 */

const responsibilities: readonly ListedResponsibility[] = [
  {
    id: "route-planning",
    line: "Design and build the route-planning services that assign parcels to drivers each morning.",
  },
  {
    id: "dispatch-api",
    line: "Operate the dispatch API in production and keep it within its latency targets.",
  },
  {
    id: "data-pipelines",
    line: "Build data pipelines that feed live traffic and depot events into the planner.",
  },
  {
    id: "partner-interfaces",
    line: "Integrate carrier and customs partners through documented, versioned interfaces.",
  },
  {
    id: "route-measures",
    line: "Define the measures that show whether a planned route was a good one, and improve them over time.",
  },
  {
    id: "depot-data-audit",
    line: "Audit the depot data the planner relies on and report what is missing.",
  },
  {
    id: "fix-ranking",
    line: "Turn incident reviews and driver complaints into a ranked list of fixes.",
  },
  {
    id: "codebase-health",
    line: "Keep the codebase healthy: write tests, review changes and document decisions.",
  },
  {
    id: "team-conventions",
    line: "Set coding and review conventions with the other engineers on the team.",
  },
];

const qualifications: readonly string[] = [
  "Five or more years building backend services in Go or Java.",
  "Production experience with PostgreSQL and an event stream such as Kafka.",
  "Experience running services on Kubernetes with on-call duty.",
  "A record of measuring and improving service reliability.",
  "Clear written communication with engineers and operations staff.",
  "Working proficiency in English; Dutch is a plus.",
];

const bullets = (lines: readonly string[]): string => lines.map((line) => `- ${line}`).join("\n");

const text = [
  "Senior Platform Engineer, Dispatch Systems",
  "Harbourline Parcel, Rotterdam, hybrid",
  "",
  "About the team",
  "Harbourline Parcel moves 40,000 parcels a day across the Benelux. The Dispatch Systems team owns the software that plans routes and tells drivers where to go next.",
  "",
  "What you will do",
  bullets(responsibilities.map(({ line }) => line)),
  "",
  "What we are looking for",
  bullets(qualifications),
  "",
  "What we offer",
  bullets(["30 days of leave and a public transport pass.", "A yearly training budget."]),
  "",
].join("\n");

/** The posting text and the responsibilities and qualifications it lists. */
export const nineResponsibilityPosting = Object.freeze({
  text,
  responsibilities,
  qualifications,
});
