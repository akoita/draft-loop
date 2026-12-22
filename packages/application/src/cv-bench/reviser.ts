import { type BenchCase, benchSubjects } from "./case.js";
import { draftBlocks } from "./critic.js";
import { record, records } from "./json-input.js";
import type { BenchCall, BenchRecord } from "./model-calls.js";
import { accomplishmentBlock } from "./writer.js";

/*
 * The scripted reviser. For each finding it adds the accomplishment the message names under its
 * role, or removes the line a claim finding rejects; it changes nothing it was not asked to.
 */

type Edit = BenchRecord;

const edit = (fields: Edit): Edit => ({
  blockId: null,
  sectionId: null,
  afterBlockId: null,
  block: null,
  findingIds: [],
  ...fields,
});

export function reviseDraft(
  value: BenchCase,
  call: BenchCall,
): { readonly edits: readonly Edit[] } {
  const artifact = record(call.input.currentArtifact);
  const sections = records(artifact.sections);
  const blocks = draftBlocks(artifact);
  const subjects = benchSubjects(value);
  const accomplishments = subjects.flatMap((subject) =>
    subject.accomplishments.map((item) => ({ item, subject })),
  );
  const states = (text: string) => blocks.some((block) => String(block.text).includes(text));
  const edits = new Map<string, Edit>();
  for (const finding of records(call.input.findings)) {
    const findingIds = finding.id === undefined ? [] : [finding.id];
    const message = String(finding.message);
    for (const { item, subject } of accomplishments) {
      if (!message.includes(item.text) || states(item.text)) continue;
      const heading = blocks.find(({ text }) => String(text).startsWith(subject.placing[0] ?? ""));
      const section = sections.find((entry) => records(entry.blocks).includes(heading ?? {}));
      if (heading === undefined || section === undefined) continue;
      edits.set(
        item.id,
        edit({
          op: "insert",
          sectionId: section.id,
          afterBlockId: heading.id,
          block: accomplishmentBlock(item, call),
          findingIds,
        }),
      );
    }
    const rejected =
      finding.severity === "error" && finding.claimId !== undefined
        ? blocks.find(({ claimIds }) =>
            (claimIds as readonly unknown[] | undefined)?.includes(finding.claimId),
          )
        : undefined;
    if (rejected !== undefined) {
      edits.set(String(rejected.id), edit({ op: "delete", blockId: rejected.id, findingIds }));
    }
  }
  if (edits.size === 0) {
    // A patch needs one edit: restate a line as it stands.
    const kept = accomplishments.find(({ item }) =>
      blocks.some(({ type, text }) => type === "bullet" && text === item.text),
    );
    const block = blocks.find(({ type, text }) => type === "bullet" && text === kept?.item.text);
    if (kept !== undefined && block !== undefined) {
      edits.set(
        "restated",
        edit({ op: "replace", blockId: block.id, block: accomplishmentBlock(kept.item, call) }),
      );
    }
  }
  return { edits: [...edits.values()] };
}
