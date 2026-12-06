import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { findRoleOrderIssues, roleEnd } from "./role-order.js";

function experience(...lines: readonly string[]): Pick<DraftArtifact, "sections"> {
  return {
    sections: [
      {
        id: "experience",
        kind: "experience",
        title: "Experience",
        blocks: lines.flatMap((text, index) => [
          { id: `role-${index}`, type: "paragraph", text },
          { id: `bullet-${index}`, type: "bullet", text: "Built a fictional service." },
        ]),
      },
    ],
  } as unknown as Pick<DraftArtifact, "sections">;
}

describe("roleEnd", () => {
  it.each([
    ["Engineer | Northwind | Jan 2020 – Mar 2022", { year: 2022, month: 3 }],
    ["Engineer | Northwind | 2015 - 2018", { year: 2018, month: 0 }],
    ["Engineer | Northwind | 2023 – Present", { year: Number.POSITIVE_INFINITY, month: 0 }],
    ["Ingénieur | Globex | sept. 2019 – déc. 2021, Paris", { year: 2021, month: 12 }],
  ])("reads the end of %j", (header, expected) => {
    expect(roleEnd(header)).toEqual(expected);
  });

  it.each(["Engineer at Northwind", "Engineer | Northwind", "Engineer | 2020"])(
    "reads no range in %j",
    (header) => {
      expect(roleEnd(header)).toBeUndefined();
    },
  );
});

describe("findRoleOrderIssues", () => {
  it("accepts roles newest first, ongoing first", () => {
    expect(
      findRoleOrderIssues(
        experience(
          "Lead | Globex | 2023 – Present",
          "Engineer | Northwind | 2020 – 2022",
          "Developer | Initech | 2015 – 2018",
        ),
      ),
    ).toEqual([]);
  });

  it("flags a role that ended after the role above it", () => {
    const issues = findRoleOrderIssues(
      experience(
        "Lead | Globex | 2023 – Present",
        "Developer | Initech | 2015 – 2018",
        "Engineer | Northwind | 2020 – 2022",
      ),
    );
    expect(issues).toEqual([
      expect.objectContaining({ code: "experience-out-of-order", blockId: "role-2" }),
    ]);
  });

  it("does not guess when the same year has no months", () => {
    expect(
      findRoleOrderIssues(
        experience("Engineer | Northwind | 2019 – 2021", "Developer | Initech | 2020 – 2021"),
      ),
    ).toEqual([]);
  });

  it("compares months within one year and skips undated headers", () => {
    expect(
      findRoleOrderIssues(
        experience(
          "Engineer | Northwind | Jan 2020 – Mar 2021",
          "Fictional side project",
          "Developer | Initech | Feb 2019 – Nov 2021",
        ),
      ),
    ).toHaveLength(1);
  });
});
