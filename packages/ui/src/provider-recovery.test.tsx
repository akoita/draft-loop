import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { ProviderFailureView } from "./model.js";
import {
  automaticRetryLine,
  noRetryLine,
  ProviderFailureStopView,
  providerFailureHeadline,
  providerRecoveryKind,
  ServiceCreditLine,
} from "./provider-recovery.js";

const failure: ProviderFailureView = {
  code: "invalid-response",
  explanation: "The provider returned a response that could not be validated.",
  provider: "openai",
  model: "critic-test",
  step: "critic",
  role: "critic",
  attempt: 1,
  maxAttempts: 3,
  retryAvailable: false,
  automaticRetry: true,
  retryNotBefore: null,
  availableActions: ["stop"],
  diagnostics: [],
};

describe("provider recovery", () => {
  it("tells retrying on its own, waiting for the person and no recovery apart", () => {
    expect(providerRecoveryKind(failure)).toBe("retrying");
    expect(
      providerRecoveryKind({
        ...failure,
        automaticRetry: false,
        retryAvailable: true,
        availableActions: ["retry", "stop"],
      }),
    ).toBe("waiting");
    expect(providerRecoveryKind({ ...failure, automaticRetry: false, attempt: 3 })).toBe(
      "unrecoverable",
    );
  });

  it("says a spent service account is not the member's to fix, and where their credits went", () => {
    const ownAccount: ProviderFailureView = {
      ...failure,
      code: "quota-exhausted",
      explanation: "Add credits, then start a new run.",
      automaticRetry: false,
    };
    const line = (serviceCredit: ProviderFailureView["serviceCredit"]) =>
      renderToStaticMarkup(
        <ServiceCreditLine
          failure={serviceCredit === undefined ? ownAccount : { ...ownAccount, serviceCredit }}
        />,
      );
    const service = { ...ownAccount, serviceCredit: "returned" } as const;

    expect(providerFailureHeadline(service)).toContain("on Redakloop's side");
    expect(providerFailureHeadline(service)).not.toContain("Add credits");
    expect(noRetryLine(service)).toContain("until we fix this");
    expect(line("returned")).toContain("are returned to your account");
    expect(line("used")).toContain("stay used");
    expect(line("extra-round-returned")).toContain("extra round are returned");

    // The person who runs the server owns the account, so the advice stays.
    expect(providerFailureHeadline(ownAccount)).toBe(ownAccount.explanation);
    expect(noRetryLine(ownAccount)).toContain("start a new review");
    expect(line(undefined)).toBe("");
  });

  it("names the next attempt and how long until it starts", () => {
    expect(automaticRetryLine(failure, 8_200)).toMatch(/^Attempt 2 of 3 starts in 9 seconds\./u);
    expect(automaticRetryLine({ ...failure, attempt: 2 }, 0)).toMatch(
      /^Attempt 3 of 3 is starting\./u,
    );
  });

  it("asks before stopping a run the host is still retrying", () => {
    const calls = { ask: vi.fn(), keep: vi.fn(), stop: vi.fn() };
    const view = (asking: boolean) =>
      ProviderFailureStopView({
        asking,
        onAsk: calls.ask,
        onKeepWaiting: calls.keep,
        onStop: calls.stop,
      });

    const closed = view(false);
    expect(renderToStaticMarkup(closed)).toContain("Stop run");
    closed.props.onClick();
    expect(calls.ask).toHaveBeenCalledOnce();
    expect(calls.stop).not.toHaveBeenCalled();

    const asking = renderToStaticMarkup(view(true));
    expect(asking).toContain("Stopping ends this review for good");
    expect(asking).toContain("Keep waiting");
    expect(asking).toContain("Stop for good");
  });
});
