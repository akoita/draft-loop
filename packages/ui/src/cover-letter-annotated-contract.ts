/**
 * Bridge contract for the annotated draft on the Cover letter tab (#3281). The host reads the
 * newest cover letter a model drafted for the application, or drafts one when the person asks,
 * paragraph by paragraph with the facts each one cites. The screen builds its notes from that
 * without another model call, and saves only the person's own version through the writing kit's
 * save and download commands.
 */

export interface AnnotatedDraftParagraphView {
  readonly text: string;
  /** The approved facts from the career record this paragraph cites. */
  readonly facts: readonly { readonly factId: string; readonly text: string }[];
  /** The dated facts about the employer it cites. */
  readonly employerFacts: readonly { readonly findingId: string; readonly text: string }[];
}

export interface AnnotatedDraftView {
  /** The drafted letter's id; the person's first version is saved based on it. */
  readonly id: string;
  readonly createdAt: string;
  /** The model that drafted it, for the screen's provenance line. */
  readonly model: string;
  readonly paragraphs: readonly AnnotatedDraftParagraphView[];
}

/** The newest drafted letter, or null before one exists. */
export interface AnnotatedDraftLoadResult {
  readonly draft: AnnotatedDraftView | null;
}

export interface AnnotatedDraftPrepareResult {
  readonly draft: AnnotatedDraftView;
}
