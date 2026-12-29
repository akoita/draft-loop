import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AppSideMenu, AppTabBar } from "./app-menu.js";
import { type AppMenuTab, menuPageFor, menuTabFor } from "./app-menu-model.js";
import type { ApplicationSummaryView } from "./application-contract.js";
import {
  applicationsView,
  applicationView,
  evidenceView,
  homeView,
  profileView,
  settingsView,
  type WorkspaceView,
} from "./home-model.js";
import { menuApplicationsOf } from "./menu-applications.js";

const noop = () => undefined;
const onOpen = {
  home: noop,
  evidence: noop,
  profile: noop,
  applications: noop,
  settings: noop,
};
const host = <button type="button">Help</button>;

describe("the menu entry of a page", () => {
  it.each<[WorkspaceView, string, AppMenuTab]>([
    [homeView, "home", "home"],
    [evidenceView, "evidence", "career"],
    [profileView, "profile", "career"],
    [applicationsView, "applications", "applications"],
    [applicationView("a1", "Backend Engineer"), "applications", "applications"],
    [settingsView, "settings", "more"],
  ])("places %j", (view, page, tab) => {
    expect(menuPageFor(view)).toBe(page);
    expect(menuTabFor(menuPageFor(view))).toBe(tab);
  });
});

describe("AppSideMenu", () => {
  it("lists the pages, marks the current one and ends with the host's entries", () => {
    const html = renderToStaticMarkup(
      <AppSideMenu view={evidenceView} onOpen={onOpen} hostActions={host} />,
    );
    expect(html).toContain('<nav aria-label="Main menu">');
    expect(html.match(/<li>/gu)).toHaveLength(5);
    expect(html.match(/aria-current="page"/gu)).toHaveLength(1);
    expect(html).toMatch(/title="Career evidence" aria-current="page"/u);
    expect(html.indexOf(">Help</button>")).toBeGreaterThan(html.indexOf("</nav>"));
  });

  it("leaves out a page the host cannot open", () => {
    const { profile: _profile, ...without } = onOpen;
    const html = renderToStaticMarkup(<AppSideMenu view={homeView} onOpen={without} />);
    expect(html).not.toContain("Career profile");
  });

  it("gives an open application the width of the labels", () => {
    const menu = (view: WorkspaceView) =>
      renderToStaticMarkup(<AppSideMenu view={view} onOpen={onOpen} />);
    expect(menu(applicationView("a1", "Backend Engineer"))).toContain("app-menu-tight");
    expect(menu(homeView)).not.toContain("app-menu-tight");
  });
});

const application = (id: string, updatedAt: string, archived = false): ApplicationSummaryView => ({
  id,
  name: `Application ${id}`,
  isDefault: false,
  status: "drafting",
  briefCount: 1,
  runCount: 1,
  jobSourceKind: "pasted-text",
  exportCount: 0,
  latestRunId: null,
  nameChosen: true,
  suggestedName: null,
  modelProfiles: null,
  createdAt: updatedAt,
  updatedAt,
  archivedAt: archived ? updatedAt : null,
});
const day = (number: number) => `2026-10-${String(number).padStart(2, "0")}T00:00:00.000Z`;

describe("the applications in the menu", () => {
  const many = Array.from({ length: 9 }, (_, index) => application(`a${index}`, day(index + 1)));

  it("lists the latest few and counts all but the archived", () => {
    const listed = menuApplicationsOf([...many, application("old", day(20), true)], null);
    expect(listed.shown.map(({ id }) => id)).toEqual(["a8", "a7", "a6", "a5", "a4"]);
    expect(listed.total).toBe(9);
  });

  it("always lists the open one", () => {
    expect(menuApplicationsOf(many, "a0").shown.at(-1)?.id).toBe("a0");
    expect(menuApplicationsOf(many, "a8").shown).toHaveLength(5);
  });

  it("links to the full page only when some are left out", () => {
    const menu = (applications: readonly ApplicationSummaryView[]) =>
      renderToStaticMarkup(
        <AppSideMenu
          view={homeView}
          onOpen={onOpen}
          applications={menuApplicationsOf(applications, null)}
          onOpenApplication={noop}
        />,
      );
    expect(menu(many)).toContain("All 9 applications");
    expect(menu(many)).toContain('aria-label="Recent applications" aria-expanded="true"');
    expect(menu(many.slice(0, 3))).not.toContain("All 3 applications");
    expect(menu([])).not.toContain("Recent applications");
  });
});

describe("AppTabBar", () => {
  it("shows four tabs and keeps Settings and the host's entries folded under More", () => {
    const html = renderToStaticMarkup(
      <AppTabBar view={profileView} onOpen={onOpen} hostActions={host} />,
    );
    expect(html.match(/<li>/gu)).toHaveLength(4);
    expect(html).toMatch(/class="app-tab" type="button" aria-current="page">.*Career<\/button>/u);
    expect(html).toMatch(/class="app-tab-more" hidden="">.*Settings.*Help/u);
    expect(html).toContain('aria-expanded="false"');
  });

  it("marks More while Settings is open", () => {
    const html = renderToStaticMarkup(
      <AppTabBar view={settingsView} onOpen={onOpen} initiallyOpen />,
    );
    expect(html).toContain("app-tab app-tab-current");
    expect(html).not.toContain('hidden=""');
  });
});
