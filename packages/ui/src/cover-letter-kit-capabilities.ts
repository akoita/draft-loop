/**
 * What the cover letter writing kit screen can do (#3279). A host without them gets no kit screen.
 */
import type { AnnotatedDraftView } from "./cover-letter-annotated-contract.js";
import type {
  CoverLetterKitLoadResult,
  CoverLetterKitScopeInput,
  CoverLetterKitView,
  OwnCoverLetterDownloadInput,
  OwnCoverLetterSaveInput,
  OwnCoverLetterView,
} from "./cover-letter-kit-contract.js";

export interface CoverLetterKitCapabilities {
  /** The newest kit and the newest letter the person wrote beside it. */
  readonly load: (scope: CoverLetterKitScopeInput) => Promise<CoverLetterKitLoadResult>;
  /** Prepares a new kit; one metered model call on the host. */
  readonly prepare: (scope: CoverLetterKitScopeInput) => Promise<CoverLetterKitView>;
  /** Saves the person's letter as a new version; no model is called. */
  readonly saveLetter: (input: OwnCoverLetterSaveInput) => Promise<OwnCoverLetterView>;
  /** Saves the person's letter as a Word or PDF file, with no confirm step. */
  readonly downloadLetter: (input: OwnCoverLetterDownloadInput) => Promise<void>;
  /** The annotated draft's model letter (#3281); absent on a host without it. */
  readonly draft?: AnnotatedDraftCapabilities;
}

export interface AnnotatedDraftCapabilities {
  /** The newest cover letter a model drafted, or null before one exists; no model is called. */
  readonly load: (scope: CoverLetterKitScopeInput) => Promise<AnnotatedDraftView | null>;
  /** Drafts a cover letter; one metered model call on the host. */
  readonly prepare: (scope: CoverLetterKitScopeInput) => Promise<AnnotatedDraftView>;
}
