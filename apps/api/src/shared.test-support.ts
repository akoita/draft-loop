import type { ApplicationService } from "@draft-loop/application";

/** Fixtures and helpers the test files of this package share. */

export const runtimeRole = "draft_loop_test_app";

export function runtimeUrl(url: string): string {
  const parsed = new URL(url);
  parsed.username = runtimeRole;
  parsed.password = runtimeRole;
  return parsed.toString();
}

/** Only the methods a test scripts exist; calling any other one fails the test. */
export function scriptedService(methods: Partial<ApplicationService>): ApplicationService {
  return new Proxy(methods, {
    get: (target, name) =>
      (target as Record<string | symbol, unknown>)[name] ??
      (() => {
        throw new Error(`unexpected service call: ${String(name)}`);
      }),
  }) as ApplicationService;
}
