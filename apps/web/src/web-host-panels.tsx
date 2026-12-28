import type { ApiClient, ApiSchemas } from "@draft-loop/client-core/api-client";
import type { HostPanels } from "@draft-loop/ui/host-panels";
import { AccountSettingsSlot } from "./account-settings.js";
import { ApplicationMaterialSection } from "./application-material.js";
import { CodingAgentsSection } from "./coding-agents.js";
import { droppedFile } from "./dropped-file.js";
import { EvidenceAdvanced } from "./evidence-advanced.js";
import { EvidenceSections, StoragePermissionPanel } from "./evidence-panels.js";
import { HomeWorkJournal } from "./home-work-journal.js";
import { PreferenceSuggestionsSection } from "./preference-suggestions.js";
import { ReviewShare } from "./review-share.js";
import { StartPanel } from "./start-panels.js";

/**
 * What the web adds to the shared screens. In sign-in mode, where the server enforces consent and
 * credits, the storage permission above the Career evidence and the consent and credit cost in
 * the Start dialog, and sharing a review with other accounts; in both modes the evidence page's file checks, private-section rules, the work
 * journal review (#2024, both modes since #2783) and its waiting notes on Home (#2151); on
 * every application, the prepare panel for a cover letter or interview questions (#2217); and
 * the writing preferences suggested from review choices and Agents (#2439), with the work
 * journal's switch (#2625), in Settings; and the review's preview of the file an export would save (#2498).
 */
export function webHostPanels(
  client: ApiClient,
  mode: "owner" | "sign-in",
  workspace: ApiSchemas["Workspace"] | undefined,
): HostPanels {
  return {
    ...(mode === "sign-in"
      ? {
          evidenceBefore: ({ onDone }) => (
            <StoragePermissionPanel client={client} workspace={workspace} onDone={onDone} />
          ),
          accountSettings: () => <AccountSettingsSlot />,
          reviewShare: (context) => <ReviewShare client={client} {...context} />,
          startDialog: (context) => <StartPanel client={client} {...context} />,
        }
      : {}),
    offerDroppedFile: droppedFile.offer,
    workspaceSettings: ({ openEvidence }) => (
      <>
        <PreferenceSuggestionsSection client={client} />
        <CodingAgentsSection client={client} mode={mode} openEvidence={openEvidence} />
      </>
    ),
    application: ({ applicationId, coverLetterKit }) => (
      <ApplicationMaterialSection
        client={client}
        applicationId={applicationId}
        coverLetterKit={coverLetterKit}
      />
    ),
    // The career interview is in the evidence panels in both modes (#2735), so an empty record
    // may start there (#2734).
    careerConversation: true,
    evidenceAdvanced: ({ revision, setNote }) => (
      <EvidenceAdvanced client={client} revision={revision} setNote={setNote} />
    ),
    evidenceAfter: ({ revision, openSettings, openProfile, onChanged }) => (
      <EvidenceSections
        client={client}
        revision={revision}
        workJournal
        liveVoice
        openSettings={openSettings}
        openProfile={openProfile}
        onChanged={onChanged}
      />
    ),
    homeEvidence: ({ openEvidence }) => (
      <HomeWorkJournal client={client} openEvidence={openEvidence} />
    ),
    exportPreview: ({ workspaceId, runId, format, template }) =>
      client.call("POST /v1/workspaces/{workspaceId}/runs/{runId}/export-preview", {
        path: { workspaceId, runId },
        body: format === "markdown" ? { format } : { format, templateId: template },
      }),
  };
}
