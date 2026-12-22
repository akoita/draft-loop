import { type BenchCase, type BenchJob, benchSubjects } from "./case.js";
import { record, records } from "./json-input.js";
import type { BenchCall } from "./model-calls.js";

/* The scripted application plan: one theme per requirement the case can meet, one for a gap. */

const maximumThemes = 5;
const minimumThemes = 3;

export function planApplication(value: BenchCase, job: BenchJob, call: BenchCall) {
  const texts = new Map(
    benchSubjects(value).flatMap(({ accomplishments }) =>
      accomplishments.map(({ id, text }) => [id, text] as const),
    ),
  );
  const evidence = records(call.input.retrievedEvidence);
  const requirementIds = new Map(
    records(record(call.input.context).requirements).map(({ id, text }) => [text, id]),
  );
  const themes = job.requirements
    .map((requirement) => {
      const evidenceChunkIds = requirement.metBy
        .flatMap((id) =>
          evidence.filter(({ text }) => String(text).includes(texts.get(id) ?? id)).slice(0, 1),
        )
        .map(({ id }) => id)
        .slice(0, 6);
      return {
        title: requirement.text,
        rationale: "The posting asks for it.",
        requirementIds: [requirementIds.get(requirement.text)].filter((id) => id !== undefined),
        evidenceChunkIds,
        gap: evidenceChunkIds.length === 0,
      };
    })
    .sort((left, right) => Number(left.gap) - Number(right.gap))
    .slice(0, maximumThemes);
  const met = themes.flatMap(({ gap, title }, index) =>
    gap ? [] : [{ text: title, themeRank: index + 1 }],
  );
  // The plan needs three core areas even when the career meets fewer requirements.
  const [first] = met;
  const padding = first === undefined ? [] : Array.from({ length: minimumThemes }, () => first);
  const coreAreas = met.length < minimumThemes ? [...met, ...padding].slice(0, minimumThemes) : met;
  return {
    themes,
    leads: { summaryAngle: `${job.role} with matching experience`, coreAreas },
    cuts: [],
  };
}

export const acceptPlan = { verdict: "accept", points: [] };
