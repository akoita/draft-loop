import {
  type AuthorRevisionEdit,
  authorRevisionEditSchema,
  type DraftArtifact,
  maximumAuthorRevisionEdits,
} from "@draft-loop/schemas";

/*
 * Reading a targeted revision patch edit by edit (#4072).
 *
 * The request's output schema cannot say which members go with which operation, so a model can
 * follow it and still return an insert that also names a block, a delete that repeats the block it
 * removes, or one evidence id twice. Refusing the whole patch for one such edit paid for the call
 * and then for a full rewrite. A member that means nothing for its operation is cleared, a missing
 * one is filled where the draft settles it, and only an edit that still says nothing usable is
 * left out and counted.
 */

/** The edits a patch holds, and how many of them could not be read. */
export type RevisionPatchReading =
  | {
      readonly ok: true;
      readonly edits: readonly AuthorRevisionEdit[];
      readonly unreadableEdits: number;
    }
  | { readonly ok: false; readonly reason: "malformed-patch" | "empty-patch" };

type DraftSections = Pick<DraftArtifact, "sections">;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function texts(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? [...new Set(value.map(text).filter((entry) => entry !== null))]
    : [];
}

function readBlock(value: unknown): unknown {
  if (!isRecord(value)) return null;
  const claims = Array.isArray(value.claims) ? value.claims.filter(isRecord) : value.claims;
  return {
    type: value.type,
    text: value.text,
    claims: Array.isArray(claims)
      ? claims.map((claim) => ({
          text: claim.text,
          substantive: claim.substantive,
          evidenceChunkIds: texts(claim.evidenceChunkIds),
        }))
      : claims,
  };
}

/** An insert's place: its section, else the section of the block it names, after that block. */
function insertPlace(
  edit: Readonly<Record<string, unknown>>,
  draft: DraftSections,
): { readonly sectionId: string | null; readonly afterBlockId: string | null } {
  const afterBlockId = text(edit.afterBlockId) ?? text(edit.blockId);
  const holder = draft.sections.find(({ blocks }) => blocks.some(({ id }) => id === afterBlockId));
  return { sectionId: text(edit.sectionId) ?? holder?.id ?? null, afterBlockId };
}

function readEdit(value: unknown, draft: DraftSections): AuthorRevisionEdit | undefined {
  const asWritten = authorRevisionEditSchema.safeParse(value);
  if (asWritten.success) return asWritten.data;
  if (!isRecord(value)) return undefined;
  const { op } = value;
  const read = authorRevisionEditSchema.safeParse({
    op,
    ...(op === "insert"
      ? { blockId: null, ...insertPlace(value, draft) }
      : { blockId: text(value.blockId), sectionId: null, afterBlockId: null }),
    block: op === "delete" ? null : readBlock(value.block),
    findingIds: texts(value.findingIds),
  });
  return read.success ? read.data : undefined;
}

/** Read the edits of a patch written against `draft`, leaving out only those that say nothing. */
export function readAuthorRevisionPatch(
  output: unknown,
  draft: DraftSections,
): RevisionPatchReading {
  if (!isRecord(output) || !Array.isArray(output.edits)) {
    return { ok: false, reason: "malformed-patch" };
  }
  if (output.edits.length === 0) return { ok: false, reason: "empty-patch" };
  const edits = output.edits
    .map((edit) => readEdit(edit, draft))
    .filter((edit) => edit !== undefined)
    .slice(0, maximumAuthorRevisionEdits);
  if (edits.length === 0) return { ok: false, reason: "malformed-patch" };
  return { ok: true, edits, unreadableEdits: output.edits.length - edits.length };
}
