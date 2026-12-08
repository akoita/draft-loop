import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TakenOutList } from "./simple-path-taken-out.js";

describe("Taken out list (#3620)", () => {
  it("names each claim taken out and how to bring one back", () => {
    const html = renderToStaticMarkup(
      <TakenOutList
        claims={[
          { round: 1, message: "Led 40 engineers has no source" },
          { round: 2, message: "30% growth has no source" },
        ]}
      />,
    );
    expect(html).toContain("2 claims taken out because no document shows them");
    expect(html).toContain("<li>Led 40 engineers has no source</li>");
    expect(html).toContain("add a document that shows it in Career evidence");
  });

  it("shows nothing when nothing was taken out", () => {
    expect(renderToStaticMarkup(<TakenOutList claims={[]} />)).toBe("");
  });
});
