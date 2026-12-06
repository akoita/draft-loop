import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { browserNoticesState, browserNoticesStorageKey } from "./browser-notices.js";
import { BrowserNoticesSetting } from "./browser-notices-setting.js";

const stored = (value: string | null) => ({
  getItem: (key: string) => (key === browserNoticesStorageKey ? value : null),
});

describe("browser notifications for activity (#3561)", () => {
  it("is on only when chosen in this browser and still allowed", () => {
    expect(browserNoticesState(undefined, stored("on"))).toBe("unsupported");
    expect(browserNoticesState({ permission: "granted" }, stored("on"))).toBe("on");
    expect(browserNoticesState({ permission: "granted" }, stored(null))).toBe("off");
    expect(browserNoticesState({ permission: "default" }, stored("on"))).toBe("off");
    expect(browserNoticesState({ permission: "denied" }, stored("on"))).toBe("blocked");
  });

  it("says the state in words and names what its button does", () => {
    const onSet = async () => "on" as const;
    const off = renderToStaticMarkup(<BrowserNoticesSetting state="off" onSet={onSet} />);
    expect(off).toContain("Browser notifications in the background");
    expect(off).toContain(">Notify me<");
    const on = renderToStaticMarkup(<BrowserNoticesSetting state="on" onSet={onSet} />);
    expect(on).toContain(">Stop these notifications<");
    const blocked = renderToStaticMarkup(<BrowserNoticesSetting state="blocked" onSet={onSet} />);
    expect(blocked).toContain("blocks notifications");
    expect(blocked).toContain("disabled");
    expect(renderToStaticMarkup(<BrowserNoticesSetting state="unsupported" onSet={onSet} />)).toBe(
      "",
    );
  });
});
