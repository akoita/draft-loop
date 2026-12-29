import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import {
  main,
  markProduction,
  parseChanges,
  renderServerReleaseNotes,
  SERVER_RELEASE_FILE,
  serverReleaseTitle,
  validateServerReleaseMetadata,
} from "./server-release.mjs";

const metadata = Object.freeze({
  project: "draft-loop",
  stage: "client-server-version",
  channel: "staging",
  stageIssue: 1359,
  milestone: 53,
  knownLimitations: ["Staging only.", "Invite only."],
});
const commit = "cf33930aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const validationUrl = "https://github.com/akoita/draft-loop/actions/runs/1";
const pull = "https://github.com/akoita/draft-loop/pull";
const generated = [
  "## What's Changed",
  `* feat(evidence): read certificates in PDF (#10) by @someone in ${pull}/11`,
  `* refactor: remove code nothing uses any more (#12) by @someone in ${pull}/13`,
  `* Make addresses clickable by @someone in ${pull}/14`,
  `* fix(ui)!: keep the focus: once (#15) (#16) by @app[bot] in ${pull}/17`,
  `* feat: import a folder of certificates by @someone in ${pull}/18`,
  "",
  "**Full Changelog**: https://github.com/akoita/draft-loop/compare/server-v0.4.9...server-v0.5.0",
].join("\n");

const temporaryDirectories = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

function capture() {
  let text = "";
  return { write: (chunk) => (text += chunk), text: () => text };
}

describe("server release metadata", () => {
  test("the repository's own server-release.json is valid", () => {
    const own = JSON.parse(readFileSync(SERVER_RELEASE_FILE, "utf8"));
    assert.deepEqual(validateServerReleaseMetadata(own), []);
  });

  test("the repository's own file holds no text about one release, which would pile up", () => {
    const own = JSON.parse(readFileSync(SERVER_RELEASE_FILE, "utf8"));
    assert.deepEqual(Object.keys(own).sort(), Object.keys(metadata).sort());
  });

  test("still reads a tag whose file has a summary and its limitations as one string", () => {
    const old = { ...metadata, releaseName: "Old", summary: "Old text.", knownLimitations: "One." };
    assert.deepEqual(validateServerReleaseMetadata(old), []);
    const notes = renderServerReleaseNotes(old, { tag: "server-v0.5.0", commit, validationUrl });
    assert.match(notes, /^- One\.$/m);
    assert.doesNotMatch(notes, /Old text/);
  });

  test("names every missing or malformed field", () => {
    assert.deepEqual(
      validateServerReleaseMetadata({
        ...metadata,
        stage: " ",
        milestone: 0,
        knownLimitations: [""],
      }),
      [
        "stage must be a non-empty string",
        "milestone must be a positive integer",
        "knownLimitations must be a list of non-empty strings",
      ],
    );
    assert.deepEqual(validateServerReleaseMetadata([]), [
      "server-release.json must contain a JSON object",
    ]);
  });

  test("refuses cloud identifiers and email addresses in public notes", () => {
    const problems = validateServerReleaseMetadata({
      ...metadata,
      stage: "Deployed by the draft-loop-iac workflow to api-abc.a.run.app.",
      knownLimitations: ["Ask someone@example.com."],
    });
    assert.deepEqual(problems, [
      "stage names the private infrastructure repository",
      "stage names a Cloud Run address",
      "knownLimitations names an email address",
    ]);
  });
});

describe("server release notes", () => {
  test("reads each pull request's words, group and link", () => {
    assert.deepEqual(
      parseChanges(generated).map(({ group, text, number }) => [group, text, number]),
      [
        ["New", "Read certificates in PDF", "11"],
        ["Behind the scenes", "Remove code nothing uses any more", "13"],
        ["Improved", "Make addresses clickable", "14"],
        ["Fixed", "Keep the focus: once", "17"],
        ["New", "Import a folder of certificates", "18"],
      ],
    );
  });

  test("titles the release after its own changes", () => {
    const tag = "server-v0.5.0";
    assert.equal(
      serverReleaseTitle(tag, generated),
      "Hosted service server-v0.5.0: Import a folder of certificates (and 3 more)",
    );
    assert.equal(
      serverReleaseTitle(tag, `* docs: explain by @someone in ${pull}/1`),
      "Hosted service server-v0.5.0: maintenance",
    );
    assert.equal(serverReleaseTitle(tag), "Hosted service server-v0.5.0");
    assert.throws(() => serverReleaseTitle("v0.5.0"), /not server-vX\.Y\.Z/);
  });

  test("renders what changed, grouped, before the release's facts", () => {
    const tag = "server-v0.5.0";
    const facts = [
      "## About this release",
      "",
      "Channel: staging",
      `Source commit: ${commit}`,
      `Validation: ${validationUrl} (CI on the source commit); the synthetic smoke passed on staging.`,
      "Roadmap stage: client-server-version (https://github.com/akoita/draft-loop/issues/1359)",
      "Milestone: https://github.com/akoita/draft-loop/milestone/53",
      "SBOM: CycloneDX JSON is attached to the release.",
      "",
      "<details>",
      "<summary>Known limitations</summary>",
      "",
      "- Staging only.",
      "- Invite only.",
      "",
      "</details>",
      "",
    ];
    assert.equal(
      renderServerReleaseNotes(metadata, { tag, commit, validationUrl, generated }),
      [
        "## What changed",
        "",
        "### New",
        "",
        `- Read certificates in PDF ([#11](${pull}/11))`,
        `- Import a folder of certificates ([#18](${pull}/18))`,
        "",
        "### Improved",
        "",
        `- Make addresses clickable ([#14](${pull}/14))`,
        "",
        "### Fixed",
        "",
        `- Keep the focus: once ([#17](${pull}/17))`,
        "",
        "<details>",
        "<summary>Behind the scenes (1)</summary>",
        "",
        `- Remove code nothing uses any more ([#13](${pull}/13))`,
        "",
        "</details>",
        "",
        "[Every commit in this release](https://github.com/akoita/draft-loop/compare/server-v0.4.9...server-v0.5.0)",
        "",
        ...facts,
      ].join("\n"),
    );
    // Without GitHub's list, the workflow can append that list itself.
    assert.equal(
      renderServerReleaseNotes(metadata, { tag, commit, validationUrl }),
      facts.join("\n"),
    );
  });

  test("links validation only to a public CI run and takes only a full sha", () => {
    const tag = "server-v0.5.0";
    assert.throws(
      () =>
        renderServerReleaseNotes(metadata, { tag, commit, validationUrl: "https://example.com/1" }),
      /CI run of the public repository/,
    );
    assert.throws(
      () => renderServerReleaseNotes(metadata, { tag, commit: "cf33930", validationUrl }),
      /not a full commit sha/,
    );
  });

  test("marks production once, under the channel", () => {
    const body = "Roadmap stage: x\nChannel: staging\nSource commit: y\n";
    const marked = markProduction(body, "2026-10-27");
    assert.equal(
      marked,
      "Roadmap stage: x\nChannel: staging\nProduction: deployed on 2026-10-27.\nSource commit: y\n",
    );
    assert.equal(markProduction(marked, "2026-10-28"), marked);
    assert.throws(() => markProduction(body, "27/10/2026"), /not YYYY-MM-DD/);
  });
});

describe("server release command", () => {
  test("writes notes from a metadata file and reports bad input with exit code 1", () => {
    const directory = mkdtempSync(join(tmpdir(), "draft-loop-server-release-"));
    temporaryDirectories.push(directory);
    const file = join(directory, "metadata.json");
    const notes = join(directory, "notes.md");
    writeFileSync(file, JSON.stringify(metadata), "utf8");
    const changes = join(directory, "changes.md");
    writeFileSync(changes, generated, "utf8");
    const args = ["--tag", "server-v0.5.0", "--commit", commit, "--validation", validationUrl];
    assert.equal(
      main(["notes", ...args, "--changes", changes, "--metadata", file, "--output", notes]),
      0,
    );
    assert.match(readFileSync(notes, "utf8"), /^## What changed\n/);

    const stdout = capture();
    assert.equal(main(["title", "--tag", "server-v0.5.0", "--changes", changes], { stdout }), 0);
    assert.equal(
      stdout.text(),
      "Hosted service server-v0.5.0: Import a folder of certificates (and 3 more)\n",
    );

    const stderr = capture();
    writeFileSync(file, JSON.stringify({ ...metadata, stageIssue: "x" }), "utf8");
    assert.equal(main(["check", "--metadata", file], { stderr }), 1);
    assert.match(stderr.text(), /stageIssue must be a positive integer/);
    assert.equal(main(["unknown"], { stderr }), 2);
  });
});
