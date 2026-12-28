import { createContext, type ReactNode, useContext } from "react";
import type { CoverLetterKitCapabilities } from "./cover-letter-kit-capabilities.js";
import type { LoadExportPreview } from "./export-preview.js";
import type { StartModelProfiles } from "./start-confirmation.js";

/**
 * Panels a host adds to the shared screens. Every slot is optional and renders nothing when the
 * host leaves it out, so a host without extras, such as the desktop, shows the screens unchanged.
 */
export interface HostPanels {
  /**
   * True when `evidenceAfter` shows the career interview, so the screens may offer to start an
   * empty career record from a conversation (#2734).
   */
  readonly careerConversation?: boolean;
  /**
   * Shown above the Career evidence card, such as a consent the host must record first. Once it
   * calls `onDone(true)` the page shows it below the documents instead, as a reminder.
   */
  readonly evidenceBefore?: (context: EvidenceBeforeContext) => ReactNode;
  /**
   * Hands the host a file dropped on the Career evidence card, or `null` to forget it: the next
   * file import takes it instead of opening the file picker. Without it the card takes no drop.
   */
  readonly offerDroppedFile?: (file: File | null) => void;
  /**
   * Shown below the Career evidence page's knowledge panel. `revision` changes whenever the page
   * changes the knowledge selection or adds files, so the panel can read its data again.
   * `openSettings` opens Settings, when the screens offer it.
   */
  readonly evidenceAfter?: (context: EvidenceAfterContext) => ReactNode;
  /**
   * Shown inside the Career evidence card's Advanced options, such as rules on what a model may
   * read. `setNote` puts a short text on the folded line while a choice inside is not the default.
   */
  readonly evidenceAdvanced?: (context: EvidenceAdvancedContext) => ReactNode;
  /**
   * Shown in the Start confirmation above its buttons, such as a consent and the run's cost.
   * `applicationId` is the application the run belongs to, when the screen knows it. While the
   * panel holds a reason through `setBlockedReason`, Start stays disabled and shows it; pass
   * `null` to lift it.
   */
  readonly startDialog?: (context: StartDialogContext) => ReactNode;
  /**
   * Shown inside Home's Career evidence card, such as the work journal notes that wait for review.
   * `openEvidence` opens the Career evidence page.
   */
  readonly homeEvidence?: (context: HomeEvidenceContext) => ReactNode;
  /** Shown under an application's header, such as drafting its cover letter (#2217). */
  readonly application?: (context: ApplicationPanelContext) => ReactNode;
  /**
   * A group of Settings, such as suggested preferences (#2265).
   * `openEvidence` opens the Career evidence page.
   */
  readonly workspaceSettings?: (context: HomeEvidenceContext) => ReactNode;
  /** The person's account and data, as the last group of Settings (#4040). */
  readonly accountSettings?: () => ReactNode;
  /**
   * Reads the file an export would save without saving it, for the review's Preview (#2498).
   * Without it the review offers no preview.
   */
  readonly exportPreview?: LoadExportPreview;
  /**
   * Shown beside Copy and Download on the draft under review, such as an icon that shares the
   * review read-only with other accounts. A host with no other accounts leaves it out.
   */
  readonly reviewShare?: (context: ReviewShareContext) => ReactNode;
}

/** What the host's sharing control on the draft under review is given. */
export interface ReviewShareContext {
  readonly runId: string;
  /** The version on screen. */
  readonly version: number;
  /** The draft has text typed but not saved, which a shared copy would not hold. */
  readonly unsaved: boolean;
}

/** What the host's panel above the Career evidence card is given. */
export interface EvidenceBeforeContext {
  /** Says whether the host still needs the person here. */
  readonly onDone: (done: boolean) => void;
}

/** What the host's panel below the Career evidence page's knowledge panel is given. */
export interface EvidenceAfterContext {
  readonly revision: number;
  readonly openSettings?: (() => void) | undefined;
  /** Opens the Career profile page; absent where the host has no profile workflow. */
  readonly openProfile?: (() => void) | undefined;
  /** Tells the screens the panel changed the knowledge selection or its files, to read again. */
  readonly onChanged?: (() => void) | undefined;
}

/** What the host's panel in the Career evidence card's Advanced options is given. */
export interface EvidenceAdvancedContext {
  readonly revision: number;
  readonly setNote: (note: string | null) => void;
}

/** What the host's panel on an application is given. */
export interface ApplicationPanelContext {
  readonly applicationId: string;
  /** The writing kit screen's commands (#3279), when the host offers them. */
  readonly coverLetterKit?: CoverLetterKitCapabilities | undefined;
}

/** What the host's panels on Home, in the Career evidence card and Settings, are given. */
export interface HomeEvidenceContext {
  readonly openEvidence: () => void;
}

/** What the host's Start confirmation panel is given. */
export interface StartDialogContext {
  readonly applicationId: string | null;
  readonly setBlockedReason: (reason: string | null) => void;
  /** The exact pair the start will name, so the host prices that pair (#4136). */
  readonly modelProfiles?: StartModelProfiles | undefined;
  /**
   * Applies a model preset to the workspace from inside the dialog, as Settings would (#2864), so
   * the dialog's model lines follow. Absent when the screens cannot change models here.
   */
  readonly applyModelPreset?: ((presetId: string) => Promise<boolean>) | undefined;
}

/** The host's panels; none until a host provides them. */
export const HostPanelsContext = createContext<HostPanels>({});

/** The host's panel above the Career evidence card; nothing without one. */
export function HostEvidenceBefore(context: EvidenceBeforeContext) {
  return useContext(HostPanelsContext).evidenceBefore?.(context) ?? null;
}

/** How the host takes a dropped file, or undefined where it takes none. */
export function useOfferDroppedFile(): HostPanels["offerDroppedFile"] {
  return useContext(HostPanelsContext).offerDroppedFile;
}

/** The host's panel below the Career evidence page's knowledge panel; nothing without one. */
export function HostEvidenceAfter(context: EvidenceAfterContext) {
  return useContext(HostPanelsContext).evidenceAfter?.(context) ?? null;
}

/** The host's panel in the Career evidence card's Advanced options, or undefined without one. */
export function useHostEvidenceAdvanced(): HostPanels["evidenceAdvanced"] {
  return useContext(HostPanelsContext).evidenceAdvanced;
}

/** The host's panel in the Start confirmation; nothing without one. */
export function HostStartDialog(context: StartDialogContext) {
  return useContext(HostPanelsContext).startDialog?.(context) ?? null;
}

/** The host's panel in Home's Career evidence card; nothing without one. */
export function HostHomeEvidence(context: HomeEvidenceContext) {
  return useContext(HostPanelsContext).homeEvidence?.(context) ?? null;
}

/** The host's panel under an application's header; nothing without one. */
export function HostApplicationPanel(context: ApplicationPanelContext) {
  return useContext(HostPanelsContext).application?.(context) ?? null;
}

/**
 * Asks the host's application panel to unfold and scroll into view (#2578): the review's toolbar
 * sends it and the panel listens on the window, so neither imports the other.
 */
export const openApplicationPanelEvent = "draft-loop:open-application-panel";

export function requestApplicationPanel(): void {
  globalThis.dispatchEvent?.(new Event(openApplicationPanelEvent));
}

/** Whether the host offers an application panel, so the review can point to it. */
export function useHasApplicationPanel(): boolean {
  return useContext(HostPanelsContext).application !== undefined;
}

/** The host's panel in Settings; nothing without one. */
export function HostWorkspaceSettings(context: HomeEvidenceContext) {
  return useContext(HostPanelsContext).workspaceSettings?.(context) ?? null;
}

/** The host's groups of Settings, so the page lists only those the host has. */
export function useHostSettings(): Pick<HostPanels, "workspaceSettings" | "accountSettings"> {
  return useContext(HostPanelsContext);
}

/** The host's export preview reader, or undefined when the host offers no preview (#2498). */
export function useExportPreview(): LoadExportPreview | undefined {
  return useContext(HostPanelsContext).exportPreview;
}

/** The host's sharing control on the draft under review; nothing without one. */
export function HostReviewShare(context: ReviewShareContext) {
  return useContext(HostPanelsContext).reviewShare?.(context) ?? null;
}
