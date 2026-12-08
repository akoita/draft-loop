import { EventEmitter } from "node:events";

import { describe, expect, it } from "vitest";

import { keepConnectionErrorsFromCrashing } from "./sql-client.js";

describe("a dropped database connection", () => {
  it("does not end the process, idle or checked out", () => {
    const pool = new EventEmitter();
    keepConnectionErrorsFromCrashing(pool);
    const client = new EventEmitter();
    pool.emit("connect", client);

    // An EventEmitter throws on an `error` event nobody listens to; that is the crash.
    expect(() =>
      client.emit("error", new Error("Connection terminated unexpectedly")),
    ).not.toThrow();
    expect(() => pool.emit("error", new Error("idle client lost"))).not.toThrow();
  });

  it("would crash without the listeners", () => {
    const client = new EventEmitter();
    expect(() => client.emit("error", new Error("Connection terminated unexpectedly"))).toThrow();
  });
});
