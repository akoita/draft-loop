import { contextBridge, ipcRenderer } from "electron";

import { screenLanguageChannels } from "./shell-language-contract.js";
import {
  type BrowserSignInView,
  browserSignInChannels,
  signInChannels,
} from "./sign-in-contract.js";

/**
 * What a server page learns from the client: that it runs in the desktop app, and a sign-in it
 * may remember on this computer. The preload is sandboxed and exposes no Node or Electron API;
 * the main process answers only the window's own server (ADR 0011, D9).
 */
const rememberedToken: unknown = ipcRenderer.sendSync(signInChannels.read);
const browserSignIn = ipcRenderer.sendSync(browserSignInChannels.read) as BrowserSignInView | null;
const screenLanguage: unknown = ipcRenderer.sendSync(screenLanguageChannels.read);

contextBridge.exposeInMainWorld(
  "draftLoopDesktop",
  Object.freeze({
    host: "desktop",
    signIn: Object.freeze({
      rememberedToken: typeof rememberedToken === "string" ? rememberedToken : null,
      remember: (token: unknown) => {
        if (typeof token === "string") ipcRenderer.send(signInChannels.remember, token);
      },
      forget: () => ipcRenderer.send(signInChannels.forget),
    }),
    // Sign-in mode only: the identity provider's page opens in the system browser.
    ...(browserSignIn === null
      ? {}
      : {
          browserSignIn: Object.freeze({
            redirectUri: browserSignIn.redirectUri,
            savedSession: browserSignIn.savedSession,
            signIn: (url: unknown) => ipcRenderer.invoke(browserSignInChannels.signIn, url),
            save: (session: unknown) => ipcRenderer.send(browserSignInChannels.save, session),
            clear: () => ipcRenderer.send(browserSignInChannels.clear),
          }),
        }),
    // The screen language chosen on any server, so every server's screens and the shell agree.
    screenLanguage: Object.freeze({
      current: typeof screenLanguage === "string" ? screenLanguage : null,
      choose: (language: unknown) => {
        if (typeof language === "string") ipcRenderer.send(screenLanguageChannels.choose, language);
      },
    }),
  }),
);
