import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ApprovalEmailSetting } from "./approval-email-setting.js";

const onSet = async () => undefined;

describe("the approval email switch in Agents", () => {
  it("says it is off, what it would send, and names the button that turns it on", () => {
    const html = renderToStaticMarkup(<ApprovalEmailSetting enabled={false} onSet={onSet} />);
    expect(html).toContain(">Off</span>");
    expect(html).toContain("nothing from your documents");
    expect(html).toContain(">Email me<");
    expect(html).not.toContain('type="checkbox"');
  });

  it("says it is on and offers to stop", () => {
    const html = renderToStaticMarkup(<ApprovalEmailSetting enabled onSet={onSet} />);
    expect(html).toContain(">On</span>");
    expect(html).toContain(">Stop these emails<");
    expect(html).not.toContain(">Email me<");
  });

  it("shows no state and a disabled button until the setting is read", () => {
    const html = renderToStaticMarkup(<ApprovalEmailSetting enabled={undefined} onSet={onSet} />);
    expect(html).not.toContain(">Off</span>");
    expect(html).toMatch(/disabled=""[^>]*>Email me</u);
  });
});
