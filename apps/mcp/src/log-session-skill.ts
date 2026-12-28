/**
 * The `/log-session` skill (#3452): "journal this" records the current session's concluded work,
 * with or without a pull request, by the four tests of the work journal guide. The plugins ship
 * the same text, and `init` writes it beside `/log-work`.
 */
export const logSessionSkill = `---
name: log-session
description: Record what this session resolved or explained (a fix, a diagnosis, a working setup or a decision, with or without a pull request) in the Redakloop work journal, for the candidate's review. Use when the candidate says "journal this".
---

# Log this session's work

Use this when the candidate says "journal this", "log this session" or similar, or when a work journal checkpoint asks.

1. Name the topics this session worked on, and for each one what it came to: shipped, a fix verified, a root cause confirmed, a setup working end to end, a decision written down, or still open.
2. Keep a topic only if all four tests of \`draftloop://work-journal/guide\` hold: a skill a job asks for; closed with proof; the candidate framed the problem, chose between options or did hands-on steps; and not recorded yet. Drop open or abandoned work and routine chores.
3. Call \`list_work\` for the project. A pending note on the same topic is amended with \`amends\`, not filed again. If the answer names this repository under \`repositories_read\`, Redakloop reads its merged changes itself: for merged work, record only what they cannot show, such as the candidate's reasons, own part or a measured result.
4. Call \`record_work\` once per remaining topic:
   - \`outcome\`: \`shipped\`, \`fixed\`, \`diagnosed\`, \`configured\` or \`decided\`, and \`verified_by\` in one sentence unless it shipped.
   - \`dedupe_key\`: \`topic:<repository or project>/<short-slug>\`.
   - The summary as career evidence: the problem, what the candidate decided or did in plain words, and the result or scale.
   - \`visibility\`: \`private\` unless the repository is public. Ask the candidate when their role is unclear.
5. Say in one line per note what you recorded; the notes wait for the candidate's review in Redakloop. If nothing passes, say so in one line.

Never include keys, tokens, passwords, customer or personal data, private document text, host names, IP addresses, cloud project, bucket or account names, log lines, or an employer's confidential incident details. Describe the system's shape and scale instead.
`;
