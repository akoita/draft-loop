import { useCallback, useState } from "react";

import { browserPreferenceStorage } from "./home-list-preferences.js";

/**
 * What the person folded, remembered per device in `localStorage`: page sections and the menu's
 * lists. Everything starts open, so only the folded ids are kept.
 */
export const foldedKey = "draft-loop.folded";

/** The folded ids; a missing, blocked or malformed entry reads as nothing folded. */
export function readFolded(storage: Pick<Storage, "getItem"> | undefined): readonly string[] {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(foldedKey) ?? "null");
    return Array.isArray(raw) ? raw.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** Remembers one id as folded or open, leaving the others; ignores quota and security failures. */
export function writeFolded(
  storage: Pick<Storage, "getItem" | "setItem"> | undefined,
  id: string,
  folded: boolean,
): void {
  const others = readFolded(storage).filter((known) => known !== id);
  try {
    storage?.setItem(foldedKey, JSON.stringify(folded ? [...others, id] : others));
  } catch {
    // A blocked or full store costs the person the remembered choice, not the section.
  }
}

/** Whether the part named `id` is open, and how to change it for this device. */
export function useRememberedFold(id: string): readonly [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => !readFolded(browserPreferenceStorage()).includes(id));
  const change = useCallback(
    (next: boolean) => {
      setOpen(next);
      writeFolded(browserPreferenceStorage(), id, !next);
    },
    [id],
  );
  return [open, change];
}
