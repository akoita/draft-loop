/**
 * Role-neutral wording for the model instructions (#3090, rollup #3086). The rules stay the
 * same; only their examples change, so a nurse, a salesperson or an electrician reads as
 * naturally as an engineer. Used from `canonical-candidate-profile-extraction-v10` and later; older versions keep their exact text.
 */

/** Replace one passage of a pinned prompt, failing loudly when the passage is gone. */
function replaceExactly(prompt: string, passage: string, replacement: string): string {
  if (!prompt.includes(passage)) {
    throw new Error(`Prompt passage not found: "${passage.slice(0, 60)}".`);
  }
  return prompt.split(passage).join(replacement);
}

/** The profile extraction rule that keeps an entry whole, with a role-neutral list. */
export function roleNeutralProfileEntryRule(rule: string): string {
  return replaceExactly(
    rule,
    "numbers, scope, technologies, and outcome",
    "numbers, scope, tools or methods, and outcome",
  );
}
