/**
 * Rebuilding the Career profile on the simple path (#3599). Once the person has agreed to send
 * their documents to the company that builds the profile, Redakloop rebuilds it on its own when
 * there is none yet or their documents changed since the reviewed version. Without that
 * agreement the screen asks as it does today; confirming the facts stays with the person.
 *
 * Its own spend cap (#3632): Redakloop rebuilds on its own only from changed files and only when
 * the price shown before a build is known and at most `autoRebuildCapUsd`. A dearer or unpriced
 * rebuild waits for the person's tap on the Rebuild card, which shows that price.
 */
import { useEffect, useRef } from "react";
import type { TransmissionGrantResult } from "./transmission-grant-contract.js";

/** The most an automatic rebuild may cost, in US dollars, by the high end of its estimate. */
export const autoRebuildCapUsd = 0.5;

export interface AutoRebuildInput {
  /** Simple path, a host that reads the grant, nothing running, a valid profile name. */
  readonly enabled: boolean;
  /** The page's main action: build a first profile, or update one out of date. */
  readonly primaryAction: string | null;
  /** What the page loaded: a first build only once it found no version, never while loading. */
  readonly outcomeKind: string;
  /** How many documents the build would read; nothing to build from without one. */
  readonly sourceCount: number | undefined;
  /** The company whose model builds the profile, as the grant names companies. */
  readonly provider: string | undefined;
  /** True when the next build would read every file again rather than only the changed ones. */
  readonly fullExtraction: boolean;
  /** The high end of the build's estimate in US dollars; null unpriced, undefined not read yet. */
  readonly estimatedHighUsd: number | null | undefined;
  /** The version the page shows, so each version is rebuilt from at most once. */
  readonly versionKey: string;
}

/** The moment to rebuild for, or null when Redakloop would not rebuild now. */
export function autoRebuildKey(input: AutoRebuildInput): string | null {
  if (!input.enabled || input.provider === undefined) return null;
  const first = input.primaryAction === "generate" && input.outcomeKind === "no-version";
  const update = input.primaryAction === "update" && input.outcomeKind === "reviewed";
  if (!first && !update) return null;
  if (input.sourceCount === undefined || input.sourceCount === 0) return null;
  if (input.fullExtraction) return null;
  if (
    input.estimatedHighUsd === undefined ||
    input.estimatedHighUsd === null ||
    input.estimatedHighUsd > autoRebuildCapUsd
  )
    return null;
  return `${input.primaryAction}:${input.versionKey}`;
}

/** Reads the grant once per moment and rebuilds when it names the provider. */
export function useAutoRebuild(
  input: AutoRebuildInput,
  getGrant: (() => Promise<TransmissionGrantResult>) | undefined,
  rebuild: () => void,
): void {
  const tried = useRef(new Set<string>());
  const key = getGrant === undefined ? null : autoRebuildKey(input);
  const rebuildRef = useRef(rebuild);
  rebuildRef.current = rebuild;
  const { provider } = input;
  useEffect(() => {
    if (key === null || getGrant === undefined || tried.current.has(key)) return;
    tried.current.add(key);
    let current = true;
    getGrant()
      .then(({ providers }) => {
        if (current && provider !== undefined && providers.includes(provider)) rebuildRef.current();
      })
      .catch(() => {
        // Without a reading the page asks, as it does for everyone.
      });
    return () => {
      current = false;
    };
  }, [key, getGrant, provider]);
}
