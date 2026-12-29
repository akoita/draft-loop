import {
  applicationsByActivity,
  homeApplications,
} from "@draft-loop/client-core/application-list-model";
import { useEffect, useRef, useState } from "react";

import { partitionApplications } from "./application-archive-model.js";
import type { ApplicationSummaryView } from "./application-contract.js";
import type { WorkspaceView } from "./home-model.js";
import { shortListLimit, shortListOf } from "./short-list.js";

/** The applications the menu lists under Applications. */
export interface MenuApplications {
  readonly shown: readonly ApplicationSummaryView[];
  /** How many there are in all, the archived ones left out. */
  readonly total: number;
}

/**
 * The applications worked on last, and always the open one, so the menu shows where the person
 * is. The Applications page holds the rest.
 */
export function menuApplicationsOf(
  applications: readonly ApplicationSummaryView[],
  openId: string | null,
  limit: number = shortListLimit,
): MenuApplications {
  const all = applicationsByActivity(partitionApplications(homeApplications(applications)).active);
  const recent = shortListOf(all, limit);
  const open = all.find(({ id }) => id === openId);
  return {
    shown: open === undefined || recent.includes(open) ? recent : [...recent, open],
    total: all.length,
  };
}

/**
 * The applications as the menu last knew them. Home hands over each list it reads; on the other
 * pages the menu reads them itself when an agent or the service changed something, or when
 * another application opens or takes a new name. A read that fails keeps the list as it was.
 */
export function useMenuApplications({
  workspaceId,
  view,
  revision,
  listApplications,
}: {
  readonly workspaceId: string | null;
  readonly view: WorkspaceView;
  /** Changes with each change made elsewhere. */
  readonly revision: number;
  readonly listApplications: (workspaceId: string) => Promise<readonly ApplicationSummaryView[]>;
}): {
  readonly applications: MenuApplications;
  readonly onRead: (applications: readonly ApplicationSummaryView[]) => void;
} {
  const [read, setRead] = useState<{
    readonly workspaceId: string | null;
    readonly applications: readonly ApplicationSummaryView[];
  }>({ workspaceId: null, applications: [] });
  const list = useRef(listApplications);
  list.current = listApplications;
  const homeReads =
    view.kind === "home" || view.kind === "applications" || view.kind === "settings";
  const open = view.kind === "application" ? `${view.applicationId} ${view.name}` : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` and `open` read the list again after a change.
  useEffect(() => {
    if (workspaceId === null || homeReads) return;
    let active = true;
    list.current(workspaceId).then(
      (applications) => {
        if (active) setRead({ workspaceId, applications });
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [workspaceId, homeReads, revision, open]);
  return {
    // Another workspace's applications never show, even while its own are read.
    applications: menuApplicationsOf(
      read.workspaceId === workspaceId ? read.applications : [],
      view.kind === "application" ? view.applicationId : null,
    ),
    onRead: (applications) => setRead({ workspaceId, applications }),
  };
}
