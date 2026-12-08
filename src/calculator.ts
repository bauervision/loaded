export const PLATES = [5, 10, 25, 45] as const;
export type Plate = (typeof PLATES)[number];
export type PlateMode = "pairs" | "singles";
export type Counts = Record<Plate, number>;
export const emptyCounts = (): Counts => ({ 5: 0, 10: 0, 25: 0, 45: 0 });
export const quantity = (mode: PlateMode) => (mode === "pairs" ? 2 : 1);
export function totalWeight(counts: Counts, barEnabled: boolean): number {
  return (
    (barEnabled ? 45 : 0) +
    PLATES.reduce((sum, plate) => sum + plate * counts[plate], 0)
  );
}
export function canRemove(count: number, mode: PlateMode): boolean {
  return count >= quantity(mode);
}
export function changePlate(
  counts: Counts,
  plate: Plate,
  mode: PlateMode,
  removing: boolean,
): Counts {
  if (removing && !canRemove(counts[plate], mode)) return counts;
  return {
    ...counts,
    [plate]: counts[plate] + quantity(mode) * (removing ? -1 : 1),
  };
}
export type Preferences = { barEnabled: boolean; plateMode: PlateMode };
export const STORAGE_KEY = "loaded.preferences.v1";
export function readPreferences(
  storage: Pick<Storage, "getItem"> | undefined,
): Preferences {
  const defaults: Preferences = { barEnabled: true, plateMode: "pairs" };
  try {
    const value: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null");
    if (!value || typeof value !== "object") return defaults;
    const data = value as Partial<Preferences>;
    return {
      barEnabled: typeof data.barEnabled === "boolean" ? data.barEnabled : true,
      plateMode: data.plateMode === "singles" ? "singles" : "pairs",
    };
  } catch {
    return defaults;
  }
}
export function savePreferences(
  storage: Pick<Storage, "setItem"> | undefined,
  preferences: Preferences,
): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    /* Storage is optional. */
  }
}
export function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
