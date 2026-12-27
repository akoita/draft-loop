import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { KnowledgeStoreResult } from "./bridge.js";
import {
  activeKnowledgeBases,
  KnowledgeBaseList,
  KnowledgeInUseSummary,
  KnowledgeWorkspace,
  knowledgeBaseInUse,
  SavedKnowledgeStatus,
  safeKnowledgeBaseDisplayName,
  savedKnowledgeUnavailableMessage,
  selectCandidateKnowledgeBaseAndRefresh,
} from "./knowledge.js";
import { autoCreateHint, embeddedAutoCreateHint } from "./knowledge-current.js";

const store: KnowledgeStoreResult = {
  storeId: "store-1",
  knowledgeBases: [
    {
      id: "active-1",
      displayName: "Engineering",
      description: "",
      state: "active",
      isDefault: true,
    },
    { id: "archived-1", displayName: "Old", description: "", state: "archived", isDefault: false },
  ],
};

const noop = () => undefined;
const workspaceCapabilities = {
  selectCandidateKnowledgeBase: async () => ({ workspaceId: "workspace-1", entries: [] }),
};

function renderList(options: {
  bases?: typeof store.knowledgeBases;
  selected?: readonly string[];
  onAddDocument?: (storeId: string, knowledgeBaseId: string) => void;
}) {
  return renderToStaticMarkup(
    <KnowledgeBaseList
      storeId="store-1"
      knowledgeBases={options.bases ?? activeKnowledgeBases(store)}
      disabled={false}
      selectedKnowledgeBaseIds={options.selected ?? []}
      onSelect={noop}
      onAddDocument={options.onAddDocument}
    />,
  );
}

describe("candidate knowledge workspace", () => {
  it("points to the Career evidence card and names no store folder", () => {
    const html = renderToStaticMarkup(
      <KnowledgeWorkspace
        workspaceId="workspace-1"
        capabilities={{
          ...workspaceCapabilities,
          ensureDefaultCandidateKnowledgeBase: async () => ({
            storeId: "store-1",
            knowledgeBaseId: "active-1",
            displayName: "Career evidence",
            created: true,
          }),
        }}
        disabled={false}
        revision={3}
        onPendingChange={noop}
        onSelectionSaved={async () => true}
      />,
    );
    expect(html).toContain(autoCreateHint());
    expect(html).not.toContain("Create knowledge store");
    expect(html).not.toContain("Open knowledge store");
  });

  it("renders as the Knowledge base section of the Career evidence card when embedded", () => {
    const html = renderToStaticMarkup(
      <KnowledgeWorkspace
        workspaceId="workspace-1"
        capabilities={workspaceCapabilities}
        disabled={false}
        embedded
        onPendingChange={noop}
        onSelectionSaved={async () => true}
      />,
    );
    expect(html).toMatch(/^<section class="knowledge-section"/);
    expect(html).toContain(
      '<h3 id="candidate-knowledge-heading" tabindex="-1">Knowledge base</h3>',
    );
    expect(html).not.toContain("Manage career evidence");
    expect(html).not.toContain("eyebrow");
    expect(html).toContain("Where your evidence is kept.");
    expect(html).toContain(embeddedAutoCreateHint());
    expect(html).not.toContain(autoCreateHint());
  });

  it("renders nothing embedded when the host lacks the knowledge capabilities", () => {
    expect(
      renderToStaticMarkup(
        <KnowledgeWorkspace
          workspaceId="workspace-1"
          capabilities={{}}
          disabled={false}
          embedded
          onPendingChange={noop}
          onSelectionSaved={async () => true}
        />,
      ),
    ).toBe("");
  });

  it("lets the person name a new base", () => {
    const ensureDefaultCandidateKnowledgeBase = async () => ({
      storeId: "hosted-store",
      knowledgeBaseId: "kb-new",
      displayName: "Portfolio",
      created: true,
    });
    const render = (capabilities: Parameters<typeof KnowledgeWorkspace>[0]["capabilities"]) =>
      renderToStaticMarkup(
        <KnowledgeWorkspace
          workspaceId="workspace-1"
          capabilities={capabilities}
          disabled={false}
          embedded
          onPendingChange={noop}
          onSelectionSaved={async () => true}
        />,
      );

    const hosted = render({
      selectCandidateKnowledgeBase: workspaceCapabilities.selectCandidateKnowledgeBase,
      ensureDefaultCandidateKnowledgeBase,
    });
    expect(hosted).toContain("New knowledge base name");
    expect(hosted).toContain('id="candidate-knowledge-name"');
    expect(hosted).toMatch(/class="button button-primary"[^>]*>Create knowledge base</);
  });

  it("renders each knowledge base as a card with a Default chip and styled actions", () => {
    const html = renderList({
      bases: [
        ...activeKnowledgeBases(store),
        {
          id: "active-2",
          displayName: "Side projects",
          description: "",
          state: "active",
          isDefault: false,
        },
      ],
    });

    expect(html.match(/class="knowledge-base-card"/g)).toHaveLength(2);
    expect(html.match(/>Default</g)).toHaveLength(1);
    expect(html).toContain("<strong>Engineering</strong>");
    expect(html).toMatch(/class="button button-primary"[^>]*>Use this knowledge base</);
    expect(html).not.toContain(">Add file<");
    expect(html).not.toContain(">Add directory<");
    expect(html).not.toContain("legacy");
  });

  it("marks the bases the workspace already uses with one chip and no select button", () => {
    const bases = [
      ...activeKnowledgeBases(store),
      {
        id: "active-2",
        displayName: "Side projects",
        description: "",
        state: "active" as const,
        isDefault: false,
      },
    ];
    const html = renderList({ bases, selected: ["active-2"] });
    expect(html.match(/>In use</g)).toHaveLength(1);
    expect(html.match(/<span class="meta-chip">In use<\/span>/g)).toHaveLength(1);
    expect(html.match(/>Use this knowledge base</g)).toHaveLength(1);

    const none = renderList({ bases });
    expect(none).not.toContain("In use");
    expect(none.match(/>Use this knowledge base</g)).toHaveLength(2);
  });

  it("offers to fill a base the workspace does not use yet, so a new base is never a dead end", () => {
    const bases = [
      ...activeKnowledgeBases(store),
      {
        id: "active-2",
        displayName: "Side projects",
        description: "",
        state: "active" as const,
        isDefault: false,
      },
    ];
    const html = renderList({ bases, selected: ["active-1"], onAddDocument: noop });
    expect(html.match(/>Add a document and use it</g)).toHaveLength(1);
    expect(renderList({ bases, selected: ["active-1"] })).not.toContain("Add a document");
  });

  it("folds to the active base in use in the open store, and to nothing otherwise", () => {
    expect(knowledgeBaseInUse(store, { storeId: "store-1", ids: ["active-1"] })?.id).toBe(
      "active-1",
    );
    expect(knowledgeBaseInUse(store, { storeId: "store-1", ids: ["archived-1"] })).toBeUndefined();
    expect(knowledgeBaseInUse(store, { storeId: "store-2", ids: ["active-1"] })).toBeUndefined();
    expect(knowledgeBaseInUse(store, null)).toBeUndefined();
    expect(knowledgeBaseInUse(null, { storeId: "store-1", ids: ["active-1"] })).toBeUndefined();
  });

  it("shows the base in use on one line with a Change disclosure", () => {
    const closed = renderToStaticMarkup(
      <KnowledgeInUseSummary displayName="Career evidence" open={false} onToggle={noop} />,
    );
    expect(closed).toContain("Stored in knowledge base <strong>Career evidence</strong>");
    expect(closed).toContain('<span class="meta-chip">In use</span>');
    expect(closed).toMatch(
      /aria-expanded="false" aria-controls="candidate-knowledge-change"[^>]*>Change</,
    );
    expect(
      renderToStaticMarkup(
        <KnowledgeInUseSummary displayName="Career evidence" open onToggle={noop} />,
      ),
    ).toContain('aria-expanded="true"');
  });

  it("explains an unavailable saved store and shows loading", () => {
    expect(renderToStaticMarkup(<SavedKnowledgeStatus loading={false} unavailable />)).toContain(
      savedKnowledgeUnavailableMessage(),
    );
    expect(savedKnowledgeUnavailableMessage()).toBe(
      "Your saved documents could not be opened. Reload the page to try again.",
    );
    expect(renderToStaticMarkup(<SavedKnowledgeStatus loading unavailable />)).toContain(
      "Loading saved knowledge…",
    );
    expect(renderToStaticMarkup(<SavedKnowledgeStatus loading={false} unavailable={false} />)).toBe(
      "",
    );
  });

  it("keeps the empty message as a hint", () => {
    const html = renderList({ bases: [] });
    expect(html).toContain("No active knowledge bases are available.");
    expect(html).not.toContain("knowledge-base-card");
  });

  it("lists only active bases and avoids rendering path-like names", () => {
    expect(activeKnowledgeBases(store).map(({ id }) => id)).toEqual(["active-1"]);
    expect(safeKnowledgeBaseDisplayName("/home/candidate/profile.md")).toBe("Knowledge base");
    expect(safeKnowledgeBaseDisplayName("D:\\candidate\\profile.md")).toBe("Knowledge base");
    expect(safeKnowledgeBaseDisplayName("Engineering")).toBe("Engineering");
  });

  it("explains when the host does not provide the complete capability set", () => {
    const html = renderToStaticMarkup(
      <KnowledgeWorkspace
        workspaceId="workspace-1"
        capabilities={{}}
        disabled={false}
        onPendingChange={() => undefined}
        onSelectionSaved={async () => true}
      />,
    );

    expect(html).toContain("Knowledge-store selection is unavailable");
    expect(html).toContain("Career evidence");
  });

  it("accepts only the exact one-base result before refreshing the same workspace", async () => {
    const refresh = vi.fn(async () => true);
    const select = vi.fn(async () => ({
      workspaceId: "workspace-1",
      entries: [{ storeId: "store-1", knowledgeBaseId: "active-1" }],
    }));

    await expect(
      selectCandidateKnowledgeBaseAndRefresh({
        workspaceId: "workspace-1",
        storeId: "store-1",
        knowledgeBaseId: "active-1",
        isCurrent: () => true,
        select,
        refresh,
      }),
    ).resolves.toBe(true);
    expect(select).toHaveBeenCalledWith("workspace-1", {
      storeId: "store-1",
      knowledgeBaseId: "active-1",
    });
    expect(refresh).toHaveBeenCalledWith("workspace-1");
  });

  it("rejects mismatched selection results without reporting a refresh", async () => {
    const refresh = vi.fn(async () => true);

    await expect(
      selectCandidateKnowledgeBaseAndRefresh({
        workspaceId: "workspace-1",
        storeId: "store-1",
        knowledgeBaseId: "active-1",
        isCurrent: () => true,
        select: async () => ({
          workspaceId: "workspace-2",
          entries: [{ storeId: "store-1", knowledgeBaseId: "active-1" }],
        }),
        refresh,
      }),
    ).rejects.toThrow("Selection result did not match");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("ignores stale completions and native selection failures", async () => {
    const refresh = vi.fn(async () => true);
    const select = async () => ({
      workspaceId: "workspace-1",
      entries: [{ storeId: "store-1", knowledgeBaseId: "active-1" }],
    });

    await expect(
      selectCandidateKnowledgeBaseAndRefresh({
        workspaceId: "workspace-1",
        storeId: "store-1",
        knowledgeBaseId: "active-1",
        isCurrent: () => false,
        select,
        refresh,
      }),
    ).resolves.toBe(false);
    await expect(
      selectCandidateKnowledgeBaseAndRefresh({
        workspaceId: "workspace-1",
        storeId: "store-1",
        knowledgeBaseId: "active-1",
        isCurrent: () => true,
        select: async () => {
          throw new Error("native dialog canceled");
        },
        refresh,
      }),
    ).rejects.toThrow("native dialog canceled");
    expect(refresh).not.toHaveBeenCalled();
  });
});
