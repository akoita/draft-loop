/**
 * Bridge contract for the cover letter writing kit screen (#3279). The host prepares a kit (the
 * material for the person to write their own letter: requirements with the facts that prove
 * them, opening angles and an outline as notes, dated employer facts, phrases to avoid), keeps the
 * person's own letter as a new version beside it and downloads that letter as Word or PDF. Hosts
 * without a kit leave these capabilities out, and the screen is not offered.
 */

import type { ExportTemplate } from "./export-template.js";

export interface CoverLetterKitFactView {
  readonly factId: string;
  readonly text: string;
}

export interface CoverLetterKitView {
  /** The saved kit's id; the person's letter is saved based on it. */
  readonly id: string;
  readonly createdAt: string;
  /** The model that prepared the kit, for the screen's provenance line. */
  readonly model: string;
  readonly requirements: readonly {
    readonly requirementId: string;
    readonly text: string;
    readonly facts: readonly CoverLetterKitFactView[];
  }[];
  readonly angles: readonly {
    readonly note: string;
    readonly factIds: readonly string[];
    readonly findingIds: readonly string[];
  }[];
  readonly employerFacts: readonly {
    readonly findingId: string;
    readonly text: string;
    readonly publishedOn: string;
  }[];
  readonly outline: readonly {
    readonly paragraph: number;
    readonly purpose: string;
    readonly requirementIds: readonly string[];
    readonly factIds: readonly string[];
    readonly findingIds: readonly string[];
  }[];
  readonly avoid: readonly string[];
}

/** A letter the person wrote in their own words, one entry per paragraph. */
export interface OwnCoverLetterView {
  readonly id: string;
  readonly createdAt: string;
  readonly paragraphs: readonly string[];
}

export interface CoverLetterKitScopeInput {
  readonly workspaceId: string;
  readonly applicationId: string;
}

export interface OwnCoverLetterSaveInput extends CoverLetterKitScopeInput {
  /** The kit, or the person's earlier letter, this version follows. */
  readonly basedOn: string;
  readonly paragraphs: readonly string[];
}

export interface OwnCoverLetterDownloadInput extends CoverLetterKitScopeInput {
  readonly letterId: string;
  readonly format: "docx" | "pdf";
  readonly template: ExportTemplate;
}

/** The newest kit and the newest letter the person wrote, when there are any. */
export interface CoverLetterKitLoadResult {
  readonly kit: CoverLetterKitView | null;
  readonly letter: OwnCoverLetterView | null;
}

export interface CoverLetterKitPrepareResult {
  readonly kit: CoverLetterKitView;
}

export interface OwnCoverLetterSaveResult {
  readonly letter: OwnCoverLetterView;
}

export interface OwnCoverLetterDownloadResult {
  readonly letterId: string;
}

/** A letter holds at most ten paragraphs of 4,000 characters, as any saved cover letter. */
export const maximumOwnLetterParagraphs = 10;
export const maximumOwnLetterParagraphCharacters = 4_000;
