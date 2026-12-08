import { describe, it, expect } from "vitest";
import {
  browserStorage,
  canRemove,
  changePlate,
  emptyCounts,
  readPreferences,
  savePreferences,
  STORAGE_KEY,
  totalWeight,
} from "./calculator";
describe("calculator", () => {
  it("calculates bar and plate weight independently", () => {
    const c = { 5: 1, 10: 2, 25: 2, 45: 4 };
    expect(totalWeight(c, true)).toBe(300);
    expect(totalWeight(c, false)).toBe(255);
    expect(totalWeight(emptyCounts(), true)).toBe(45);
  });
  it("adds physical pairs and singles without changing previous counts", () => {
    let c = changePlate(emptyCounts(), 45, "pairs", false);
    expect(c[45]).toBe(2);
    c = changePlate(c, 45, "singles", false);
    expect(c[45]).toBe(3);
    c = changePlate(c, 10, "pairs", false);
    expect(c).toEqual({ 5: 0, 10: 2, 25: 0, 45: 3 });
  });
  it("removes exact quantities and prevents negative counts", () => {
    let c = changePlate(emptyCounts(), 25, "pairs", false);
    c = changePlate(c, 25, "singles", true);
    expect(c[25]).toBe(1);
    expect(canRemove(1, "pairs")).toBe(false);
    expect(changePlate(c, 25, "pairs", true)).toBe(c);
    expect(canRemove(1, "singles")).toBe(true);
    c = changePlate(c, 25, "singles", true);
    expect(c[25]).toBe(0);
    expect(changePlate(c, 25, "singles", true)).toBe(c);
  });
  it("removes a pair and clears all plates preserving independent bar setting", () => {
    const c = changePlate(emptyCounts(), 5, "pairs", false);
    expect(changePlate(c, 5, "pairs", true)[5]).toBe(0);
    const barEnabled = false;
    const cleared = emptyCounts();
    expect(totalWeight(cleared, barEnabled)).toBe(0);
    expect(totalWeight(cleared, true)).toBe(45);
  });
});
describe("preferences", () => {
  const defaults = { barEnabled: true, plateMode: "pairs" };
  it("defaults on first launch or unavailable storage", () => {
    expect(readPreferences(undefined)).toEqual(defaults);
    expect(readPreferences({ getItem: () => null })).toEqual(defaults);
    expect(browserStorage()).toBeUndefined();
  });
  it("handles malformed and invalid saved values", () => {
    for (const value of [
      "{",
      "null",
      "42",
      "[]",
      '{"barEnabled":"false","plateMode":"bad"}',
    ])
      expect(readPreferences({ getItem: () => value })).toEqual(defaults);
  });
  it("reads valid preferences and ignores plate counts", () => {
    expect(
      readPreferences({
        getItem: () =>
          '{"barEnabled":false,"plateMode":"singles","counts":{"45":8}}',
      }),
    ).toEqual({ barEnabled: false, plateMode: "singles" });
    expect(emptyCounts()[45]).toBe(0);
  });
  it("persists only preferences", () => {
    const writes: string[] = [];
    savePreferences(
      {
        setItem: (key, value) => {
          expect(key).toBe(STORAGE_KEY);
          writes.push(value);
        },
      },
      { barEnabled: false, plateMode: "singles" },
    );
    expect(JSON.parse(writes[0])).toEqual({
      barEnabled: false,
      plateMode: "singles",
    });
  });
  it("tolerates denied reads and writes", () => {
    expect(
      readPreferences({
        getItem: () => {
          throw new Error("denied");
        },
      }),
    ).toEqual(defaults);
    expect(() =>
      savePreferences(
        {
          setItem: () => {
            throw new Error("quota");
          },
        },
        defaults as Parameters<typeof savePreferences>[1],
      ),
    ).not.toThrow();
    expect(() =>
      savePreferences(undefined, { barEnabled: true, plateMode: "pairs" }),
    ).not.toThrow();
  });
});
