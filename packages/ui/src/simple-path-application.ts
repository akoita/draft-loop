import { t } from "@lingui/core/macro";

import { proposedJobLanguage } from "./application-language.js";
import type { NewApplicationDraft } from "./new-application-model.js";

/** The longest name Redakloop takes from the job for the person. */
const nameLimit = 80;

function shorten(text: string): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length <= nameLimit ? flat : `${flat.slice(0, nameLimit - 1).trimEnd()}…`;
}

/**
 * The name Redakloop gives an application the person left unnamed (#3609): the job ad's first
 * line with words in it, the job page's site, or the attached file's name. It can be renamed
 * at any time.
 */
export function nameFromJob(draft: NewApplicationDraft): string {
  if (draft.jobKind === "file" && draft.jobFile !== null) {
    const base = draft.jobFile.name.replace(/\.[a-z0-9]+$/iu, "").replace(/[_-]+/gu, " ");
    if (base.trim() !== "") return shorten(base);
  }
  if (draft.jobKind === "url") {
    try {
      const host = new URL(draft.jobUrl.trim()).hostname.replace(/^www\./u, "");
      if (host !== "") return t`Job at ${host}`;
    } catch {
      // Not an address yet: the form says so before it can be created.
    }
  }
  if (draft.jobKind === "text") {
    const line = draft.jobText
      .split(/\r?\n/u)
      .map((candidate) => candidate.trim())
      .find((candidate) => (candidate.match(/\p{L}/gu)?.length ?? 0) >= 3);
    if (line !== undefined) return shorten(line);
  }
  return t`New application`;
}

/**
 * The draft as Redakloop completes it on the simple path: a name from the job when the person
 * gave none, and the job ad's language when the person kept the default one.
 */
export function simplePathDraft(
  draft: NewApplicationDraft,
  languageChoice: boolean,
): NewApplicationDraft {
  const name = draft.name.trim() === "" ? nameFromJob(draft) : draft.name;
  const proposal =
    languageChoice && draft.jobKind === "text" && draft.language === ""
      ? proposedJobLanguage(draft.jobText, draft.language)
      : undefined;
  return { ...draft, name, ...(proposal === undefined ? {} : { language: proposal }) };
}
