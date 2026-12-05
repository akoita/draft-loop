import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { WorkWithoutPullRequestSetting } from "./work-without-pull-request-setting.js";

const onSet = async () => undefined;

describe("notes about work without a pull request in Agents", () => {
  it("says it is on in words and offers to keep only shipped work", () => {
    const html = renderToStaticMarkup(<WorkWithoutPullRequestSetting accepted onSet={onSet} />);
    expect(html).toContain(">On</span>");
    expect(html).toContain("Notes about work without a pull request");
    expect(html).toContain("Only shipped work");
    expect(html).not.toContain('type="checkbox"');
  });

  it("says it is off and names the button that turns it on", () => {
    const html = renderToStaticMarkup(
      <WorkWithoutPullRequestSetting accepted={false} onSet={onSet} />,
    );
    expect(html).toContain(">Off</span>");
    expect(html).toContain("only work that shipped");
    expect(html).toContain(">Accept these notes<");
  });

  it("shows no state and a disabled button until the setting is read", () => {
    const html = renderToStaticMarkup(
      <WorkWithoutPullRequestSetting accepted={undefined} onSet={onSet} />,
    );
    expect(html).not.toContain(">On</span>");
    expect(html).toMatch(/disabled=""[^>]*>Accept these notes</u);
  });
});
