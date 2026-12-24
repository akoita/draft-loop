import type { ApiClient, ApiSchemas } from "@draft-loop/client-core/api-client";
import type { StartDialogContext } from "@draft-loop/ui/host-panels";
import { t } from "@lingui/core/macro";
import { useEffect, useState } from "react";
import { ConsentView, useConsents } from "./consent.js";
import { transmissionBlockedReason } from "./consent-model.js";
import { CreditBalance, RunEstimateLine } from "./credits.js";
import { PlanPresetChoiceView } from "./plan-preset-choice.js";
import {
  applicationRunPair,
  type ModelPair,
  type PlanPresetChoice,
  planPresetChoice,
} from "./plan-preset-model.js";
import { useRecordId } from "./record-context.js";

export interface StartPanelProps extends StartDialogContext {
  readonly client: ApiClient;
}

/**
 * The web's part of the Start confirmation (sign-in mode): the run's credit estimate and the
 * candidate's consent to send material to the providers. Start waits for the consent, with the
 * reason beside it. The run's models are read when the dialog opens and after a preset is applied,
 * since the pair, and so the providers, can change on the shared screens. An application's own pair
 * comes before the account's default, as it does when the run starts.
 */
export function StartPanel({
  client,
  applicationId,
  setBlockedReason,
  applyModelPreset,
}: StartPanelProps) {
  const workspaceId = useRecordId();
  const [pair, setPair] = useState<ModelPair | undefined>(undefined);
  const [catalog, setCatalog] = useState<ApiSchemas["ModelCatalog"]["models"]>([]);
  const [reads, setReads] = useState(0);
  const [planChoice, setPlanChoice] = useState<PlanPresetChoice | undefined>(undefined);
  const [applying, setApplying] = useState(false);
  const [applyProblem, setApplyProblem] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reads re-reads after a preset change
  useEffect(() => {
    let current = true;
    Promise.all([
      client.call("GET /v1/workspaces/{workspaceId}", { path: { workspaceId } }),
      client.call("GET /v1/model-catalog", {}).catch(() => undefined),
      applicationId === null
        ? null
        : client
            .call("GET /v1/workspaces/{workspaceId}/applications/{applicationId}", {
              path: { workspaceId, applicationId },
            })
            .catch(() => null),
    ]).then(
      ([workspace, modelCatalog, application]) => {
        if (!current) return;
        const models = modelCatalog?.models ?? [];
        setCatalog(models);
        setPair(applicationRunPair(workspace, application?.modelProfiles, models));
      },
      // Anthropic and OpenAI name the providers until the pair is read.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [client, workspaceId, applicationId, reads]);

  // A pair outside the plan's model tiers gets the presets the plan allows, inline (#2864).
  // Owner-token mode has no plan, so its credits read fails and nothing is offered.
  useEffect(() => {
    if (pair === undefined) return;
    let current = true;
    client.call("GET /v1/organisation/credits", {}).then(
      (credits) => {
        if (current) {
          setPlanChoice(planPresetChoice(pair, catalog, credits.entitlements.modelTiers));
        }
      },
      () => {
        if (current) setPlanChoice(undefined);
      },
    );
    return () => {
      current = false;
    };
  }, [client, pair, catalog]);

  const consent = useConsents(client, "provider-transmission", pair);
  const consentReason = transmissionBlockedReason(consent.consents, consent.providers);
  const [runsReason, setRunsReason] = useState<string | undefined>(undefined);
  const reason =
    planChoice === undefined
      ? (runsReason ?? consentReason)
      : t`Your plan does not include these models. Choose one of its presets to start.`;
  useEffect(() => {
    setBlockedReason(reason);
  }, [reason, setBlockedReason]);

  const apply =
    applyModelPreset === undefined
      ? undefined
      : (presetId: string) => {
          setApplying(true);
          setApplyProblem(null);
          applyModelPreset(presetId)
            .then(
              (applied) => {
                if (applied) setReads((count) => count + 1);
                else
                  setApplyProblem(t`The preset could not be applied. Try again or use Settings.`);
              },
              () => setApplyProblem(t`The preset could not be applied. Try again or use Settings.`),
            )
            .finally(() => setApplying(false));
        };

  return (
    <section className="start-confirmation-host" aria-label={t`Credits and consent`}>
      <RunEstimateLine
        client={client}
        workspaceId={workspaceId}
        applicationId={applicationId ?? undefined}
        modelsKey={pair === undefined ? "" : `${pair.author.model}|${pair.critic.model}`}
        refresh={0}
        onBlocked={setRunsReason}
      />
      {planChoice === undefined ? null : (
        <PlanPresetChoiceView
          choice={planChoice}
          busy={applying}
          problem={applyProblem}
          onApply={apply}
        />
      )}
      <ConsentView kind="provider-transmission" state={consent} compact />
    </section>
  );
}

/**
 * The organisation's credit balance as a small chip in the shared header, in sign-in mode only:
 * the server meters credits there. It is read when the record opens.
 */
export function HeaderCredits({
  client,
  mode,
}: {
  readonly client: ApiClient;
  readonly mode: "owner" | "sign-in";
}) {
  return mode === "sign-in" ? <CreditBalance client={client} refresh={0} /> : null;
}
