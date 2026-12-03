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

/*
 * A second fictional posting, shaped like a real one: about 4,500 characters, long sections around
 * the lists, statements of what the team cares about, and nine responsibilities several of which
 * share a theme (measuring, data, team practice). An extraction that selects or folds similar
 * lines leaves some of these out.
 */

const longResponsibilities: readonly ListedResponsibility[] = [
  {
    id: "import-jobs",
    line: "Improve the jobs that import, clean and store hospital staffing records, so that planning always runs on current data.",
  },
  {
    id: "ward-features",
    line: "Build the scheduling features that nurses and ward managers use every day, working from user research with our product designer.",
  },
  {
    id: "engineering-standard",
    line: "Raise the standard of engineering in the team through careful reviews, useful tests and readable code.",
  },
  {
    id: "rota-checks",
    line: "Design and develop ways to check that a generated rota is fair, legal and workable before it reaches a ward.",
  },
  {
    id: "failed-rotas",
    line: "Investigate rotas that went wrong in practice and work out where the planner's rules broke down.",
  },
  {
    id: "rota-indicators",
    line: "Define the indicators that tell us whether rotas are getting better or worse, and keep them honest as the product changes.",
  },
  {
    id: "team-direction",
    line: "Take part in deciding how the team works: its methods, its tooling and the technical direction it follows.",
  },
  {
    id: "contract-data-review",
    line: "Review the contract and absence data the planner reads, and point out what is missing or out of date.",
  },
  {
    id: "feedback-loop",
    line: "Feed test results, ward feedback and what we observe in live use back into the planner's rules.",
  },
];

const longQualifications: readonly string[] = [
  "Six or more years of backend engineering, including services that other teams depend on.",
  "Strong Python or Kotlin, and solid SQL on a relational database such as PostgreSQL.",
  "Experience with constraint solving, optimisation or rule engines in a production product.",
  "A habit of measuring your own work and changing course when the numbers say so.",
  "Experience working directly with users, support staff or operations to understand a problem.",
  "Fluent written English; Swedish or Finnish is welcome but not required.",
];

const longText = [
  "# Senior Backend Engineer, Scheduling",
  "",
  "Company: Lindqvist Care Systems",
  "",
  "Get to know us",
  "",
  "Lindqvist Care Systems makes rota software for hospitals and care homes in the Nordic countries. A ward manager used to spend two working days a month building a rota by hand, balancing contracts, rest rules, skills and the wishes of thirty colleagues. Our planner proposes a rota in a few minutes, explains the choices it made, and lets the manager adjust it. Around 400 wards use it today, and the people on those wards notice at once when it gets something wrong.",
  "",
  "We are 85 people in Gothenburg, Tampere and at home. We have been profitable since 2023 and we grow at the pace our customers can absorb.",
  "",
  "We release every week, and every engineer talks to a ward at least once a quarter.",
  "",
  "Location:",
  "Gothenburg or Tampere, hybrid, or remote within the Nordic time zones.",
  "",
  "The team",
  "",
  "The Scheduling team owns the planner: the rules, the solver that applies them and the data they read. It is six engineers, a product designer and a former ward manager who keeps us honest.",
  "",
  "A rota that is legal but unfair is a failed rota. Measuring rota quality is central to how the team works, and we would rather ship a smaller change we can measure than a larger one we cannot.",
  "",
  "What we want above all is planning that ward managers trust enough to stop double-checking. That trust is earned slowly and lost quickly, so the team spends as much time on finding out why a rota disappointed someone as on building new features. You will join at a point where the planner works well for ordinary wards and struggles with unusual ones: night-heavy units, wards that share staff, and long absences.",
  "",
  "##### What you'll do",
  "",
  bullets(longResponsibilities.map(({ line }) => line)),
  "",
  "What you'll bring",
  "",
  bullets(longQualifications),
  "",
  "##### Our hiring process",
  "",
  bullets([
    "Step 1: a 30-minute call with our recruiter",
    "Step 2: a 45-minute conversation with the team lead",
    "Step 3: a 90-minute technical session on a planning problem",
    "Step 4: a 45-minute final conversation with our CTO",
  ]),
  "",
  "We answer every application within ten working days, and we tell you why if we do not go further.",
  "",
  "What we offer",
  "",
  "A salary in line with our published bands, reviewed every year, and a share option plan for every permanent employee from the first day.",
  "",
  "Thirty days of paid leave, and the week between Christmas and New Year on top of that.",
  "",
  "A pension contribution above the collective agreement, and private health cover for you and your family.",
  "",
  "A yearly budget for courses, books and conferences that you decide how to spend.",
  "",
  "Parental leave topped up to full salary for six months, whoever you are in the family, and a gradual return afterwards if you want one.",
  "",
  "A home-office allowance, and a desk in Gothenburg or Tampere whenever you want it.",
  "",
  "Two team gatherings a year, one in each city, with travel and lodging paid.",
  "",
  "Lindqvist Care Systems welcomes applicants of every background. If you need an adjustment at any step of the process, tell our recruiter and we will arrange it. We do not use automated screening: a person reads every application.",
  "",
].join("\n");

/** The longer posting: same counts, real-posting shape, responsibilities that share themes. */
export const longNineResponsibilityPosting = Object.freeze({
  text: longText,
  responsibilities: longResponsibilities,
  qualifications: longQualifications,
});

/** The check's cases by name. */
export const briefExtractionCheckCases = Object.freeze({
  short: nineResponsibilityPosting,
  long: longNineResponsibilityPosting,
});
