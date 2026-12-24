import type { WorkspaceView } from "./home-model.js";

/** The pages the menu opens, in the order it lists them. */
export type AppMenuPage = "home" | "evidence" | "profile" | "applications" | "settings";

/** The entries of the phone's bottom bar: Career covers both career pages. */
export type AppMenuTab = "home" | "career" | "applications" | "more";

/** The menu entry the shown page belongs to: an open application sits under Applications. */
export function menuPageFor(view: WorkspaceView): AppMenuPage {
  return view.kind === "application" ? "applications" : view.kind;
}

/** The phone tab the shown page belongs to; Settings is reached through More. */
export function menuTabFor(page: AppMenuPage): AppMenuTab {
  switch (page) {
    case "home":
    case "applications":
      return page;
    case "evidence":
    case "profile":
      return "career";
    case "settings":
      return "more";
  }
}
