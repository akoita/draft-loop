/**
 * Times the steps of one request, so a slow screen read names the step that made it slow. Only
 * step names and milliseconds are kept: never a value the step returned.
 */
export function createStepTimer(now: () => number = () => performance.now()) {
  const started = now();
  const steps: Record<string, number> = {};
  return {
    /** Awaits one step and adds its time under its name. */
    async step<T>(name: string, work: () => Promise<T> | T): Promise<T> {
      const begun = now();
      try {
        return await work();
      } finally {
        steps[name] = Math.round((steps[name] ?? 0) + now() - begun);
      }
    },
    /** The whole request so far and each step, in milliseconds. */
    summary(): { readonly totalMs: number; readonly steps: Readonly<Record<string, number>> } {
      return { totalMs: Math.round(now() - started), steps: { ...steps } };
    },
  };
}

/** A screen read slower than this is logged with its step times. */
export const slowReadLogMs = 1_000;
