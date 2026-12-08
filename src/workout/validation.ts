export const MAX_REPS = 1000;
export const MAX_WEIGHT = 100000;

export type Parsed = { ok: true; value: number } | { ok: false; error: string };

/** Whole, non-negative repetitions. Zero is a valid, intentional entry. */
export function parseReps(input: string): Parsed {
  const text = input.trim();
  if (!/^\d+$/.test(text)) return { ok: false, error: "Enter whole reps" };
  const value = Number(text);
  if (value > MAX_REPS) return { ok: false, error: `Max ${MAX_REPS} reps` };
  return { ok: true, value };
}

/** Non-negative pounds, up to two decimals. Zero suits bodyweight work. */
export function parseWeight(input: string): Parsed {
  const text = input.trim();
  if (!/^\d+(\.\d{1,2})?$|^\.\d{1,2}$/.test(text))
    return { ok: false, error: "Enter a weight of 0 or more" };
  const value = Number(text);
  if (!Number.isFinite(value) || value > MAX_WEIGHT)
    return { ok: false, error: "Weight is too large" };
  return { ok: true, value };
}

export const clampInt = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value)));

export const isNonNegativeNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
