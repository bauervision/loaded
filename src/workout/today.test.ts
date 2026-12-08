import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localWeekday } from "./plan";

// A zone whose local date differs from UTC late in the evening.
const original = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "America/Los_Angeles";
});
afterAll(() => {
  process.env.TZ = original;
});

describe("today resolves in the device's local time zone", () => {
  it("uses the local weekday, not the UTC one", () => {
    // Monday 23:30 in Los Angeles is already Tuesday in UTC.
    const lateMonday = new Date("2026-11-17T07:30:00Z");
    expect(lateMonday.getUTCDay()).toBe(2);
    expect(localWeekday(lateMonday)).toBe("mon");
  });

  it("switches exactly at local midnight", () => {
    expect(localWeekday(new Date(2026, 10, 16, 23, 59, 59, 999))).toBe("mon");
    expect(localWeekday(new Date(2026, 10, 17, 0, 0, 0, 0))).toBe("tue");
    expect(localWeekday(new Date(2026, 10, 22, 23, 59))).toBe("sun");
    expect(localWeekday(new Date(2026, 10, 23, 0, 0))).toBe("mon");
  });
});
