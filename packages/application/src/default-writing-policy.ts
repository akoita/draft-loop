/**
 * The writing policy every new real workspace starts with. It is written in the
 * ordinary directive format, so a candidate can read it, replace it with
 * `policy activate`, and see its version recorded on every run.
 */
export const defaultWritingPolicyContent = `# Default CV writing policy

Redakloop applies this policy to new workspaces. Edit it to make it yours.

Tone: professional
Verbosity: concise
Page target: two-page
Anti-formulaic defaults: enabled

## Rules

- No em dashes.
- State facts exactly as the sources do. Do not round up, exaggerate, or add numbers the sources do not contain.
- Distinguish employment, consulting assignments, training, certifications, open-source work and personal projects, and attribute client work to the employer that placed the candidate.
- Keep every certification listed in the sources unless the candidate removes it; reorder them for relevance.
- Lead with the most relevant recent work for the target role.
- Prefer the job post's own names for skills and section headings where that is accurate.
- Write accomplishment bullets that say what was built or changed and how, not lists of technologies.
- Leave out personal circumstances such as health, family, salary and reasons for leaving a job.
`;
