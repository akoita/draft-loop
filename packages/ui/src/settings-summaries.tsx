import { plural, t } from "@lingui/core/macro";

import { SettingsFoldStates } from "./settings-fold.js";

/**
 * The folded Agents line in Settings (#3633): whether agents may add notes and how many agents
 * are connected. Each part is left out until it is read.
 */
export function AgentsFoldSummary({
  notes,
  connected,
}: {
  readonly notes: boolean | undefined;
  readonly connected: number | undefined;
}) {
  return (
    <span className="settings-fold-summary">
      <SettingsFoldStates states={[{ label: t`Notes from agents`, on: notes }]} />
      {connected === undefined ? null : (
        <span className="settings-fold-note">
          {connected === 0
            ? t`No agent connected`
            : plural(connected, { one: "# agent connected", other: "# agents connected" })}
        </span>
      )}
    </span>
  );
}

/**
 * The folded Notifications line in Settings (#3633). `approvalEmail` is null where the server
 * sends no email to members, and `browser` is null where this browser cannot notify.
 */
export function NotificationsFoldSummary({
  approvalEmail,
  browser,
}: {
  readonly approvalEmail: boolean | null | undefined;
  readonly browser: boolean | null;
}) {
  return (
    <span className="settings-fold-summary">
      <SettingsFoldStates
        states={[
          { label: t`Approval email`, on: approvalEmail ?? undefined },
          { label: t`Browser notifications`, on: browser ?? undefined },
        ]}
      />
    </span>
  );
}
