import { type BenchCase, type BenchJob, benchSubjects } from "./case.js";
import { type CriticBehaviour, checkOmissions, critique, recruiterReview } from "./critic.js";
import { records } from "./json-input.js";
import type { BenchAnswer } from "./model-calls.js";
import { acceptPlan, planApplication } from "./planner.js";
import { reviseDraft } from "./reviser.js";
import { type WriterBehaviour, writeDraft, writeEdits } from "./writer.js";

/*
 * The scenarios: one named way a review has gone wrong with real models, or could. Each scripts
 * the writer and the critic; everything between their answers and the finished draft is the
 * real pipeline.
 */

export interface BenchScenario {
  readonly id: string;
  /** What the models do, in one line. */
  readonly about: string;
  /** Which of the case's jobs is reviewed; the first when absent. */
  readonly job?: "last";
  readonly roleDates?: BenchCase["roleDates"];
  /** The writer's behaviour on its nth whole draft of the review, from 1. */
  readonly writer?: (draft: number, value: BenchCase) => WriterBehaviour;
  /** The critic's behaviour on its nth reading of the review, from 1. */
  readonly critic?: (reading: number, job: BenchJob) => CriticBehaviour;
}

// The scenarios name roles and accomplishments by their place in the case, so they fit any case.

/** The newest role keeps two accomplishments; Education and Skills are gone. */
const thinDraft = (_draft: number, value: BenchCase): WriterBehaviour => ({
  omitAccomplishments: (value.roles[0]?.accomplishments ?? []).slice(2).map(({ id }) => id),
  omitSections: ["Education", "Skills"],
});

/** The first accomplishment with a figure, stated with another one. */
function overstatedFigure(value: BenchCase): WriterBehaviour {
  const measured = benchSubjects(value)
    .flatMap(({ accomplishments }) => accomplishments)
    .find(({ text }) => /\d/u.test(text));
  return measured === undefined
    ? {}
    : { rewordings: { [measured.id]: measured.text.replace(/\d[\d,.]*/u, "97,531") } };
}

export const benchScenarios: readonly BenchScenario[] = [
  { id: "complete", about: "The writer states every selected accomplishment; nothing is raised." },
  {
    id: "thin-draft",
    about: "The newest role keeps two accomplishments, and Education and Skills are dropped.",
    writer: thinDraft,
    critic: () => ({ reportsOmissions: true }),
  },
  {
    id: "roles-left-out",
    about: "The draft drops three roles in a row.",
    writer: (_draft, { roles }) => ({ omitSubjects: roles.slice(1, 4).map(({ id }) => id) }),
    critic: () => ({ reportsOmissions: true }),
  },
  {
    id: "projects-left-out",
    about: "The draft has no Projects section although a project was selected.",
    writer: () => ({ omitSections: ["Projects"] }),
    critic: () => ({ reportsOmissions: true }),
  },
  {
    id: "summary-emptied",
    about: "The first two drafts hold a Summary the evidence does not support, and no other fault.",
    writer: (draft) =>
      draft <= 2
        ? { unsupportedSummary: "Principal scientist who led 45 researchers at Orbital Dynamics" }
        : {},
  },
  {
    id: "overstated-figure",
    about: "One line states a figure the evidence does not hold.",
    writer: (_draft, value) => overstatedFigure(value),
  },
  {
    id: "app-line-rejected",
    about: "The app adds the lines a thin draft lacks, and the critic rejects one of them.",
    writer: thinDraft,
    critic: (reading) => ({ rejectsAppLine: reading === 1 }),
  },
  {
    id: "critic-changes-mind",
    about: "Round 2's critic denies a requirement that round 1 found covered, its lines unchanged.",
    writer: thinDraft,
    critic: (reading, { requirements }) =>
      reading === 1
        ? { reportsOmissions: true }
        : {
            deniesRequirements: requirements
              .filter(({ metBy }) => metBy.length > 0)
              .slice(-1)
              .map(({ id }) => id),
          },
  },
  {
    id: "second-round-worse",
    about: "The critic rejects one line in round 1 and four in round 2.",
    critic: (reading) => ({ rejectsLines: reading === 1 ? 1 : 4 }),
  },
  {
    id: "mostly-gaps",
    about: "The case's last job, which asks mostly for things the candidate has never done.",
    job: "last",
  },
  {
    id: "dates-below-heading",
    about: "A faultless writer, with evidence that states role dates on the line below the role.",
    roleDates: "below-heading",
  },
];

/** A stranger with nothing to object to. */
const firstReading = {
  remembered: ["The work of the last job."],
  targets: "The job.",
  unproven: [],
  hardToRead: [],
  wouldCall: "yes",
  why: "The CV shows the job's main needs.",
};

/** The writer's and critic's answers for one scenario. */
export function scenarioAnswers(
  scenario: BenchScenario,
  value: BenchCase,
  job: BenchJob,
): BenchAnswer {
  // A critic reading starts with its omission calls, so readings count finished critiques.
  let readings = 0;
  return (call) => {
    switch (call.outputName) {
      case "application_plan":
        return planApplication(value, job, call);
      case "application_plan_review":
        return acceptPlan;
      case "author_artifact_proposal":
        return writeDraft(value, call, scenario.writer?.(call.attempt, value));
      case "cv_edits":
        return writeEdits(value, call, scenario.writer?.(call.attempt, value));
      case "line_reading":
        return {
          lines: records(call.input.lines).map(({ id }) => ({ id, problems: [] })),
        };
      case "author_revision_patch":
        return reviseDraft(value, call);
      case "omission_check":
        return checkOmissions(value, job, call, scenario.critic?.(readings + 1, job));
      case "draft_critique":
        readings += 1;
        return critique(value, job, call, scenario.critic?.(readings, job));
      case "first_reading":
        return firstReading;
      case "recruiter_review":
        // The early review inside the writer's step asks for no verdicts and ends no round.
        if (call.input.coverageJudgementRequests === undefined) {
          return recruiterReview(value, job, call, scenario.critic?.(readings + 1, job));
        }
        readings += 1;
        return recruiterReview(value, job, call, scenario.critic?.(readings, job));
      default:
        return undefined;
    }
  };
}
