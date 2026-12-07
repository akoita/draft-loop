import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { type DisplayMode, DisplayPreferenceProvider } from "./display-preference.js";
import { SettingsFold } from "./settings-fold.js";
import { AgentsFoldSummary, NotificationsFoldSummary } from "./settings-summaries.js";

function withMode(mode: DisplayMode | null, node: React.ReactNode) {
  return renderToStaticMarkup(
    <DisplayPreferenceProvider
      value={{ preference: { mode, guideHidden: false }, choose: () => undefined }}
    >
      {node}
    </DisplayPreferenceProvider>,
  );
}

describe("a settings fold", () => {
  const fold = (
    <SettingsFold title="Agents" summary={<span>state</span>}>
      <p>Inside</p>
    </SettingsFold>
  );

  it("is folded on the simple path and open with Show everything", () => {
    for (const mode of ["guided", "standard", null] as const) {
      expect(withMode(mode, fold)).toMatch(/^<details class="settings-fold">/);
    }
    expect(withMode("everything", fold)).toMatch(/^<details class="settings-fold" open="">/);
  });

  it("names its title and what is on in the folded line", () => {
    expect(withMode(null, fold)).toContain(
      '<summary><span class="settings-fold-title">Agents</span><span>state</span></summary>',
    );
  });
});

describe("the folded lines' states", () => {
  it("says whether agents may add notes and how many are connected", () => {
    const html = renderToStaticMarkup(<AgentsFoldSummary notes connected={0} />);
    expect(html).toContain('<span class="state-pill">On</span> Notes from agents');
    expect(html).toContain("No agent connected");
    expect(renderToStaticMarkup(<AgentsFoldSummary notes={false} connected={2} />)).toContain(
      '<span class="status-tag">Off</span> Notes from agents</span></span><span class="settings-fold-note">2 agents connected',
    );
  });

  it("leaves out what is not read yet", () => {
    expect(
      renderToStaticMarkup(<AgentsFoldSummary notes={undefined} connected={undefined} />),
    ).toBe('<span class="settings-fold-summary"></span>');
  });

  it("names each notification on or off, and leaves out one the host does not offer", () => {
    const html = renderToStaticMarkup(<NotificationsFoldSummary approvalEmail browser={false} />);
    expect(html).toContain('<span class="state-pill">On</span> Approval email');
    expect(html).toContain('<span class="status-tag">Off</span> Browser notifications');
    expect(
      renderToStaticMarkup(<NotificationsFoldSummary approvalEmail={null} browser />),
    ).not.toContain("Approval email");
  });
});
