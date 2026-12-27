import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatLocale } from "./locale-format.js";

const moment = "2026-11-24T14:05:09Z";
const utc = { timeZone: "UTC" };

describe("formatting for the screen locale", () => {
  it("keeps an explicit Intl locale and refuses an invalid date", () => {
    expect(formatLocale("en-US")).toBe("en-US");
    expect(formatDate(moment, { locale: "en-US", ...utc })).toBe("Nov 24, 2026");
    expect(formatDateTime("not a date")).toBeUndefined();
  });
});
