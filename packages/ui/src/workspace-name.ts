import { t } from "@lingui/core/macro";
/**
 * Workspace display names, shared by the renderer, the bridge validator and
 * the native host so one rule decides what a person may call a workspace.
 */
export const maximumWorkspaceNameLength = 80;

export const invalidWorkspaceNameMessage = () =>
  t`Enter a name of 1 to 80 characters without slashes or control characters.`;

function hasUnsafeCharacters(value: string): boolean {
  return (
    value.includes("/") ||
    value.includes("\\") ||
    [...value].some((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code < 32 || (code >= 127 && code <= 159);
    })
  );
}

/**
 * Trims a typed name and returns it when it is a valid display name.
 *
 * Spaces, accents, dashes and other punctuation are allowed. Path separators
 * and control characters are not, because the name is also shown in lists that
 * must never be mistaken for a location.
 */
export function normalizeWorkspaceDisplayName(input: unknown): string | undefined {
  if (typeof input !== "string") return undefined;
  const name = input.trim();
  if (name.length === 0 || name.length > maximumWorkspaceNameLength) return undefined;
  if (name === "." || name === "..") return undefined;
  return hasUnsafeCharacters(name) ? undefined : name;
}
