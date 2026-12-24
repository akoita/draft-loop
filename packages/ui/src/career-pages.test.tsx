import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CareerEvidenceCard } from "./career-evidence-card.js";
import {
  type CareerFlowStep,
  CareerFlowStrip,
  careerEvidenceIntro,
  careerEvidenceLockedDuringGeneration,
  careerProfileIntro,
} from "./career-flow.js";
import { CareerPageTabs } from "./career-page-tabs.js";
import { CareerEvidencePage, CareerProfilePage } from "./career-pages.js";
import { HomeView } from "./home.js";
import { HostPanelsContext } from "./host-panels.js";
import { activateScreenLocale } from "./i18n.js";
import { KnowledgeWorkspace } from "./knowledge.js";
import { createFixtureReviewState } from "./model.js";
import { ProfileWorkspace } from "./profile.js";
import { ReviewWorkspace } from "./review.js";
import { untranslatedRuns } from "./untranslated-text.test-support.js";

const noop = () => undefined;

const knowledge = (
  <KnowledgeWorkspace
    workspaceId="workspace-1"
    capabilities={{}}
    disabled={false}
    onPendingChange={noop}
    onSelectionSaved={async () => true}
  />
);
const workflow = (
  <ProfileWorkspace
    workspaceId="workspace-1"
    capabilities={{
      deriveCanonicalCandidateProfile: vi.fn(),
      getCanonicalCandidateProfile: vi.fn(),
      listCanonicalCandidateProfileVersions: vi.fn(),
      editCanonicalCandidateProfile: vi.fn(),
      reviewCanonicalCandidateProfile: vi.fn(),
    }}
    selectedProfile={null}
    onSelectionChange={noop}
  />
);

const frame = {
  errorMessage: null,
  onOpenStep: { evidence: noop, profile: noop, applications: noop },
};

function evidencePage(
  overrides: {
    onOpenStep?: Partial<Record<CareerFlowStep, () => void>>;
    lockedReason?: string | null;
  } = {},
): string {
  return renderToStaticMarkup(
    <CareerEvidencePage {...frame} knowledge={knowledge} {...overrides} />,
  );
}

function profilePage(): string {
  return renderToStaticMarkup(<CareerProfilePage {...frame} workflow={workflow} />);
}

describe("Career evidence page", () => {
  it("holds the knowledge panel and no profile workflow", () => {
    const html = evidencePage();
    expect(html).toContain('id="candidate-knowledge-heading"');
    expect(html).toContain("Knowledge-store selection is unavailable");
    expect(html).not.toContain("canonical-profile-title");
    expect(html).not.toContain("Configured model pair");
  });

  it("says why changes wait while the profile is generated, and only then", () => {
    expect(evidencePage({ lockedReason: careerEvidenceLockedDuringGeneration() })).toContain(
      careerEvidenceLockedDuringGeneration(),
    );
    expect(evidencePage()).not.toContain("career-page-locked");
  });

  it("starts with its name, one line on what it is for and the switch, Evidence current", () => {
    const html = evidencePage();
    expect(html).toContain('<h1 tabindex="-1">Career evidence</h1>');
    expect(html).toContain(`<p class="career-page-intro">${careerEvidenceIntro()}</p>`);
    expect(html).toContain(
      '<span class="career-tab career-tab-current" aria-current="page">Evidence</span>',
    );
    expect(html).not.toContain('aria-label="Career flow"');
    expect(html).not.toContain("Career profile and evidence");
  });

  it("shows the Career evidence card above the knowledge panel, and the application screen does not", () => {
    const state = { ...createFixtureReviewState(), state: "collecting" as const, runId: "pending" };
    const page = renderToStaticMarkup(
      <CareerEvidencePage
        {...frame}
        card={<CareerEvidenceCard setup={state.setup} />}
        knowledge={knowledge}
      />,
    );
    expect(page).toContain("<h2>Add documents</h2>");
    expect(page.indexOf("<h2>Add documents</h2>")).toBeLessThan(
      page.indexOf("candidate-knowledge-heading"),
    );

    const application = renderToStaticMarkup(
      <ReviewWorkspace state={state} onAction={noop} onSelectFiles={noop} onAddUrl={noop} />,
    );
    expect(application).not.toContain("<h2>Add documents</h2>");
  });

  it("renders the host's panels around the evidence, and nothing extra without them", () => {
    const seen: number[] = [];
    const withPanels = renderToStaticMarkup(
      <HostPanelsContext.Provider
        value={{
          evidenceBefore: () => <p>Host before</p>,
          evidenceAfter: ({ revision }) => {
            seen.push(revision);
            return <p>Host after {revision}</p>;
          },
        }}
      >
        <CareerEvidencePage
          {...frame}
          revision={3}
          card={<p>Evidence card</p>}
          knowledge={<p>Knowledge panel</p>}
        />
      </HostPanelsContext.Provider>,
    );
    expect(withPanels.indexOf("Host before")).toBeLessThan(withPanels.indexOf("Evidence card"));
    expect(withPanels.indexOf("Knowledge panel")).toBeLessThan(withPanels.indexOf("Host after"));
    expect(withPanels).toContain("Host before");
    expect(withPanels).toContain("Host after 3");
    expect(seen).toEqual([3]);

    expect(
      renderToStaticMarkup(
        <HostPanelsContext.Provider value={{}}>
          <CareerEvidencePage {...frame} card={<p>Evidence card</p>} knowledge={knowledge} />
        </HostPanelsContext.Provider>,
      ),
    ).toBe(
      renderToStaticMarkup(
        <CareerEvidencePage {...frame} card={<p>Evidence card</p>} knowledge={knowledge} />,
      ),
    );
  });

  it("links to the profile page only when the host has a profile workflow", () => {
    expect(evidencePage()).toContain('type="button">Profile</button>');
    const without = evidencePage({ onOpenStep: { evidence: noop, applications: noop } });
    expect(without).not.toContain("career-tab");
  });
});

describe("Career profile page", () => {
  it("holds the profile workflow and no knowledge panel", () => {
    const html = profilePage();
    expect(html).not.toContain("candidate-knowledge-heading");
    expect(html).not.toContain("Knowledge-store selection");
    expect(html).not.toContain("Configured model pair");
    expect(html).toContain('id="canonical-profile-title"');
  });

  it("starts with its name, one line on what it is for and the switch, Profile current", () => {
    const html = profilePage();
    expect(html).toContain('<h1 tabindex="-1">Career profile</h1>');
    expect(html).toContain(`<p class="career-page-intro">${careerProfileIntro()}</p>`);
    expect(html).toContain(
      '<span class="career-tab career-tab-current" aria-current="page">Profile</span>',
    );
    expect(html).toContain('<button class="career-tab" type="button">Evidence</button>');
  });
});

describe("career flow", () => {
  it("lists the steps in order and marks only the current one", () => {
    for (const [current, label] of [
      ["evidence", "Career evidence"],
      ["profile", "Career profile"],
      ["applications", "Applications"],
    ] as const) {
      const html = renderToStaticMarkup(<CareerFlowStrip current={current} />);
      expect(html).toContain('aria-label="Career flow"');
      expect(html.indexOf("Career evidence")).toBeLessThan(html.indexOf("Career profile"));
      expect(html.indexOf("Career profile")).toBeLessThan(html.indexOf("Applications"));
      expect(html).toContain(`aria-current="step">`);
      expect(html).toMatch(
        new RegExp(`aria-current="step">(<span[^>]*>→</span>)?${label}</li>`, "u"),
      );
      expect((html.match(/aria-current="step"/gu) ?? []).length).toBe(1);
      expect((html.match(/aria-hidden="true">→<\/span>/gu) ?? []).length).toBe(2);
      expect(html).not.toContain("<button");
    }
  });

  it("makes every step but the current one a button when it has a page to open", () => {
    const onOpen = { evidence: vi.fn(), profile: vi.fn(), applications: vi.fn() };
    const html = renderToStaticMarkup(<CareerFlowStrip current="profile" onOpen={onOpen} />);
    expect(html).toContain('type="button">Career evidence</button>');
    expect(html).toContain('type="button">Applications</button>');
    expect(html).toMatch(/aria-current="step">(<span[^>]*>→<\/span>)?Career profile<\/li>/u);
    const found = handlers(<CareerFlowStrip current="profile" onOpen={onOpen} />);
    found.get("Career evidence")?.();
    found.get("Applications")?.();
    expect(onOpen.evidence).toHaveBeenCalledTimes(1);
    expect(onOpen.applications).toHaveBeenCalledTimes(1);
    expect(onOpen.profile).not.toHaveBeenCalled();
  });

  it("says what each page holds", () => {
    expect(careerEvidenceIntro()).toContain("Your CVs and other documents");
    expect(careerProfileIntro()).toContain("facts Redakloop found in your documents");
  });
});

/** Finds a button by its text in an element tree without a DOM, calling components that hold no hooks. */
function findHandlers(node: ReactNode, found: Map<string, () => void>): void {
  if (Array.isArray(node)) {
    for (const child of node) findHandlers(child, found);
    return;
  }
  if (!isValidElement(node)) return;
  const props = node.props as Record<string, unknown>;
  if (node.type === "button" && typeof props.onClick === "function") {
    found.set(textOf(props.children as ReactNode), props.onClick as () => void);
  }
  if (typeof node.type === "function") {
    try {
      findHandlers((node.type as (p: unknown) => ReactNode)(props), found);
      return;
    } catch {
      // A component with hooks: look at its props instead.
    }
  }
  for (const value of Object.values(props)) findHandlers(value as ReactNode, found);
}

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("").trim();
  if (isValidElement(node)) {
    // What a screen reader announces: decoration such as the step number is aria-hidden.
    const props = node.props as { children?: ReactNode; "aria-hidden"?: unknown };
    return props["aria-hidden"] === "true" ? "" : textOf(props.children);
  }
  return "";
}

function handlers(node: ReactNode): Map<string, () => void> {
  const found = new Map<string, () => void>();
  findHandlers(node, found);
  return found;
}

describe("career navigation", () => {
  it("opens Evidence and Profile from the two steps of the Your career panel", () => {
    const onManageEvidence = vi.fn();
    const onManageProfile = vi.fn();
    const found = handlers(
      <HomeView
        workspaceTitle={null}
        profile={{ kind: "reviewed", version: 1 }}
        evidence={{
          kind: "selected",
          storeId: "store-1",
          knowledgeBaseId: "base-1",
          displayName: "Engineering",
          sourceCount: 5,
          blockedCount: 0,
        }}
        legacyEvidenceSourceCount={0}
        applications={{ status: "loading" }}
        now={new Date()}
        onOpenApplication={noop}
        onOpenApplications={() => undefined}
        onManageProfile={onManageProfile}
        onManageEvidence={onManageEvidence}
      />,
    );
    found.get("Review facts")?.();
    expect(onManageProfile).toHaveBeenCalledTimes(1);
    expect(onManageEvidence).not.toHaveBeenCalled();
    found.get("Add or manage documents")?.();
    expect(onManageEvidence).toHaveBeenCalledTimes(1);
  });

  it("crosses between the two pages through the switch", () => {
    const onOpenStep = { evidence: vi.fn(), profile: vi.fn() };
    handlers(<CareerPageTabs current="evidence" onOpen={onOpenStep} />).get("Profile")?.();
    expect(onOpenStep.profile).toHaveBeenCalledTimes(1);
    handlers(<CareerPageTabs current="profile" onOpen={onOpenStep} />).get("Evidence")?.();
    expect(onOpenStep.evidence).toHaveBeenCalledTimes(1);
  });
});

describe("career pages in another screen language", () => {
  afterEach(() => activateScreenLocale("en"));

  it("draws every visible text from the message catalogs", () => {
    activateScreenLocale("pseudo");
    for (const html of [evidencePage(), profilePage()]) {
      expect(untranslatedRuns(html, ["Redakloop"])).toEqual([]);
    }
  });
});
