import type { ApiClient } from "@draft-loop/client-core/api-client";
import { AgentSetup } from "@draft-loop/ui/agent-setup";
import { type AgentTokenView, activeAgentTokens } from "@draft-loop/ui/agent-setup-model";
import { ApprovalEmailSetting } from "@draft-loop/ui/approval-email-setting";
import { useBrowserNotices } from "@draft-loop/ui/browser-notices";
import { BrowserNoticesSetting } from "@draft-loop/ui/browser-notices-setting";
import type { AssistantConnectionView } from "@draft-loop/ui/connected-agents";
import { SettingsFold } from "@draft-loop/ui/settings-fold";
import { AgentsFoldSummary, NotificationsFoldSummary } from "@draft-loop/ui/settings-summaries";
import {
  codingAgentsFragment,
  codingAgentsSectionId,
  workJournalFragment,
  workJournalPanelId,
} from "@draft-loop/ui/shared-link";
import { WorkJournalIntake } from "@draft-loop/ui/work-journal-intake";
import { pendingNoteCountLimit } from "@draft-loop/ui/work-journal-pending";
import { WorkWithoutPullRequestSetting } from "@draft-loop/ui/work-without-pull-request-setting";
import { t } from "@lingui/core/macro";
import { useCallback, useEffect, useState } from "react";
import { useRecordId } from "./record-context.js";
import { workJournalProblem } from "./work-journal.js";

/**
 * The web host's Agents and Notifications folds in Settings (#2439, #3633): issues scoped agent tokens,
 * lists and revokes them where the server says it issues them. In both modes it holds the work
 * journal's "Accept notes from agents" switch (#2625, signed-in accounts since #2783), with a
 * link to the notes that wait, and once it is on, the switch for notes about work without a pull
 * request (#3458). Signed-in accounts also see what their connected assistants may
 * spend (#2657), where the server keeps those limits.
 */
export function CodingAgentsSection({
  client,
  mode,
  openEvidence,
}: {
  readonly client: ApiClient;
  readonly mode: "owner" | "sign-in";
  /** Opens the Career evidence page, where the Work journal is. */
  readonly openEvidence?: (() => void) | undefined;
}) {
  const workspaceId = useRecordId();
  const [served, setServed] = useState<boolean | undefined>(undefined);
  const [tokens, setTokens] = useState<readonly AgentTokenView[] | undefined>(undefined);
  const [intake, setIntake] = useState<boolean | undefined>(undefined);
  const [withoutPullRequest, setWithoutPullRequest] = useState<boolean | undefined>(undefined);
  const [pending, setPending] = useState<number | undefined>(undefined);
  const [connections, setConnections] = useState<readonly AssistantConnectionView[] | undefined>(
    undefined,
  );
  const [open, setOpen] = useState(() => globalThis.location?.hash === codingAgentsFragment);
  // Undefined until read; null where the server sends no email to members (owner-token mode).
  const [approvalEmail, setApprovalEmail] = useState<boolean | null | undefined>(undefined);
  const [browserNotices, setBrowserNotices] = useBrowserNotices();

  const reloadTokens = useCallback(async () => {
    const listed = await client.call("GET /v1/workspaces/{workspaceId}/agent-tokens", {
      path: { workspaceId },
    });
    setTokens(listed.tokens);
  }, [client, workspaceId]);

  useEffect(() => {
    void (async () => {
      try {
        const intake = await client.call("GET /v1/workspaces/{workspaceId}/work-journal/intake", {
          path: { workspaceId },
        });
        setIntake(intake.enabled);
        setWithoutPullRequest(intake.accepts_without_pull_request);
        setServed(intake.agent_tokens);
        void client
          .call("GET /v1/workspaces/{workspaceId}/work-journal/notes", {
            path: { workspaceId },
            query: { status: "pending", limit: pendingNoteCountLimit },
          })
          .then((listed) => setPending(listed.notes?.length ?? 0))
          .catch(() => undefined);
        if (intake.agent_tokens) await reloadTokens().catch(() => undefined);
      } catch {
        setServed(false);
      }
    })();
  }, [client, workspaceId, reloadTokens]);

  const reloadConnections = useCallback(async () => {
    const listed = await client.call("GET /v1/workspaces/{workspaceId}/agent-connections", {
      path: { workspaceId },
    });
    setConnections(listed.connections);
  }, [client, workspaceId]);

  useEffect(() => {
    if (mode !== "sign-in") return;
    void client
      .call("GET /v1/me/approval-email", {})
      .then((read) => setApprovalEmail(read.enabled))
      .catch(() => setApprovalEmail(null));
  }, [client, mode]);

  // A server that keeps no limits answers 404, and the section then says agents cannot connect.
  useEffect(() => {
    if (mode !== "sign-in") return;
    void reloadConnections().catch(() => undefined);
  }, [mode, reloadConnections]);

  // A link from the Work journal panel names the section in the fragment; open and show it once
  // the section is drawn, which waits for the server's answer.
  useEffect(() => {
    if (served === undefined) return;
    const show = () => {
      if (window.location.hash !== codingAgentsFragment) return;
      setOpen(true);
      document.getElementById(codingAgentsSectionId)?.scrollIntoView?.({ block: "start" });
    };
    show();
    window.addEventListener("hashchange", show);
    return () => window.removeEventListener("hashchange", show);
  }, [served]);

  const connected =
    served === undefined || (served && tokens === undefined)
      ? undefined
      : (served ? activeAgentTokens(tokens ?? []).length : 0) + (connections?.length ?? 0);
  const browserOn = browserNotices === "unsupported" ? null : browserNotices === "on";

  return (
    <>
      <AgentSetup
        available={served}
        open={open}
        serverUrl={globalThis.location?.origin ?? ""}
        workspaceId={workspaceId}
        tokens={tokens}
        workJournal={
          intake === undefined && served === false ? undefined : (
            <>
              <WorkJournalIntake
                enabled={intake}
                pending={pending}
                onSet={async (enabled) => {
                  try {
                    const saved = await client.call(
                      "PUT /v1/workspaces/{workspaceId}/work-journal/intake",
                      { path: { workspaceId }, body: { enabled } },
                    );
                    setIntake(saved.enabled);
                    return undefined;
                  } catch (error) {
                    return workJournalProblem(error);
                  }
                }}
                onReview={
                  openEvidence === undefined
                    ? undefined
                    : () => {
                        // The fragment makes the panel scroll into view once it reads its notes.
                        window.history.replaceState(null, "", workJournalFragment);
                        openEvidence();
                        window.requestAnimationFrame(() =>
                          document
                            .getElementById(workJournalPanelId)
                            ?.scrollIntoView?.({ block: "start" }),
                        );
                      }
                }
              />
              {intake === true ? (
                <WorkWithoutPullRequestSetting
                  accepted={withoutPullRequest}
                  onSet={async (accepted) => {
                    try {
                      const saved = await client.call(
                        "PUT /v1/workspaces/{workspaceId}/work-journal/intake",
                        { path: { workspaceId }, body: { accepts_without_pull_request: accepted } },
                      );
                      setWithoutPullRequest(saved.accepts_without_pull_request);
                      return undefined;
                    } catch (error) {
                      return workJournalProblem(error);
                    }
                  }}
                />
              ) : null}
            </>
          )
        }
        summary={<AgentsFoldSummary notes={intake} connected={connected} />}
        assistants={connections}
        onSetAssistantLimit={async (clientId, monthlyCapUsd) => {
          try {
            await client.call("PUT /v1/workspaces/{workspaceId}/agent-connections", {
              path: { workspaceId },
              body: { client_id: clientId, monthly_cap_usd: monthlyCapUsd },
            });
            await reloadConnections();
            return undefined;
          } catch (error) {
            return workJournalProblem(error);
          }
        }}
        onRemoveAssistant={async (clientId) => {
          try {
            await client.call("DELETE /v1/workspaces/{workspaceId}/agent-connections", {
              path: { workspaceId },
              query: { client_id: clientId },
            });
            await reloadConnections();
            return undefined;
          } catch (error) {
            return workJournalProblem(error);
          }
        }}
        onIssue={async (label, scopes, monthlyCapUsd) => {
          try {
            const issued = await client.call("POST /v1/workspaces/{workspaceId}/agent-tokens", {
              path: { workspaceId },
              body: {
                label,
                scopes: [...scopes],
                ...(monthlyCapUsd === undefined ? {} : { monthly_cap_usd: monthlyCapUsd }),
              },
            });
            await reloadTokens().catch(() => undefined);
            return issued;
          } catch (error) {
            return { problem: workJournalProblem(error) };
          }
        }}
        onRevoke={async (tokenId) => {
          try {
            await client.call("DELETE /v1/workspaces/{workspaceId}/agent-tokens/{tokenId}", {
              path: { workspaceId, tokenId },
            });
            await reloadTokens();
            return undefined;
          } catch (error) {
            return workJournalProblem(error);
          }
        }}
      />
      {browserOn === null && (mode !== "sign-in" || approvalEmail === null) ? null : (
        <SettingsFold
          title={t`Notifications`}
          summary={
            <NotificationsFoldSummary
              approvalEmail={mode === "sign-in" ? approvalEmail : null}
              browser={browserOn}
            />
          }
        >
          {mode !== "sign-in" || approvalEmail === null ? null : (
            <ApprovalEmailSetting
              enabled={approvalEmail}
              onSet={async (enabled) => {
                try {
                  const saved = await client.call("PUT /v1/me/approval-email", {
                    body: { enabled },
                  });
                  setApprovalEmail(saved.enabled);
                  return undefined;
                } catch (error) {
                  return workJournalProblem(error);
                }
              }}
            />
          )}
          <BrowserNoticesSetting state={browserNotices} onSet={setBrowserNotices} />
        </SettingsFold>
      )}
    </>
  );
}
