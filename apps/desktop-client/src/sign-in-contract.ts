/** The channels behind `window.draftLoopDesktop.signIn`, answered only for the window's own server. */
export const signInChannels = {
  read: "draft-loop:sign-in:read",
  remember: "draft-loop:sign-in:remember",
  forget: "draft-loop:sign-in:forget",
} as const;

/**
 * The channels behind `window.draftLoopDesktop.browserSignIn`: sign-in through the system browser
 * and the session it opened, answered only for the window's own server in sign-in mode.
 */
export const browserSignInChannels = {
  read: "draft-loop:browser-sign-in:read",
  signIn: "draft-loop:browser-sign-in:sign-in",
  save: "draft-loop:browser-sign-in:save",
  clear: "draft-loop:browser-sign-in:clear",
} as const;

/** What the page reads as it loads: where the provider returns, and the session kept, if any. */
export interface BrowserSignInView {
  readonly redirectUri: string;
  readonly savedSession: string | null;
}
