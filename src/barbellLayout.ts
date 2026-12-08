import { type Counts, type Plate, type PlateMode } from "./calculator";

export const STACK_ORDER: readonly Plate[] = [45, 25, 10, 5];
export type StackGroup = { plate: Plate; count: number };
// Counts remain authoritative. Mode changes only the illustrative allocation.
export function allocatePlates(counts: Counts, mode: PlateMode) {
  const left: StackGroup[] = [];
  const right: StackGroup[] = [];
  for (const plate of STACK_ORDER) {
    const leftCount = mode === "pairs" ? Math.floor(counts[plate] / 2) : 0;
    if (leftCount) left.push({ plate, count: leftCount });
    if (counts[plate] - leftCount)
      right.push({ plate, count: counts[plate] - leftCount });
  }
  return { left, right };
}

// At most three plate silhouettes per denomination; labels retain exact quantities.
export function stackGeometry(groups: StackGroup[]) {
  const slots = groups.reduce(
    (sum, group) => sum + Math.min(group.count, 3),
    0,
  );
  const pitch = Math.min(11, 112 / Math.max(1, slots));
  let offset = 0;
  return groups.map((group) => {
    const shown = Math.min(group.count, 3);
    const result = { ...group, shown, offset, pitch, width: shown * pitch };
    offset += result.width;
    return result;
  });
}
