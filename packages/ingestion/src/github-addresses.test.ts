import { describe, expect, it } from "vitest";
import { githubAddressesIn, githubRepositoryOf } from "./github-addresses.js";

describe("GitHub addresses in career evidence (#4200)", () => {
  it("reads accounts and repositories as a person writes them", () => {
    expect(
      githubAddressesIn([
        "Portfolio: https://github.com/ada-example (code) and www.github.com/ada-example.",
        "Built [Tidemark](https://github.com/ada-example/tidemark.git), see github.com/Ada-Example/Tidemark/blob/main/README.md.",
        "Contributed to https://github.com/other-org/lib.js.",
      ]),
    ).toEqual({
      logins: ["ada-example"],
      repositories: ["ada-example/tidemark", "other-org/lib.js"],
    });
  });

  it("leaves out GitHub's own pages, other hosts and subdomains", () => {
    expect(
      githubAddressesIn([
        "https://github.com/features/actions https://github.com/orgs/acme https://gist.github.com/ada/1",
        "https://notgithub.com/ada/x https://api.github.com/repos/a https://github.com/-bad/x",
      ]),
    ).toEqual({ logins: [], repositories: [] });
  });

  it("takes an address or the short form a person types", () => {
    expect(githubRepositoryOf(" ada-example/tidemark ")).toBe("ada-example/tidemark");
    expect(githubRepositoryOf("https://github.com/ada-example/tidemark/tree/main")).toBe(
      "ada-example/tidemark",
    );
    expect(githubRepositoryOf("https://github.com/ada-example")).toBeUndefined();
    expect(githubRepositoryOf("github.com/ada-example")).toBeUndefined();
    expect(githubRepositoryOf("https://gitlab.com/ada/x")).toBeUndefined();
    expect(githubRepositoryOf("ada/..")).toBeUndefined();
  });
});
