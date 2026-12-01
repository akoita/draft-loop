/**
 * Redakloop's colour tokens for the phone app, the same values as the web theme's custom
 * properties in `packages/ui/src/styles.css`, so both clients look alike in light and dark.
 */
export interface Palette {
  readonly background: string;
  readonly surface: string;
  readonly border: string;
  readonly text: string;
  readonly textMuted: string;
  readonly accent: string;
  readonly accentInk: string;
  /** A status that waits on the person, such as a review. */
  readonly attention: string;
  readonly danger: string;
}

export const palettes: Readonly<Record<"light" | "dark", Palette>> = {
  dark: {
    background: "#0f1319",
    surface: "#161a21",
    border: "#232a33",
    text: "#f5f7fa",
    textMuted: "#b8c2cc",
    accent: "#2fd0b8",
    accentInk: "#05231e",
    attention: "#f2b54a",
    danger: "#ff7a7a",
  },
  light: {
    background: "#dfe4ea",
    surface: "#f4f6f9",
    border: "#ccd4dd",
    text: "#0f141a",
    textMuted: "#323b46",
    accent: "#0c7261",
    accentInk: "#f2fbf8",
    attention: "#8a5300",
    danger: "#b42318",
  },
};

/** The palette for the phone's colour scheme; dark when the phone does not say. */
export function paletteFor(scheme: "light" | "dark" | null | undefined): Palette {
  return scheme === "light" ? palettes.light : palettes.dark;
}
