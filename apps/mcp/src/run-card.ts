import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/**
 * The run card (#3408): an MCP Apps view (the `ui://` resource extension, protocol 2026-01-26)
 * that an assistant such as ChatGPT or Claude shows in the chat when `get_run_status` or
 * `get_review` answers. It draws the tool's structured result: the run's state and round and,
 * from a review, whether the candidate can approve and the findings that need a decision. While
 * the run is still working it asks for `get_run_status` every few seconds, because the server
 * cannot post into the chat between turns, and it stops once the run waits for the candidate or
 * ends. It reads nothing else and keeps nothing: no storage, no network of its own. Hosts
 * without MCP Apps ignore it and keep the text answer. It decides nothing.
 */

export const runCardUri = "ui://redakloop/run-card.html";
export const runCardMimeType = "text/html;profile=mcp-app";

/** What a tool that answers with a run or a review carries so a host draws the card. */
export const runCardToolMeta = { ui: { resourceUri: runCardUri } } as const;

/** How often the card asks again while the run works, and for how long at most. */
export const runCardRefreshMs = 5_000;
export const runCardRefreshLimitMs = 30 * 60_000;

/** The states in which the run is still working on its own. */
export const workingStates = ["collecting", "ingesting", "drafting", "reviewing", "revising"];

const escapeForScript = (value: unknown) => JSON.stringify(value).replaceAll("<", "\\u003c");

/** The card's page, self-contained; `appUrl` is where "Open in Redakloop" leads. */
export function runCardHtml(appUrl: string): string {
  const settings = escapeForScript({
    appUrl,
    refreshMs: runCardRefreshMs,
    refreshLimitMs: runCardRefreshLimitMs,
    workingStates,
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Redakloop run</title>
<style>
:root { color-scheme: light dark; --bg: #ffffff; --fg: #1d1d1f; --muted: #5f6368; --line: #e3e3e0;
  --accent: #136f5b; --accent-fg: #ffffff; --block: #b3261e; --block-bg: #fbe9e7; --warn: #8a5a00;
  --warn-bg: #fff4dc; --ok: #1e6b35; --ok-bg: #e6f4ea; }
:root[data-theme="dark"] { --bg: #1f1f1f; --fg: #ececec; --muted: #a8a8a8; --line: #3a3a3a;
  --accent: #4fb39b; --accent-fg: #0d1f1a; --block: #f2b8b5; --block-bg: #3a1f1d; --warn: #f5cf7a;
  --warn-bg: #3a2e14; --ok: #8fd3a3; --ok-bg: #1c3324; }
* { box-sizing: border-box; }
body { margin: 0; padding: 16px; background: var(--bg); color: var(--fg);
  font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
header { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
h1 { font-size: 16px; margin: 0; }
.badge { border-radius: 999px; padding: 2px 10px; font-size: 12px; font-weight: 600;
  background: var(--warn-bg); color: var(--warn); white-space: nowrap; }
.badge.ok { background: var(--ok-bg); color: var(--ok); }
.badge.block { background: var(--block-bg); color: var(--block); }
.meta { color: var(--muted); margin: 4px 0 12px; }
.stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 12px 0; }
.stat { border: 1px solid var(--line); border-radius: 8px; padding: 8px; }
.stat b { display: block; font-size: 20px; }
.stat span { color: var(--muted); font-size: 12px; }
.reasons { border-left: 3px solid var(--block); background: var(--block-bg); padding: 8px 10px;
  border-radius: 4px; margin: 12px 0; }
.reasons p { margin: 0 0 4px; } .reasons p:last-child { margin: 0; }
ul { list-style: none; padding: 0; margin: 0; }
li { border-top: 1px solid var(--line); padding: 8px 0; }
li .tag { font-size: 11px; font-weight: 700; text-transform: uppercase; margin-right: 6px; }
li .tag.blocking { color: var(--block); } li .tag.warning { color: var(--warn); }
.more { color: var(--muted); padding-top: 6px; }
footer { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 14px; }
button { font: inherit; font-weight: 600; border: 0; border-radius: 8px; padding: 8px 14px;
  background: var(--accent); color: var(--accent-fg); cursor: pointer; }
.live { color: var(--muted); font-size: 12px; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.actions button, .reason button { font-size: 12px; padding: 4px 10px; background: transparent;
  color: var(--fg); border: 1px solid var(--line); }
.actions button:hover, .reason button:hover { border-color: var(--accent); }
.reason { display: flex; gap: 6px; margin-top: 6px; }
.reason input { flex: 1; min-width: 0; font: inherit; font-size: 13px; padding: 4px 8px;
  border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--fg); }
.decided { color: var(--muted); font-size: 12px; margin-left: 6px; }
.status { color: var(--muted); font-size: 12px; min-height: 1em; margin: 6px 0 0; }
.status.error { color: var(--block); }
#more { background: transparent; color: var(--accent); border: 0; padding: 6px 0; }
[hidden] { display: none !important; }
</style>
</head>
<body>
<header><h1 id="title">CV run</h1><span id="badge" class="badge">…</span></header>
<p class="meta" id="meta">Waiting for the run…</p>
<div id="review" hidden>
  <div class="stats">
    <div class="stat"><b id="blocking">0</b><span>blocking to decide</span></div>
    <div class="stat"><b id="warnings">0</b><span>warnings to decide</span></div>
    <div class="stat"><b id="resolved">0</b><span>resolved</span></div>
  </div>
  <div class="reasons" id="reasons" hidden></div>
  <ul id="findings"></ul>
  <button id="more" type="button" hidden></button>
  <p class="status" id="status" role="status"></p>
</div>
<p class="meta" id="next"></p>
<footer><span class="live" id="live"></span><button id="open" type="button">Open in Redakloop</button></footer>
<script>
(() => {
  const settings = ${settings};
  let shown = 6;
  let latest = null;
  let busy = false;
  const choices = [
    ["accept", "Accept", false],
    ["reject", "Reject", true],
    ["known_gap", "Known gap", true],
    ["defer", "Defer", false],
  ];
  let nextId = 1;
  const pending = new Map();
  let runId = null;
  let startedAt = Date.now();
  let timer = null;

  const send = (message) => window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    send({ id, method, params });
  });
  const notify = (method, params) => send({ method, params });
  const byId = (id) => document.getElementById(id);
  const text = (id, value) => { byId(id).textContent = value; };
  const words = (state) => String(state || "").replaceAll("-", " ");

  function setTheme(theme) {
    if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;
    else if (window.matchMedia("(prefers-color-scheme: dark)").matches) document.documentElement.dataset.theme = "dark";
  }

  function badge(result) {
    const element = byId("badge");
    element.className = "badge";
    if (result.state === "awaiting-approval") {
      element.textContent = "Awaiting your approval";
      if (result.approvable === false) element.classList.add("block");
    } else if (result.state === "approved" || result.state === "exported") {
      element.textContent = result.state === "exported" ? "Exported" : "Approved";
      element.classList.add("ok");
    } else if (settings.workingStates.includes(result.state)) {
      element.textContent = "Working: " + words(result.state);
    } else {
      element.textContent = words(result.state);
    }
  }

  function drawReview(result) {
    byId("review").hidden = false;
    text("blocking", String(result.counts.blocking_open));
    text("warnings", String(result.counts.warnings_open));
    text("resolved", String(result.counts.resolved));
    const reasons = byId("reasons");
    reasons.replaceChildren();
    for (const reason of result.blocked_because) {
      const line = document.createElement("p");
      line.textContent = reason;
      reasons.append(line);
    }
    reasons.hidden = result.blocked_because.length === 0;
    const list = byId("findings");
    list.replaceChildren();
    const deciding = result.state === "awaiting-approval";
    for (const finding of result.findings.slice(0, shown)) {
      const item = document.createElement("li");
      const tag = document.createElement("span");
      tag.className = "tag " + (finding.blocking ? "blocking" : "warning");
      tag.textContent = finding.blocking ? "Blocking" : finding.severity;
      item.append(tag, document.createTextNode(finding.message));
      if (finding.decision !== "pending") {
        const decided = document.createElement("span");
        decided.className = "decided";
        decided.textContent = "(" + finding.decision + ")";
        item.append(decided);
      }
      if (deciding) item.append(actionsFor(finding));
      list.append(item);
    }
    const more = byId("more");
    const left = result.findings.length - shown;
    more.hidden = left <= 0;
    more.textContent = left > 0 ? "Show " + Math.min(left, 6) + " more" : "";
  }

  /** The decision buttons of one finding; a rejection or a known gap first asks for the reason. */
  function actionsFor(finding) {
    const row = document.createElement("div");
    row.className = "actions";
    for (const [decision, label, needsReason] of choices) {
      if (decision === "known_gap" && !finding.blocking) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", () => {
        if (!needsReason) return decide(finding.finding_id, decision);
        // No <form>: hosts sandbox the card without allow-forms, which blocks a submission.
        const form = document.createElement("div");
        form.className = "reason";
        const input = document.createElement("input");
        input.type = "text";
        input.maxLength = 2000;
        input.placeholder = "Your reason";
        input.setAttribute("aria-label", label + ": your reason");
        const save = document.createElement("button");
        save.type = "button";
        save.textContent = "Save reason";
        form.append(input, save);
        const submit = () => {
          if (input.value.trim() !== "") decide(finding.finding_id, decision, input.value.trim());
        };
        save.addEventListener("click", submit);
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") submit();
        });
        row.replaceWith(form);
        input.focus();
      });
      row.append(button);
    }
    return row;
  }

  function status(message, failed) {
    const element = byId("status");
    element.textContent = message;
    element.className = failed ? "status error" : "status";
  }

  async function decide(findingId, decision, reason) {
    if (busy || runId === null) return;
    busy = true;
    status("Saving…", false);
    try {
      const answer = await request("tools/call", {
        name: "decide_findings",
        arguments: { run_id: runId, decisions: [{ finding_id: findingId, decision, ...(reason ? { reason } : {}) }] },
      });
      const outcome = answer && answer.structuredContent && answer.structuredContent.outcomes
        ? answer.structuredContent.outcomes[0] : null;
      if (!outcome || !outcome.recorded) {
        const message = outcome && outcome.error ? outcome.error
          : (answer && answer.content && answer.content[0] && answer.content[0].text) || "Not saved.";
        status(message, true);
      } else {
        status("Saved. You can change it until you approve.", false);
      }
      const fresh = await request("tools/call", {
        name: "get_review",
        arguments: { run_id: runId, include_draft: false },
      });
      if (fresh && fresh.structuredContent) draw(fresh.structuredContent);
    } catch (error) {
      status((error && error.message) || "Not saved; try again or decide in Redakloop.", true);
    } finally {
      busy = false;
    }
  }

  function draw(result) {
    if (!result || typeof result.run_id !== "string") return;
    latest = result;
    runId = result.run_id;
    badge(result);
    text("meta", "Round " + result.round + (result.current_step ? " · " + words(result.current_step) : ""));
    if (Array.isArray(result.findings) && result.counts) drawReview(result);
    else if (typeof result.finding_count === "number" && result.state === "awaiting-approval") {
      text("meta", "Round " + result.round + " · " + result.finding_count + " findings recorded");
    }
    text("next", result.state === "awaiting-approval"
      ? "Decide findings here or ask me; approve the draft in Redakloop."
      : result.next_step || "");
    schedule(result.state);
  }

  function schedule(state) {
    clearTimeout(timer);
    const working = settings.workingStates.includes(state);
    const withinLimit = Date.now() - startedAt < settings.refreshLimitMs;
    text("live", working && withinLimit ? "Updating while the run works" : "");
    if (!working || !withinLimit || runId === null) return;
    timer = setTimeout(refresh, settings.refreshMs);
  }

  async function refresh() {
    try {
      const answer = await request("tools/call", { name: "get_run_status", arguments: { run_id: runId } });
      const result = answer && answer.structuredContent;
      if (!result) return schedule(null);
      draw(result);
      if (!settings.workingStates.includes(result.state)) {
        // Tell the assistant where the run stands, for the candidate's next message.
        request("ui/update-model-context", {
          content: [{ type: "text", text: "Redakloop run " + result.run_id + " is now " + words(result.state) + ". " + result.next_step }],
        }).catch(() => undefined);
      }
    } catch {
      schedule(null);
    }
  }

  function reportSize() {
    notify("ui/notifications/size-changed", {
      width: Math.ceil(document.body.getBoundingClientRect().width),
      height: Math.ceil(document.body.getBoundingClientRect().height),
    });
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const message = event.data;
    if (!message || message.jsonrpc !== "2.0") return;
    if (message.id !== undefined && pending.has(message.id) && message.method === undefined) {
      const waiting = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) waiting.reject(message.error);
      else waiting.resolve(message.result);
      return;
    }
    if (message.method === "ui/notifications/tool-result") {
      startedAt = Date.now();
      draw(message.params && message.params.structuredContent);
    } else if (message.method === "ui/notifications/host-context-changed") {
      setTheme(message.params && message.params.theme);
    } else if (message.method === "ui/resource-teardown") {
      clearTimeout(timer);
      send({ id: message.id, result: {} });
    }
  });

  byId("more").addEventListener("click", () => {
    shown += 6;
    if (latest) draw(latest);
  });

  byId("open").addEventListener("click", () => {
    request("ui/open-link", { url: settings.appUrl }).catch(() => undefined);
  });

  new ResizeObserver(reportSize).observe(document.body);
  setTheme(undefined);
  request("ui/initialize", {
    protocolVersion: "2026-01-26",
    appInfo: { name: "redakloop-run-card", version: "1.0.0" },
    appCapabilities: {},
  }).then((result) => {
    setTheme(result && result.hostContext && result.hostContext.theme);
    notify("ui/notifications/initialized", {});
  }, () => undefined);
})();
</script>
</body>
</html>`;
}

/** Registers the card resource; `appUrl` is the Redakloop server the tools call. */
export function registerRunCard(server: McpServer, appUrl: string): void {
  const page = runCardHtml(new URL("/", appUrl).toString());
  server.registerResource(
    "run-card",
    runCardUri,
    {
      title: "Redakloop run card",
      description: "Shows a CV run and its review in the chat, refreshing while the run works.",
      mimeType: runCardMimeType,
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: runCardMimeType,
          text: page,
          _meta: { ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [] } } },
        },
      ],
    }),
  );
}
