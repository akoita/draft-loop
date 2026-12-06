import { readFileSync } from "node:fs";
import process from "node:process";

import { parseCasePack, scoreCasePackDraft } from "./case-pack-scorer.js";

/**
 * Score one draft against one case pack and print counts only (#3475):
 *
 *   pnpm eval:case-pack <pack.json> <draft.md> [findings-report.json]
 *
 * Real packs, drafts and reports stay outside the repository. The output holds ids and counts,
 * never draft or evidence text, so it can be pasted into an issue.
 */

const [packPath, draftPath, reportPath] = process.argv.slice(2);
if (packPath === undefined || draftPath === undefined) {
  process.stderr.write(
    "Usage: pnpm eval:case-pack <pack.json> <draft.md> [findings-report.json]\n",
  );
  process.exit(2);
}
const score = scoreCasePackDraft({
  pack: parseCasePack(JSON.parse(readFileSync(packPath, "utf8"))),
  draftMarkdown: readFileSync(draftPath, "utf8"),
  ...(reportPath === undefined
    ? {}
    : { findingsReport: JSON.parse(readFileSync(reportPath, "utf8")) as unknown }),
});
process.stdout.write(`${JSON.stringify(score, null, 2)}\n`);
