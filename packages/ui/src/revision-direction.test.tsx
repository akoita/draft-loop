import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createFixtureReviewState, type ReviewAction } from "./model.js";
import { ReviewWorkspace } from "./review.js";
import { ReviewFooter, type ReviewFooterProps } from "./review-footer.js";
import {
  maximumRevisionDirectionLength,
  requestRevisionAction,
  sendRevisionRequest,
} from "./revision-direction.js";
import { runAuthorInputDisplay } from "./run-author-input-display.js";

const noop = (): void => undefined;

describe("the recorded direction", () => {
  it("is shown with the run's author input", () => {
    const authorInput = {
      sentChunkCount: 3,
      sentFactCount: 1,
      unmatchedRequirements: [],
      candidateDirection: { text: "Drop certification dates.", createdAt: "2026-10-15T10:00:00Z" },
    };
    expect(runAuthorInputDisplay(authorInput)?.direction).toEqual(authorInput.candidateDirection);
  });
});

describe("the directions field", () => {
  const props = (direction: string): ReviewFooterProps =>
    ({
      blocker: { tone: "safe", text: "Ready" },
      readOnly: false,
      errorMessage: null,
      statusLine: "",
      detail: null,
      conditions: [],
      editNote: null,
      detailsOpen: false,
      onDetailsOpenChange: noop,
      recovery: null,
      approve: { disabled: true, onApprove: noop },
      override: null,
      revision: { disabled: false, onRequest: noop, direction, onDirectionChange: noop },
      exportAction: {
        disabled: true,
        pathLabel: "",
        again: false,
        pendingSeconds: null,
        onExport: noop,
      },
    }) as unknown as ReviewFooterProps;

  it("names the price of a round past the run's limits, without the keyboard shortcut (#3649)", () => {
    const html = renderToStaticMarkup(
      <ReviewFooter
        {...props("")}
        revision={{ ...props("").revision, extraRound: { credits: 1 } }}
      />,
    );
    expect(html).toContain("Request one more round (1 credit)");
    expect(html).toContain("One more round costs 1 credit");
    expect(html).not.toContain("Alt+R");
    expect(requestRevisionAction(" ", true)).toEqual({
      type: "request-revision",
      extraRound: true,
    });
  });

  it("sits beside Request revision, labelled optional and bounded", () => {
    const html = renderToStaticMarkup(<ReviewFooter {...props("")} />);
    expect(html).toContain("Directions for the author (optional)");
    expect(html).toContain(`maxLength="${maximumRevisionDirectionLength}"`);
    expect(html).toContain("not evidence");
    expect(html.indexOf("Directions for the author")).toBeLessThan(
      html.indexOf("Request revision"),
    );
    expect(html).not.toContain(`/${maximumRevisionDirectionLength}`);
  });

  it("shows the typed text and its length against the bound", () => {
    const html = renderToStaticMarkup(<ReviewFooter {...props("Lead with tokenisation")} />);
    expect(html).toContain("Lead with tokenisation");
    expect(html).toContain(`22/${maximumRevisionDirectionLength}`);
  });
});

describe("sending the directions", () => {
  it("sends the trimmed text with the request and clears the field after", () => {
    const calls: string[] = [];
    const sent: ReviewAction[] = [];
    sendRevisionRequest(
      "  Lead with tokenisation.  ",
      (action) => {
        calls.push("send");
        sent.push(action);
      },
      () => calls.push("clear"),
    );
    expect(sent).toEqual([
      { type: "request-revision", candidateDirection: "Lead with tokenisation." },
    ]);
    expect(calls).toEqual(["send", "clear"]);
  });

  it("sends a plain request when the field is blank", () => {
    expect(requestRevisionAction("   ")).toEqual({ type: "request-revision" });
    const clear = vi.fn();
    const send = vi.fn();
    sendRevisionRequest("", send, clear);
    expect(send).toHaveBeenCalledWith({ type: "request-revision" });
    expect(clear).toHaveBeenCalledOnce();
  });
});
