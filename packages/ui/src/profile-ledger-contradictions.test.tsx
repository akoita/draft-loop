import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createLedgerCapabilities } from "./accomplishment-ledger-capabilities.js";
import type { LedgerEntryView } from "./accomplishment-ledger-contract.js";
import { validateLedgerContradictionsInput } from "./accomplishment-ledger-contract.js";
import type { CapabilityPort } from "./bridge.js";
import { normalizeLedgerContradictionsResult } from "./ledger-contradictions-contract.js";
import {
  LedgerContradictionCheck,
  LedgerEntryCheck,
  openLedgerContradictions,
} from "./profile-ledger-contradictions.js";

function entry(
  id: string,
  action: string,
  part: LedgerEntryView["part"]["value"],
): LedgerEntryView {
  return {
    id,
    subjectId: `s-${id}`,
    roleFactIds: [],
    action: { value: action },
    part: { value: part },
    skills: [],
    strength: "activity-only",
  };
}

const entries = [
  entry("e1", "Built the batch administration screen", "owned"),
  entry("e2", "Evolved the batch administration screen", "contributed"),
  entry("e3", "Ran the on-call rota", "owned"),
];
const contradictions = [
  {
    entryIds: ["e1", "e2"],
    kinds: ["extent" as const],
    question: "Did you build this screen or extend an existing one?",
  },
];

function render(overrides: Partial<Parameters<typeof LedgerContradictionCheck>[0]> = {}): string {
  return renderToStaticMarkup(
    <LedgerContradictionCheck
      entries={entries}
      facts={[]}
      busy={false}
      checking={false}
      contradictions={undefined}
      onCheck={() => undefined}
      onCorrect={() => undefined}
      {...overrides}
    />,
  );
}

describe("checking the accomplishment list for contradictions", () => {
  it("offers the check and says what it costs before any check", () => {
    const html = render();
    expect(html).toContain("Check my list for contradictions");
    expect(html).toContain("Makes one model call over your whole list.");
    expect(html).not.toContain("Confirm my part");
  });

  it("shows each question with the entries it is about", () => {
    const html = render({ contradictions });
    expect(html).toContain("1 question to answer.");
    expect(html).toContain("Did you build this screen or extend an existing one?");
    expect(html).toContain("Built the batch administration screen");
    expect(html).toContain("Evolved the batch administration screen");
    expect(html).not.toContain("Ran the on-call rota");
    expect(html).toContain("These do not conflict");
    expect(html).toContain("Look for more questions");
  });

  it("says so when the check found nothing, and locks the button while it runs", () => {
    expect(render({ contradictions: [] })).toContain("Nothing left to settle from this check.");
    const running = render({ checking: true });
    expect(running).toContain("Reading your list.");
    expect(running).toMatch(/<button[^>]*disabled=""[^>]*>Check my list for contradictions/u);
  });

  it("says when another look found nothing new", () => {
    expect(render({ contradictions, exhausted: true })).toContain("No new question was found.");
  });

  it("drops a question once fewer than two of its entries are open", () => {
    expect(openLedgerContradictions(contradictions, entries)).toHaveLength(1);
    const wrong = entries.map((item) =>
      item.id === "e2" ? { ...item, review: { wrong: true } } : item,
    );
    expect(openLedgerContradictions(contradictions, wrong)).toEqual([]);
    expect(openLedgerContradictions(contradictions, [entries[0] as LedgerEntryView])).toEqual([]);
  });
});

describe("checking one accomplishment against the list", () => {
  const first = entries[0] as LedgerEntryView;
  const renderEntry = (overrides: Partial<Parameters<typeof LedgerEntryCheck>[0]> = {}) =>
    renderToStaticMarkup(
      <LedgerEntryCheck
        entry={first}
        entries={entries}
        facts={[]}
        busy={false}
        checking={false}
        contradictions={undefined}
        onCheck={() => undefined}
        onCorrect={() => undefined}
        {...overrides}
      />,
    );

  it("offers the check, then shows its questions under the entry", () => {
    expect(renderEntry()).toContain("Check this against my list");
    expect(renderEntry({ checking: true })).toContain(
      "Looking for the same work told differently.",
    );
    const html = renderEntry({ contradictions });
    expect(html).toContain("Did you build this screen or extend an existing one?");
    expect(html).toContain("Evolved the batch administration screen");
  });

  it("says so when nothing disagrees, and ignores groups without the entry", () => {
    expect(renderEntry({ contradictions: [] })).toContain(
      "Nothing in your list disagrees with this one.",
    );
    const elsewhere = [{ ...contradictions[0], entryIds: ["e2", "e3"] }] as typeof contradictions;
    expect(renderEntry({ contradictions: elsewhere })).toContain(
      "Nothing in your list disagrees with this one.",
    );
  });
});

describe("the contradiction check's contract", () => {
  const result = {
    workspaceId: "w",
    profileId: "p",
    ledgerVersion: 4,
    checkedEntries: 3,
    contradictions,
  };

  it("keeps a well-formed answer and refuses a malformed one", () => {
    expect(normalizeLedgerContradictionsResult(result)).toEqual(result);
    expect(
      normalizeLedgerContradictionsResult({
        ...result,
        contradictions: [{ entryIds: ["e1"], kinds: [], question: "?" }],
      }),
    ).toBe(undefined);
    expect(normalizeLedgerContradictionsResult({ ...result, ledgerVersion: "4" })).toBe(undefined);
  });

  it("validates the groups already asked", () => {
    const input = { workspaceId: "w", profileId: "p", asked: [["e1", "e2"]] };
    expect(validateLedgerContradictionsInput(input)).toEqual(input);
    expect(validateLedgerContradictionsInput({ workspaceId: "w", profileId: "p" })).toEqual({
      workspaceId: "w",
      profileId: "p",
    });
    expect(validateLedgerContradictionsInput({ ...input, asked: [["e1"]] })).toBe(undefined);
    expect(validateLedgerContradictionsInput({ ...input, asked: "e1" })).toBe(undefined);
    const focused = { workspaceId: "w", profileId: "p", focus: "e1" };
    expect(validateLedgerContradictionsInput(focused)).toEqual(focused);
    expect(validateLedgerContradictionsInput({ ...focused, focus: "" })).toBe(undefined);
  });

  it("is offered only where the host has the command", async () => {
    const executed: unknown[] = [];
    const port = (commands: readonly string[]): CapabilityPort =>
      ({
        hasCapability: (command: string) => commands.includes(command),
        execute: async (command: unknown) => {
          executed.push(command);
          return { ok: true, value: result };
        },
      }) as unknown as CapabilityPort;
    const unwrap = <Value,>(answer: { readonly ok: boolean; readonly value?: Value }) =>
      answer.value as Value;
    const without = createLedgerCapabilities(port(["ledger.get", "ledger.build"]), unwrap as never);
    expect(without?.checkContradictions).toBe(undefined);
    const withCheck = createLedgerCapabilities(
      port(["ledger.get", "ledger.build", "ledger.contradictions"]),
      unwrap as never,
    );
    expect(await withCheck?.checkContradictions?.("w", "p")).toEqual(result);
    await withCheck?.checkContradictions?.("w", "p", [["e1", "e2"]]);
    expect(executed).toEqual([
      { type: "ledger.contradictions", input: { workspaceId: "w", profileId: "p" } },
      {
        type: "ledger.contradictions",
        input: { workspaceId: "w", profileId: "p", asked: [["e1", "e2"]] },
      },
    ]);
  });
});
