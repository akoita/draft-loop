import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ThemeSetting } from "./theme-setting.js";

describe("ThemeSetting", () => {
  it("offers the three themes with exactly one pressed", () => {
    const html = renderToStaticMarkup(<ThemeSetting />);
    for (const label of ["Follow system", "Light", "Dark"]) {
      expect(html).toContain(`>${label}</button>`);
    }
    expect(html.match(/aria-pressed="true"/gu)).toHaveLength(1);
  });
});
