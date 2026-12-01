import type { ApiClient } from "@draft-loop/client-core/api-client";
import { activateScreenLocale } from "@draft-loop/client-core/screen-locale";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { loadApplications, type PhoneWorkspace } from "./applications-data";
import { ApplicationsScreen, type ApplicationsState } from "./applications-screen";

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const now = new Date("2026-12-01T12:00:00Z");

function apiApplication(overrides: Record<string, unknown>) {
  return {
    id: "a",
    name: "Application",
    nameChosen: true,
    status: "drafting",
    isDefault: false,
    jobMissing: false,
    archivedAt: null,
    folderId: null,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-30T12:00:00Z",
    briefs: [],
    runs: [],
    chosenRunId: null,
    jobSourceKind: "pasted-text",
    suggestedName: null,
    exportCount: 0,
    nextStage: "start-review",
    modelProfiles: null,
    language: null,
    ...overrides,
  };
}

function fakeClient(answers: Record<string, unknown>): ApiClient {
  return {
    call: (async (operation: string) => {
      const answer = answers[operation];
      if (answer === undefined) throw new Error(`No answer for ${operation}`);
      return answer;
    }) as ApiClient["call"],
  };
}

const folder = {
  id: "f1",
  name: "Berlin",
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-01T00:00:00Z",
  applicationCount: 1,
};

describe("the phone's applications list (#3360)", () => {
  it("reads Home's applications: newest first, in folders, without archived or empty default", async () => {
    const workspaces = await loadApplications(
      fakeClient({
        "GET /v1/workspaces": { workspaces: [{ id: "w1" }] },
        "GET /v1/workspaces/{workspaceId}/applications": {
          applications: [
            apiApplication({ id: "old", name: "Older", updatedAt: "2026-11-01T00:00:00Z" }),
            apiApplication({ id: "new", name: "Newer", folderId: "f1" }),
            apiApplication({ id: "gone", archivedAt: "2026-11-20T00:00:00Z" }),
            apiApplication({ id: "default", isDefault: true, jobMissing: true }),
          ],
        },
        "GET /v1/workspaces/{workspaceId}/application-folders": { folders: [folder] },
      }),
    );

    expect(workspaces).toHaveLength(1);
    expect(workspaces[0]?.count).toBe(2);
    expect(
      workspaces[0]?.sections.map((section) => [
        section.key,
        section.applications.map(({ id }) => id),
      ]),
    ).toEqual([
      ["f1", ["new"]],
      ["none", ["old"]],
    ]);
  });
});

async function show(
  state: ApplicationsState,
  handlers = { refresh: jest.fn(), signOut: jest.fn() },
) {
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ApplicationsScreen
        state={state}
        refreshing={false}
        now={() => now}
        onRefresh={handlers.refresh}
        onSignOut={handlers.signOut}
      />
    </SafeAreaProvider>,
  );
  return handlers;
}

const ready = (workspaces: readonly PhoneWorkspace[]): ApplicationsState => ({
  kind: "ready",
  workspaces,
});

describe("the applications screen", () => {
  afterEach(() => activateScreenLocale("en"));

  it("shows each application's name, status and last activity under its folder", async () => {
    const workspaces = await loadApplications(
      fakeClient({
        "GET /v1/workspaces": { workspaces: [{ id: "w1" }] },
        "GET /v1/workspaces/{workspaceId}/applications": {
          applications: [
            apiApplication({
              id: "new",
              name: "Platform engineer",
              folderId: "f1",
              status: "in-review",
            }),
            apiApplication({ id: "old", name: "Data lead", updatedAt: "2026-11-01T00:00:00Z" }),
          ],
        },
        "GET /v1/workspaces/{workspaceId}/application-folders": { folders: [folder] },
      }),
    );
    await show(ready(workspaces));

    expect(screen.getByText("Platform engineer")).toBeOnTheScreen();
    expect(screen.getByText("In review")).toBeOnTheScreen();
    expect(screen.getByText("Last activity 1 day ago")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Berlin" })).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "No folder" })).toBeOnTheScreen();
  });

  it("shows loading, then says when there is nothing yet", async () => {
    await show({ kind: "loading" });
    expect(screen.getByLabelText("Loading your applications")).toBeOnTheScreen();

    await show(ready([{ id: "w1", sections: [], count: 0 }]));
    expect(
      screen.getByText("No applications yet. Add one on the web, and it shows here."),
    ).toBeOnTheScreen();
  });

  it("offers to try again when the list cannot be read, and signs out", async () => {
    const handlers = await show({ kind: "unavailable" });
    expect(screen.getByRole("alert")).toHaveTextContent(/cannot be read right now/u);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(handlers.refresh).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
    expect(handlers.signOut).toHaveBeenCalledTimes(1);
  });

  it("speaks French when the phone does", async () => {
    activateScreenLocale("fr");
    await show({ kind: "unavailable" });
    expect(screen.getByRole("header", { name: "Candidatures" })).toBeOnTheScreen();
  });
});
