import { t } from "@lingui/core/macro";
import { type JSX, useEffect, useRef } from "react";

import type {
  WorkspaceActivityEvent,
  WorkspaceActivityReadResult,
} from "./activity-feed-contract.js";
import {
  type ActivityNotice,
  activityPollIntervalMs,
  hiddenActivityPollIntervalMs,
} from "./activity-notices-model.js";

/** Reads the workspace's activity after a cursor; null starts from now. */
export type ReadWorkspaceActivity = (
  workspaceId: string,
  after: number | null,
) => Promise<WorkspaceActivityReadResult>;

/**
 * Reads the workspace's activity (#3560) every `activityPollIntervalMs` while the tab is visible,
 * and at once when it becomes visible or focused again, so an agent's change or a run reaching
 * approval shows without a reload. A hidden tab reads nothing, unless `whileHidden` (the person
 * turned browser notifications on, #3561): then it reads every `hiddenActivityPollIntervalMs`.
 * The first read only sets the cursor, so opening the screen never replays older events. A failed
 * read waits for the next one.
 */
export function useWorkspaceActivity(
  read: ReadWorkspaceActivity | undefined,
  workspaceId: string | null,
  onEvents: (events: readonly WorkspaceActivityEvent[]) => void,
  whileHidden = false,
): void {
  const onEventsRef = useRef(onEvents);
  onEventsRef.current = onEvents;
  useEffect(() => {
    if (read === undefined || workspaceId === null) return;
    let active = true;
    let loading = false;
    let cursor: number | null = null;
    let lastRead = 0;
    const poll = async () => {
      const hidden = document.visibilityState === "hidden";
      if (loading || (hidden && !whileHidden)) return;
      if (hidden && Date.now() - lastRead < hiddenActivityPollIntervalMs) return;
      lastRead = Date.now();
      loading = true;
      try {
        const page = await read(workspaceId, cursor);
        if (!active) return;
        const first = cursor === null;
        cursor = page.cursor;
        if (!first && page.events.length > 0) onEventsRef.current(page.events);
      } catch {
        // The feed is a convenience: the next read tries again, and the screen keeps working.
      } finally {
        loading = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void poll();
    };
    void poll();
    const timer = window.setInterval(() => void poll(), activityPollIntervalMs);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [read, workspaceId, whileHidden]);
}

export interface ActivityNoticesProps {
  readonly notices: readonly ActivityNotice[];
  /** Opens the notice's run or application; absent where the screen cannot open it. */
  readonly onOpen?: (notice: ActivityNotice) => void;
  readonly onDismiss: (key: string) => void;
}

/**
 * Notices of what an agent or the service did (#3560), in one fixed region at the bottom of the
 * screen. They stay until dismissed. Each one's subject is also on Home and the run's page, so the
 * notice is a shortcut, never the only way to learn it. The newest title is announced politely.
 */
export function ActivityNotices({ notices, onOpen, onDismiss }: ActivityNoticesProps): JSX.Element {
  const newest = notices[0];
  return (
    <>
      <p className="sr-only" aria-live="polite">
        {newest === undefined ? "" : newest.title}
      </p>
      {notices.length === 0 ? null : (
        <section className="activity-notices" aria-label={t`Notifications`}>
          {notices.map((notice) => {
            const openable =
              onOpen !== undefined && (notice.runId !== null || notice.applicationId !== null);
            return (
              <article
                key={notice.key}
                className={`activity-notice activity-notice-${notice.tone}`}
              >
                <p className="activity-notice-title">{notice.title}</p>
                {notice.detail === null ? null : (
                  <p className="activity-notice-detail">{notice.detail}</p>
                )}
                <div className="activity-notice-actions">
                  {openable ? (
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => {
                        onOpen(notice);
                        onDismiss(notice.key);
                      }}
                    >
                      {notice.tone === "ready" ? t`Review now` : t`Open`}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => onDismiss(notice.key)}
                  >
                    {t`Dismiss`}
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </>
  );
}
