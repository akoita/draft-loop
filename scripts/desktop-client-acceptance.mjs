// Packaged acceptance for the desktop client (ADR 0011, D9; issue #2093). It launches the
// packaged client with a fresh profile against a scripted fake Redakloop API on this computer
// and checks the picker, the server window's isolation and navigation rules, copying from a page,
// opening a copied shared link, that a remembered
// sign-in goes only to the server that proves it holds it (#2148), sign-in through the system
// browser, and a relaunch.
// No provider, no real server and no candidate material are involved.
//
// Usage: node scripts/desktop-client-acceptance.mjs [packaged executable] [evidence.json]
// Without an executable it uses the one `pnpm --filter @draft-loop/desktop-client package` wrote.
/* global console, document, fetch, location, navigator, setTimeout, URL -- Node and the pages under test. */
import { createHmac } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

import { _electron as electron } from "playwright-core";

const fakePage = `<!doctype html><title>Redakloop acceptance server</title>
<h1 id="ready">Acceptance server</h1>
<a id="outside" href="https://docs.example.test/help">Help</a>
<script>
  const desktop = window.draftLoopDesktop;
  document.body.dataset.host = desktop && desktop.host;
  document.body.dataset.node = typeof require + "," + typeof process;
  document.body.dataset.signin = desktop && desktop.signIn ? typeof desktop.signIn.remember : "none";
  document.body.dataset.token = (desktop && desktop.signIn && desktop.signIn.rememberedToken) || "none";
</script>`;

/** The invented owner token the real fake server holds; no real server ever sees it. */
export const acceptanceToken = "acceptance-owner-token-0123456789abcdef";

/** The proof the API answers (`apps/api/src/owner-token-proof-routes.ts`). */
export function acceptanceProof(token, challenge) {
  return createHmac("sha256", token)
    .update(`draft-loop owner token proof v1\n${challenge}`)
    .digest("hex");
}

/**
 * A scripted Redakloop API on this computer. With `holdsToken` it answers the owner token proof;
 * without it, it is the impostor of #2148: another process on the same address that does not
 * hold the token. `seen` collects every request line, header and body, to show the token never
 * reached it.
 */
export function startFakeServer({
  holdsToken = true,
  port = 0,
  seen = [],
  authConfig = { mode: "owner" },
} = {}) {
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    seen.push(`${request.method} ${request.url} ${JSON.stringify(request.headers)} ${body}`);
    if (request.url === "/v1/auth/proof" && request.method === "POST" && holdsToken) {
      const { challenge } = JSON.parse(body);
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ proof: acceptanceProof(acceptanceToken, challenge) }));
    } else if (request.url === "/v1/auth/proof") {
      response.statusCode = 404;
      response.end();
    } else if (request.url === "/v1/health") {
      response.setHeader("content-type", "application/json");
      response.end('{"status":"ok"}');
    } else if (request.url === "/v1/auth/config") {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(authConfig));
    } else {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(fakePage);
    }
  });
  return new Promise((resolvePromise) => {
    server.listen(port, "127.0.0.1", () => resolvePromise(server));
  });
}

/** Stops a fake server and frees its port at once, so another can listen on the same address. */
export function stopFakeServer(server) {
  return new Promise((resolvePromise) => {
    server.close(() => resolvePromise());
    server.closeAllConnections();
  });
}

/** Reloads the server window and reads the token its page was offered. */
async function offeredAfterReload(window) {
  await window.reload();
  await window.waitForSelector("#ready");
  return window.evaluate(() => document.body.dataset.token);
}

/**
 * Signs in the way a server page does: opens a provider address through the client, then answers
 * on the loopback address as the system browser would. Returns what the page received.
 */
export async function signInThroughBrowser(app, window, issuer) {
  const state = "acceptance-state-0123456789";
  const redirectUri = await window.evaluate(
    () => window.draftLoopDesktop.browserSignIn?.redirectUri,
  );
  if (redirectUri === undefined) return undefined;
  const url = new URL("/auth", issuer);
  for (const [name, value] of Object.entries({
    response_type: "code",
    code_challenge_method: "S256",
    redirect_uri: redirectUri,
    state,
  }))
    url.searchParams.set(name, value);
  await window.evaluate((target) => {
    globalThis.answer = window.draftLoopDesktop.browserSignIn.signIn(target);
  }, url.href);
  const opened = await app.evaluate(() => globalThis.acceptanceOpened);
  if (!opened.includes(url.href)) return undefined;
  const forged = await fetch(`${redirectUri}?state=forged&code=forged`);
  const page = await fetch(`${redirectUri}?state=${state}&code=acceptance-code`);
  if (forged.status !== 404 || !page.ok) return undefined;
  return window.evaluate(() => globalThis.answer);
}

/** What a Copy button does in a server page: whether the text reached the clipboard. */
async function copiesFromPage(app, window) {
  const text = "https://acceptance.example/copied";
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus());
  await window.evaluate((value) => {
    document.getElementById("ready").onclick = () => {
      globalThis.copied = navigator.clipboard.writeText(value).then(
        () => "copied",
        (error) => String(error),
      );
    };
  }, text);
  await window.click("#ready");
  const answer = await window.evaluate(() => globalThis.copied);
  const onClipboard = await app.evaluate(({ clipboard }) => clipboard.readText());
  const refusedRead = await window.evaluate(() =>
    navigator.clipboard.readText().then(
      () => false,
      () => true,
    ),
  );
  return answer === "copied" && onClipboard === text && refusedRead;
}

/** Copies a shared review's link, chooses its menu item and waits for the page to be on it. */
async function opensCopiedSharedLink(app, window, origin) {
  const fragment = `#shared=${"A".repeat(43)}`;
  await app.evaluate(({ clipboard }, link) => clipboard.writeText(link), `${origin}/${fragment}`);
  await app.evaluate(({ Menu }) => {
    const items = Menu.getApplicationMenu().items.flatMap((item) => item.submenu?.items ?? []);
    items.find((item) => item.accelerator === "CmdOrCtrl+Shift+O").click();
  });
  return window
    .waitForFunction((expected) => location.hash === expected, fragment, { timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
}

/** Keeps the client off the release check, so no dialog opens during the run. */
function clientEnvironment() {
  return { ...process.env, DRAFT_LOOP_DESKTOP_RELEASE_CHECK: "off" };
}

async function launch(executablePath, userData) {
  // A fresh profile through Chromium's own switch, which Electron honours on every platform.
  const args = [
    `--user-data-dir=${userData}`,
    ...(process.platform === "linux" ? ["--no-sandbox"] : []),
  ];
  const env = clientEnvironment();
  const app = await electron.launch({ executablePath, args, env, timeout: 60_000 });
  // Links the client sends outside are recorded instead of opening a browser.
  await app.evaluate(({ shell }) => {
    globalThis.acceptanceOpened = [];
    shell.openExternal = async (url) => {
      globalThis.acceptanceOpened.push(url);
    };
  });
  return app;
}

async function lastWindowWith(app, selector) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    for (const window of app.windows().toReversed()) {
      if (!window.isClosed() && (await window.$(selector).catch(() => null)) !== null)
        return window;
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 200));
  }
  throw new Error(`No window showed ${selector}.`);
}

/** The executable the client's `package` script wrote for this platform. */
export async function findPackagedClient(outDirectory = resolve("apps/desktop-client/out")) {
  const entries = await readdir(outDirectory, { recursive: true, withFileTypes: true });
  const executable = entries.find((entry) => {
    if (!entry.isFile()) return false;
    const path = join(entry.parentPath, entry.name);
    if (process.platform === "darwin") return /\.app\/Contents\/MacOS\/[^/]+$/u.test(path);
    return entry.name === (process.platform === "win32" ? "draftloop.exe" : "draftloop");
  });
  if (executable === undefined)
    throw new Error(`No packaged client in ${outDirectory}; run the package script first.`);
  return join(executable.parentPath, executable.name);
}

async function main() {
  const [executableArgument, evidenceArgument] = process.argv
    .slice(2)
    .filter((argument) => argument !== "--");
  const executablePath =
    executableArgument === undefined ? await findPackagedClient() : resolve(executableArgument);
  const checks = {};
  let server = await startFakeServer();
  const port = server.address().port;
  const origin = `http://127.0.0.1:${server.address().port}`;
  const profile = await mkdtemp(join(tmpdir(), "draftloop-client-acceptance-"));
  const userData = join(profile, "user-data");
  try {
    let app = await launch(executablePath, userData);
    const picker = await lastWindowWith(app, "#add");
    await picker.waitForSelector("#servers li");
    const offered = await picker.locator("#servers .server > span").allTextContents();
    checks.pickerAtFirstLaunch =
      picker.url().startsWith("file:") &&
      offered.join(" ") === "https://redakloop.com http://127.0.0.1:8080";

    await picker.fill("#address", "http://192.0.2.10:8080");
    await picker.click("#add button[type=submit]");
    await picker.waitForFunction(() => document.getElementById("add-error")?.textContent !== "");
    checks.refusesPlainHttpElsewhere = (await picker.textContent("#add-error")).includes(
      "https://",
    );

    await picker.fill("#address", origin);
    await picker.fill("#name", "Acceptance");
    await picker.click("#add button[type=submit]");
    let window = await lastWindowWith(app, "#ready");
    checks.opensServer = new URL(window.url()).origin === origin;
    const body = await window.evaluate(() => ({ ...document.body.dataset }));
    checks.desktopHost = body.host === "desktop";
    checks.noNodeInPage = body.node === "undefined,undefined";
    checks.signInHook = body.signin === "function";

    checks.copiesFromPage = await copiesFromPage(app, window);
    checks.opensCopiedSharedLink = await opensCopiedSharedLink(app, window, origin);

    await window.click("#outside", { noWaitAfter: true });
    await window.waitForTimeout(500);
    const opened = await app.evaluate(() => globalThis.acceptanceOpened);
    checks.outsideLinksLeave =
      new URL(window.url()).origin === origin &&
      opened.some((url) => url === "https://docs.example.test/help");
    checks.otherSchemesBlocked = await window.evaluate(async () => {
      location.href = "file:///";
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 300));
      return location.protocol === "http:";
    });

    // The person signs in on the real server; a reload proves it again and offers the token.
    checks.noTokenBeforeSignIn = body.token === "none";
    await window.evaluate(
      (token) => window.draftLoopDesktop.signIn.remember(token),
      acceptanceToken,
    );
    checks.realServerGetsToken = (await offeredAfterReload(window)) === acceptanceToken;

    // The real stack stops and another process answers on the same address (#2148).
    await stopFakeServer(server);
    const impostorSeen = [];
    server = await startFakeServer({ holdsToken: false, port, seen: impostorSeen });
    checks.impostorGetsNoToken =
      (await offeredAfterReload(window)) === "none" &&
      impostorSeen.length > 0 &&
      impostorSeen.every((line) => !line.includes(acceptanceToken));

    // The real stack returns: the next page load proves it and offers the token again.
    await stopFakeServer(server);
    server = await startFakeServer({ port });
    checks.realServerGetsTokenBack = (await offeredAfterReload(window)) === acceptanceToken;
    await app.close();

    app = await launch(executablePath, userData);
    window = await lastWindowWith(app, "#ready");
    checks.relaunchOpensLastServer = new URL(window.url()).origin === origin;
    checks.noBrowserSignInWithOwnerToken = await window.evaluate(
      () => window.draftLoopDesktop.browserSignIn === undefined,
    );
    await app.close();

    // The same address in sign-in mode: the provider's page opens in the system browser.
    await stopFakeServer(server);
    server = await startFakeServer({ port, authConfig: { mode: "oidc", issuer: origin } });
    app = await launch(executablePath, userData);
    window = await lastWindowWith(app, "#ready");
    checks.signsInThroughBrowser =
      (await signInThroughBrowser(app, window, origin)) ===
      "?state=acceptance-state-0123456789&code=acceptance-code";
    await app.close();
  } finally {
    await stopFakeServer(server);
    await rm(profile, { recursive: true, force: true });
  }
  const failed = Object.entries(checks).filter(([, passed]) => passed !== true);
  const evidence = {
    platform: process.platform,
    arch: process.arch,
    checks,
    passed: failed.length === 0,
  };
  if (evidenceArgument !== undefined) {
    await mkdir(dirname(resolve(evidenceArgument)), { recursive: true });
    await writeFile(resolve(evidenceArgument), `${JSON.stringify(evidence, null, 2)}\n`);
  }
  console.log(JSON.stringify(evidence, null, 2));
  if (failed.length > 0)
    throw new Error(`Failed checks: ${failed.map(([name]) => name).join(", ")}`);
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
