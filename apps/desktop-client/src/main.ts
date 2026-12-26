import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  safeStorage,
  screen,
  session,
  shell,
} from "electron";

import { type BrowserSignIn, startBrowserSignIn } from "./browser-sign-in.js";
import { askWhereToSave } from "./downloads.js";
import type { NavigationScope } from "./navigation.js";
import { partitionFor } from "./partition.js";
import { pickerChannels } from "./picker-contract.js";
import { createPickerService } from "./picker-service.js";
import { desktopTagsApiUrl, newerDesktopRelease, releasesUrl } from "./release-notice.js";
import {
  createRememberedSignIns,
  type RememberedSignIns,
  rememberedSessionFilename,
  type TokenCipher,
} from "./remembered-sign-in.js";
import { type CheckFetch, checkServer, type ServerCheck } from "./server-check.js";
import { createServerListStore } from "./servers.js";
import { readSharedLink } from "./shared-link.js";
import { createScreenLanguageStore, screenLanguageChannels } from "./shell-language.js";
import {
  isShellLanguage,
  negotiateShellLanguage,
  type ShellLanguage,
  shellText,
} from "./shell-text.js";
import {
  type BrowserSignInView,
  browserSignInChannels,
  signInChannels,
} from "./sign-in-contract.js";
import { createTokenOffers, type TokenOffers } from "./token-offer.js";
import { type ProofFetch, serverHoldsToken } from "./token-proof.js";
import { guardContents, limitPermissions } from "./window-security.js";
import {
  createWindowStateStore,
  defaultWindowBounds,
  minimumWindowHeight,
  minimumWindowWidth,
  restoreWindowBounds,
} from "./window-state.js";

declare const PICKER_VITE_DEV_SERVER_URL: string | undefined;
declare const PICKER_VITE_NAME: string;

/** Paint the window in the screens' own ground so launch does not flash. */
const windowGround = "#0f1319";
/** The client has one window at a time: the picker or one server's screen. */
let currentWindow: BrowserWindow | undefined;
const configuredSessions = new Set<string>();
/** Each server window's origin, by its web contents, so sign-in calls answer only that server. */
const serverOrigins = new Map<number, string>();
/** Each sign-in mode window's identity provider, by its web contents. */
const issuerOrigins = new Map<number, string>();
let browserSignIn: BrowserSignIn | undefined;
let signIns: RememberedSignIns | undefined;
let sessions: RememberedSignIns | undefined;
let tokenOffers: TokenOffers | undefined;

/** The token each server window may read: set only after its server's proof, before each page. */
function offers(): TokenOffers {
  tokenOffers ??= createTokenOffers({
    remembered: (origin) => rememberedSignIns().read(origin),
    proves: (origin, token) => serverHoldsToken(origin, token, fetchForProof),
  });
  return tokenOffers;
}

const keychain: TokenCipher = {
  // Linux without a keyring falls back to a fixed key, which protects nothing: remember nothing there.
  isAvailable: () =>
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text"),
  encrypt: (text) => safeStorage.encryptString(text),
  decrypt: (data) => safeStorage.decryptString(data),
};

function rememberedSignIns(): RememberedSignIns {
  signIns ??= createRememberedSignIns(app.getPath("userData"), keychain);
  return signIns;
}

/** Sign-in mode's sessions, kept so the app stays signed in between launches. */
function rememberedSessions(): RememberedSignIns {
  sessions ??= createRememberedSignIns(
    app.getPath("userData"),
    keychain,
    rememberedSessionFilename,
  );
  return sessions;
}

function openExternal(url: string): void {
  void shell.openExternal(url);
}

function configureSession(partition: string, origin: string): Electron.Session {
  const serverSession = session.fromPartition(partition);
  if (configuredSessions.has(partition)) return serverSession;
  configuredSessions.add(partition);
  limitPermissions(serverSession);
  // Every top-level page of the server, a reload included, waits for a fresh proof (#2148): a
  // process that took the address after the window opened reads no remembered token.
  serverSession.webRequest.onBeforeRequest({ urls: [`${origin}/*`] }, (details, callback) => {
    const contentsId = details.webContentsId;
    if (details.resourceType !== "mainFrame" || contentsId === undefined) {
      callback({});
      return;
    }
    void offers()
      .prepare(contentsId, origin)
      .finally(() => callback({}));
  });
  serverSession.on("will-download", (_event, item) =>
    askWhereToSave(item, app.getPath("downloads"), {
      title: text().saveExport,
      buttonLabel: text().save,
    }),
  );
  return serverSession;
}

/** Linux takes the taskbar icon from the window; Windows and macOS take it from the package. */
const linuxIcon = () =>
  app.isPackaged
    ? join(process.resourcesPath, "icon.png")
    : join(app.getAppPath(), "assets/icon.png");

/** A window at the remembered size, replacing the current one. */
function createWindow(webPreferences: Electron.WebPreferences): BrowserWindow {
  const windowState = createWindowStateStore(app.getPath("userData"));
  const restored = restoreWindowBounds(
    windowState.read(),
    screen.getAllDisplays().map((display) => display.workArea),
  );
  const bounds = restored ?? defaultWindowBounds(screen.getPrimaryDisplay().workArea);
  const window = new BrowserWindow({
    ...bounds,
    minWidth: minimumWindowWidth,
    minHeight: minimumWindowHeight,
    backgroundColor: windowGround,
    title: "Redakloop",
    ...(process.platform === "linux" ? { icon: linuxIcon() } : {}),
    webPreferences: {
      ...webPreferences,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  if (restored?.maximized === true) window.maximize();
  const rememberBounds = () => {
    if (window.isDestroyed() || window.isMinimized() || window.isFullScreen()) return;
    windowState.write({ ...window.getNormalBounds(), maximized: window.isMaximized() });
  };
  let rememberTimer: NodeJS.Timeout | undefined;
  const rememberSoon = () => {
    clearTimeout(rememberTimer);
    rememberTimer = setTimeout(rememberBounds, 400);
  };
  window.on("resize", rememberSoon);
  window.on("move", rememberSoon);
  window.on("maximize", rememberSoon);
  window.on("unmaximize", rememberSoon);
  window.on("close", rememberBounds);
  const previous = currentWindow;
  currentWindow = window;
  previous?.destroy();
  return window;
}

function pickerUrl(): string {
  return typeof PICKER_VITE_DEV_SERVER_URL === "string"
    ? PICKER_VITE_DEV_SERVER_URL
    : new URL(`file://${join(__dirname, `../renderer/${PICKER_VITE_NAME}/index.html`)}`).href;
}

function isPickerFrame(frame: Electron.WebFrameMain | null): boolean {
  if (frame === null) return false;
  const page = new URL(pickerUrl());
  const sender = new URL(frame.url);
  return sender.origin === page.origin && sender.pathname === page.pathname;
}

function openPicker(): void {
  const window = createWindow({ preload: join(__dirname, "picker-preload.js") });
  // The picker never navigates: links and redirects go nowhere, new windows never open.
  guardContents(window.webContents, () => ({ serverOrigin: "null" }), openExternal);
  void window.loadURL(pickerUrl());
}

/** Opens one server's own web screen, in its own storage partition. */
function openServer(origin: string, check: ServerCheck & { reachable: true }, fragment = ""): void {
  const partition = partitionFor(origin);
  configureSession(partition, origin);
  const window = createWindow({ partition, preload: join(__dirname, "preload.js") });
  const scope: NavigationScope = {
    serverOrigin: origin,
    issuerOrigin: check.signIn === "oidc" ? check.issuerOrigin : undefined,
  };
  guardContents(window.webContents, () => scope, openExternal);
  const contentsId = window.webContents.id;
  serverOrigins.set(contentsId, origin);
  if (check.signIn === "oidc") issuerOrigins.set(contentsId, check.issuerOrigin);
  window.on("closed", () => {
    serverOrigins.delete(contentsId);
    issuerOrigins.delete(contentsId);
    offers().closed(contentsId);
  });
  window.webContents.on("did-fail-load", (_event, errorCode, description, url, isMainFrame) => {
    // -3 is an aborted load, such as a navigation the guard stopped.
    if (!isMainFrame || errorCode === -3 || new URL(url).origin !== origin) return;
    picker.setUnreachable(origin, shellText.en.pageDidNotLoad(description));
    openPicker();
  });
  // The remembered token goes only to a server that proves it holds it (#2148), checked before
  // each page loads; otherwise the person signs in again, and the token stays remembered.
  void window.loadURL(`${origin}/${fragment}`);
}

const fetchForCheck: CheckFetch = (url, init) => fetch(url, init);
const fetchForProof: ProofFetch = (url, init) => fetch(url, init);
const store = () => createServerListStore(app.getPath("userData"));
const picker = createPickerService({
  get store() {
    return store();
  },
  check: (origin) => checkServer(origin, fetchForCheck),
  openServer,
  language: () => currentLanguage(),
  async clearServerData(origin) {
    const serverSession = session.fromPartition(partitionFor(origin));
    await serverSession.clearStorageData();
    await serverSession.clearCache();
    rememberedSignIns().forget(origin);
    rememberedSessions().forget(origin);
  },
});

/** At launch: the last server when it answers, otherwise the picker saying why. */
async function openAtLaunch(): Promise<void> {
  const selected = store().read().selected;
  if (selected === undefined) {
    openPicker();
    return;
  }
  const result = await picker.open(selected);
  if (!result.ok) openPicker();
}

/** Opens the shared review whose link the person copied, in the window or on its other server. */
async function openCopiedSharedLink(): Promise<void> {
  const known = store()
    .read()
    .servers.map((server) => server.origin);
  const link = readSharedLink(await clipboard.readText(), known);
  if (link.kind !== "open") {
    const elsewhere = link.kind === "unknown-server";
    await dialog.showMessageBox({
      type: "info",
      message: elsewhere ? text().sharedLinkElsewhere(link.origin) : text().noSharedLink,
      detail: elsewhere ? text().sharedLinkElsewhereDetail : text().noSharedLinkDetail,
      buttons: [text().ok],
    });
    return;
  }
  const contents = currentWindow?.isDestroyed() === false ? currentWindow.webContents : undefined;
  // The server's own page follows a new fragment without loading again, so nothing typed is lost.
  if (contents !== undefined && serverOrigins.get(contents.id) === link.origin) {
    void contents.loadURL(`${link.origin}/${link.fragment}`);
    return;
  }
  const result = await picker.open(link.origin, undefined, link.fragment);
  if (!result.ok) openPicker();
}

const releaseNoticeFile = () => join(app.getPath("userData"), "release-notice.json");

function dismissedRelease(): string | undefined {
  try {
    const value: unknown = JSON.parse(readFileSync(releaseNoticeFile(), "utf8"));
    const tag = (value as { dismissed?: unknown } | null)?.dismissed;
    return typeof tag === "string" ? tag : undefined;
  } catch {
    return undefined;
  }
}

/** Offers the releases page when a newer desktop release exists; never downloads anything. */
async function checkForNewVersion(asked: boolean): Promise<void> {
  let tag: string | undefined;
  try {
    const response = await fetch(desktopTagsApiUrl, {
      headers: { accept: "application/vnd.github+json", "user-agent": "Redakloop-desktop" },
      signal: AbortSignal.timeout(10_000),
    });
    tag = response.ok ? newerDesktopRelease(await response.json(), app.getVersion()) : undefined;
  } catch {
    tag = undefined;
  }
  if (tag === undefined || (!asked && tag === dismissedRelease())) {
    if (asked) {
      await dialog.showMessageBox({
        type: "info",
        message: text().noNewerVersion,
        buttons: [text().ok],
      });
    }
    return;
  }
  const choice = await dialog.showMessageBox({
    type: "info",
    message: text().newVersionAvailable,
    detail: text().newVersionDetail(tag),
    buttons: [text().openReleasesPage, text().later],
    defaultId: 0,
    cancelId: 1,
  });
  try {
    writeFileSync(releaseNoticeFile(), `${JSON.stringify({ dismissed: tag })}\n`, "utf8");
  } catch {
    // The notice simply shows again next launch.
  }
  if (choice.response === 0) openExternal(releasesUrl);
}

const screenLanguages = () => createScreenLanguageStore(app.getPath("userData"));
let shellLanguage: ShellLanguage | undefined;

/** The shell's language: the screen language chosen on a server, else the system's. */
function currentLanguage(): ShellLanguage {
  shellLanguage ??= negotiateShellLanguage(
    screenLanguages().read(),
    app.getPreferredSystemLanguages(),
  );
  return shellLanguage;
}

const text = () => shellText[currentLanguage()];

function registerScreenLanguageChannels(): void {
  ipcMain.on(screenLanguageChannels.read, (event) => {
    event.returnValue =
      senderServer(event) === undefined ? null : (screenLanguages().read() ?? null);
  });
  ipcMain.on(screenLanguageChannels.choose, (event, language: unknown) => {
    if (senderServer(event) === undefined || !isShellLanguage(language)) return;
    screenLanguages().save(language);
    shellLanguage = language;
    buildMenu();
  });
}

function buildMenu(): void {
  const serverMenu: MenuItemConstructorOptions = {
    label: text().serverMenu,
    submenu: [
      { label: text().switchServer, accelerator: "CmdOrCtrl+Shift+S", click: () => openPicker() },
      {
        label: text().openSharedLink,
        accelerator: "CmdOrCtrl+Shift+O",
        click: () => void openCopiedSharedLink(),
      },
      { type: "separator" },
      { role: "reload" },
    ],
  };
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin"
      ? [{ role: "appMenu" } as const]
      : [{ role: "fileMenu" } as const]),
    serverMenu,
    { role: "editMenu" },
    {
      label: text().viewMenu,
      submenu: [
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools" } as const]),
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [{ label: text().checkForNewVersion, click: () => void checkForNewVersion(true) }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** The origin of the server whose own top-level page sent a call, or nothing. */
function senderServer(
  event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent,
): string | undefined {
  const origin = serverOrigins.get(event.sender.id);
  const frame = event.senderFrame;
  if (origin === undefined || frame === null || frame.parent !== null) return undefined;
  try {
    return new URL(frame.url).origin === origin ? origin : undefined;
  } catch {
    return undefined;
  }
}

function registerSignInChannels(): void {
  ipcMain.on(signInChannels.read, (event) => {
    const origin = senderServer(event);
    event.returnValue = origin === undefined ? null : offers().offered(event.sender.id);
  });
  ipcMain.on(signInChannels.remember, (event, token: unknown) => {
    const origin = senderServer(event);
    if (origin === undefined || typeof token !== "string") return;
    rememberedSignIns().remember(origin, token);
    // The person signed in on this server themselves; a reload offers it again after a proof.
    offers().signedIn(event.sender.id, token);
  });
  ipcMain.on(signInChannels.forget, (event) => {
    const origin = senderServer(event);
    if (origin === undefined) return;
    rememberedSignIns().forget(origin);
    offers().forgotten(event.sender.id);
  });
}

/**
 * A session is kept only for a server reached over https, whose certificate proves who it is; on
 * this computer another process could take the address.
 */
const keepsSession = (origin: string) => origin.startsWith("https://");

/** The page the system browser shows once sign-in came back to the app. */
function signInReturnPage(): string {
  const { signedInTitle, signedInDetail } = text();
  return `<!doctype html><html lang="${currentLanguage()}"><meta charset="utf-8"><title>${signedInTitle}</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:20vh auto;max-width:28rem;padding:0 1rem;color-scheme:light dark}</style><h1>${signedInTitle}</h1><p>${signedInDetail}</p></html>`;
}

function registerBrowserSignInChannels(): void {
  ipcMain.on(browserSignInChannels.read, (event) => {
    const origin = senderServer(event);
    const view: BrowserSignInView | null =
      origin === undefined || browserSignIn === undefined || !issuerOrigins.has(event.sender.id)
        ? null
        : {
            redirectUri: browserSignIn.redirectUri,
            savedSession: keepsSession(origin) ? rememberedSessions().read(origin) : null,
          };
    event.returnValue = view;
  });
  ipcMain.handle(browserSignInChannels.signIn, async (event, url: unknown) => {
    const issuerOrigin = issuerOrigins.get(event.sender.id);
    if (
      senderServer(event) === undefined ||
      issuerOrigin === undefined ||
      browserSignIn === undefined ||
      typeof url !== "string"
    )
      throw new Error("Refused: not this window's server.");
    const search = await browserSignIn.signIn(url, issuerOrigin);
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window?.isMinimized() === true) window.restore();
    app.focus({ steal: true });
    window?.focus();
    return search;
  });
  ipcMain.on(browserSignInChannels.save, (event, value: unknown) => {
    const origin = senderServer(event);
    if (origin === undefined || typeof value !== "string" || !keepsSession(origin)) return;
    rememberedSessions().remember(origin, value);
  });
  ipcMain.on(browserSignInChannels.clear, (event) => {
    const origin = senderServer(event);
    if (origin !== undefined) rememberedSessions().forget(origin);
  });
}

function registerPickerChannels(): void {
  ipcMain.handle(pickerChannels.view, (event) => {
    if (!isPickerFrame(event.senderFrame)) throw new Error("Refused: not the picker page.");
    return picker.view();
  });
  ipcMain.handle(pickerChannels.open, (event, address: unknown, name: unknown) => {
    if (!isPickerFrame(event.senderFrame)) throw new Error("Refused: not the picker page.");
    if (typeof address !== "string") return { ok: false, reason: "Enter the server's address." };
    return picker.open(address, typeof name === "string" ? name : undefined);
  });
  ipcMain.handle(pickerChannels.remove, (event, origin: unknown) => {
    if (!isPickerFrame(event.senderFrame)) throw new Error("Refused: not the picker page.");
    return typeof origin === "string" ? picker.remove(origin) : picker.view();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (currentWindow === undefined || currentWindow.isDestroyed()) return;
    if (currentWindow.isMinimized()) currentWindow.restore();
    currentWindow.focus();
  });
  app.on("web-contents-created", (_event, contents) => {
    // No webview tags: a server page can never embed another privileged surface.
    contents.on("will-attach-webview", (event) => event.preventDefault());
  });
  app.whenReady().then(async () => {
    // Without a loopback address, sign-in stays inside the window as before.
    browserSignIn = await startBrowserSignIn({ openExternal, returnPage: signInReturnPage }).catch(
      () => undefined,
    );
    buildMenu();
    registerPickerChannels();
    registerSignInChannels();
    registerBrowserSignInChannels();
    registerScreenLanguageChannels();
    void openAtLaunch();
    if (app.isPackaged && process.env.DRAFT_LOOP_DESKTOP_RELEASE_CHECK !== "off")
      void checkForNewVersion(false);
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) void openAtLaunch();
    });
  });
  app.on("will-quit", () => browserSignIn?.close());
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
