import { t } from "@lingui/core/macro";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { type AppMenuPage, type AppMenuTab, menuPageFor, menuTabFor } from "./app-menu-model.js";
import type { ApplicationSummaryView } from "./application-contract.js";
import { BrandMark } from "./brand-mark.js";
import type { WorkspaceView } from "./home-model.js";
import type { MenuApplications } from "./menu-applications.js";
import {
  Chevron,
  type PageSectionLink,
  showPageSection,
  showPageTop,
  usePageSections,
} from "./page-sections.js";
import { usePhoneLayout } from "./phone-layout.js";
import { useRememberedFold } from "./remembered-fold.js";

/** What each entry opens; an entry without a handler is left out. */
export type AppMenuActions = Readonly<Partial<Record<AppMenuPage, () => void>>>;

export interface AppMenuProps {
  readonly view: WorkspaceView;
  readonly onOpen: AppMenuActions;
  /** The applications listed under Applications, in the column only. */
  readonly applications?: MenuApplications;
  readonly onOpenApplication?: (application: ApplicationSummaryView) => void;
  /** The host's own entries at the foot of the menu, such as credits, Help and the account. */
  readonly hostActions?: ReactNode;
}

const iconPaths: Readonly<Record<AppMenuPage | "more", string>> = {
  home: "M4 11.2 12 4.5l8 6.7M6.2 9.8V19h4.1v-5h3.4v5h4.1V9.8",
  evidence: "M3.8 18.2V6.4h5.6l2 2.3h8.8v9.5H3.8Z",
  profile:
    "M12 11.6a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8ZM5.2 19.2c.7-3 3.4-4.7 6.8-4.7s6.1 1.7 6.8 4.7",
  applications: "M4 8.2h16v10.6H4V8.2ZM9 8V5.4h6V8M4 12.6h16",
  settings:
    "M4 7.5h9.5M18 7.5h2M4 16.5h2M10.5 16.5H20M15.7 9.7a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM8.3 18.7a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z",
  more: "M5.5 12h.01M12 12h.01M18.5 12h.01",
};

function MenuIcon({ name }: { readonly name: AppMenuPage | "more" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path
        d={iconPaths[name]}
        stroke="currentColor"
        strokeWidth={name === "more" ? 3 : 1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const pageLabels = (): Readonly<Record<AppMenuPage, string>> => ({
  home: t`Home`,
  evidence: t`Career evidence`,
  profile: t`Career profile`,
  applications: t`Applications`,
  settings: t`Settings`,
});

const noApplications: MenuApplications = { shown: [], total: 0 };

const menuPages: readonly AppMenuPage[] = [
  "home",
  "evidence",
  "profile",
  "applications",
  "settings",
];

/**
 * The app's one menu, on every page: a column at the left of the window, and on a phone a bar at
 * the bottom with four tabs, the last of which unfolds Settings and the host's entries.
 */
export function AppMenu(props: AppMenuProps) {
  return usePhoneLayout() ? <AppTabBar {...props} /> : <AppSideMenu {...props} />;
}

/** One entry of the menu with the short list under it, which its arrow folds. */
function MenuBranch({
  page,
  label,
  current,
  onOpen,
  listLabel,
  children,
}: {
  readonly page: AppMenuPage;
  readonly label: string;
  /** "true" while the shown page is one below this entry, such as an open application. */
  readonly current: "page" | "true" | undefined;
  readonly onOpen: () => void;
  /** Names the list for the arrow, such as "Recent applications"; absent without a list. */
  readonly listLabel?: string;
  readonly children?: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useRememberedFold(`menu-${page}`);
  return (
    <li>
      <div className="app-menu-row">
        <button
          className="app-menu-item"
          type="button"
          title={label}
          aria-current={current}
          onClick={onOpen}
        >
          <MenuIcon name={page} />
          <span className="app-menu-label">{label}</span>
        </button>
        {listLabel === undefined ? null : (
          <button
            className="app-menu-fold"
            type="button"
            aria-label={listLabel}
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
          >
            <Chevron />
          </button>
        )}
      </div>
      {listLabel === undefined ? null : (
        <ul id={id} className="app-menu-sub" hidden={!open}>
          {children}
        </ul>
      )}
    </li>
  );
}

/** The sections of the shown page, one link each. */
function sectionLinks(sections: readonly PageSectionLink[]): ReactNode {
  return sections.map(({ id, title, count }) => (
    <li key={id}>
      <button className="app-menu-sub-item" type="button" onClick={() => showPageSection(id)}>
        <span className="app-menu-sub-name">{title}</span>
        {count === undefined || count === 0 ? null : (
          <span className="page-section-count">{count}</span>
        )}
      </button>
    </li>
  ));
}

export function AppSideMenu({
  view,
  onOpen,
  applications = noApplications,
  onOpenApplication,
  hostActions,
}: AppMenuProps) {
  const current = menuPageFor(view);
  const labels = pageLabels();
  const sections = usePageSections();
  const applicationLinks = (
    <>
      {applications.shown.map((application) => (
        <li key={application.id}>
          <button
            className="app-menu-sub-item"
            type="button"
            title={application.name}
            aria-current={
              view.kind === "application" && view.applicationId === application.id
                ? "page"
                : undefined
            }
            onClick={() => onOpenApplication?.(application)}
          >
            <span className="app-menu-sub-name">{application.name}</span>
          </button>
        </li>
      ))}
      {applications.total <= applications.shown.length ? null : (
        <li>
          <button
            className="app-menu-sub-item app-menu-sub-all"
            type="button"
            onClick={onOpen.applications}
          >
            {t`All ${applications.total} applications`}
          </button>
        </li>
      )}
    </>
  );
  const branches: Readonly<
    Partial<Record<AppMenuPage, { readonly listLabel: string; readonly children: ReactNode }>>
  > = {
    ...((current === "evidence" || current === "profile") && sections.length > 0
      ? { [current]: { listLabel: t`Sections of this page`, children: sectionLinks(sections) } }
      : {}),
    ...(applications.shown.length > 0 && onOpenApplication !== undefined
      ? { applications: { listLabel: t`Recent applications`, children: applicationLinks } }
      : {}),
  };
  return (
    // An open application needs the width for its draft, so there the menu keeps to its icons
    // on a laptop-sized window.
    <aside className={`app-menu${view.kind === "application" ? " app-menu-tight" : ""}`}>
      <div className="app-menu-brand">
        <BrandMark />
        <span className="app-menu-label">{t`Redakloop`}</span>
      </div>
      <nav aria-label={t`Main menu`}>
        <ul className="app-menu-list">
          {menuPages.map((page) => {
            const open = onOpen[page];
            return open === undefined ? null : (
              <MenuBranch
                key={page}
                page={page}
                label={labels[page]}
                current={
                  page !== current ? undefined : view.kind === "application" ? "true" : "page"
                }
                onOpen={() => {
                  open();
                  if (page === view.kind) showPageTop();
                }}
                {...branches[page]}
              />
            );
          })}
        </ul>
      </nav>
      {hostActions === undefined ? null : <div className="app-menu-host">{hostActions}</div>}
    </aside>
  );
}

export function AppTabBar({
  view,
  onOpen,
  hostActions,
  initiallyOpen = false,
}: AppMenuProps & {
  /** Shows More unfolded from the start, for tests. */
  readonly initiallyOpen?: boolean;
}) {
  const page = menuPageFor(view);
  const current = menuTabFor(page);
  const [moreOpen, setMoreOpen] = useState(initiallyOpen);
  const moreId = useId();
  const moreButton = useRef<HTMLButtonElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  // Not a modal: More folds on Escape, on a tap outside it, and when a page opens.
  useEffect(() => {
    if (!moreOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (!bar.current?.contains(event.target as Node)) setMoreOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      // A dialog opened from More answers its own Escape first.
      if (event.key !== "Escape" || bar.current?.querySelector("dialog[open]")) return;
      setMoreOpen(false);
      moreButton.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);
  const go = (open: () => void) => () => {
    setMoreOpen(false);
    open();
  };
  const labels = pageLabels();
  const tabs: readonly {
    readonly tab: AppMenuTab;
    readonly icon: AppMenuPage;
    readonly label: string;
    readonly open: (() => void) | undefined;
  }[] = [
    { tab: "home", icon: "home", label: labels.home, open: onOpen.home },
    { tab: "career", icon: "evidence", label: t`Career`, open: onOpen.evidence },
    {
      tab: "applications",
      icon: "applications",
      label: labels.applications,
      open: onOpen.applications,
    },
  ];
  return (
    <div ref={bar} className="app-tab-bar">
      <div id={moreId} className="app-tab-more" hidden={!moreOpen}>
        {onOpen.settings === undefined ? null : (
          <button
            className="app-menu-item"
            type="button"
            aria-current={page === "settings" ? "page" : undefined}
            onClick={go(onOpen.settings)}
          >
            <MenuIcon name="settings" />
            {labels.settings}
          </button>
        )}
        {hostActions === undefined ? null : <div className="app-menu-host">{hostActions}</div>}
      </div>
      <nav aria-label={t`Main menu`}>
        <ul className="app-tab-list">
          {tabs.map(({ tab, icon, label, open }) =>
            open === undefined ? null : (
              <li key={tab}>
                <button
                  className="app-tab"
                  type="button"
                  aria-current={tab === current ? "page" : undefined}
                  onClick={go(open)}
                >
                  <MenuIcon name={icon} />
                  {label}
                </button>
              </li>
            ),
          )}
          <li>
            <button
              ref={moreButton}
              className={`app-tab${current === "more" ? " app-tab-current" : ""}`}
              type="button"
              aria-expanded={moreOpen}
              aria-controls={moreId}
              onClick={() => setMoreOpen((shown) => !shown)}
            >
              <MenuIcon name="more" />
              {t`More`}
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}
