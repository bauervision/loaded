import { newId } from "./ids";
import { clampInt } from "./validation";
import type {
  Block,
  BlockExercise,
  Exercise,
  ExerciseSnapshot,
  WorkoutTemplate,
  WorkoutType,
} from "./types";

export const LIMITS = {
  superset: { blocks: [1, 4], exercises: [2, 6], rounds: [1, 10] },
  sets: { blocks: [1, 10], exercises: [1, 1], rounds: [1, 20] },
  reps: [0, 100],
} as const;

export const DEFAULTS = { reps: 10, rounds: 3, supersetExercises: 2 };

export type TemplateDraft = {
  id: string | null;
  /** updatedAt of the stored template when editing began (conflict check). */
  baseUpdatedAt: number | null;
  name: string;
  type: WorkoutType;
  blocks: Block[];
  timerEnabled: boolean;
};

const blockLabel = (type: WorkoutType, index: number) =>
  type === "superset" ? `Superset ${index + 1}` : `Exercise ${index + 1}`;

function pickExercise(library: Exercise[], index: number): ExerciseSnapshot {
  const e = library[index % Math.max(1, library.length)];
  return e
    ? { id: e.id, name: e.name, equipment: e.equipment }
    : { id: "", name: "", equipment: "Other" };
}

const blockExercise = (exercise: ExerciseSnapshot): BlockExercise => ({
  exercise,
  targetReps: DEFAULTS.reps,
  targetWeight: null,
});

export function newBlock(
  type: WorkoutType,
  index: number,
  library: Exercise[],
): Block {
  const count = type === "superset" ? DEFAULTS.supersetExercises : 1;
  return {
    id: newId("blk"),
    name: blockLabel(type, index),
    rounds: DEFAULTS.rounds,
    exercises: Array.from({ length: count }, (_, i) =>
      blockExercise(pickExercise(library, index * count + i)),
    ),
  };
}

export function newDraft(
  type: WorkoutType,
  library: Exercise[],
): TemplateDraft {
  return {
    id: null,
    baseUpdatedAt: null,
    name: "",
    type,
    blocks: [newBlock(type, 0, library)],
    timerEnabled: true,
  };
}

export const draftFromTemplate = (t: WorkoutTemplate): TemplateDraft => ({
  id: t.id,
  baseUpdatedAt: t.updatedAt,
  name: t.name,
  type: t.type,
  blocks: structuredClone(t.blocks),
  timerEnabled: t.timerEnabled,
});

/** Grow or shrink from the end, within the type's limits. */
export function setBlockCount(
  draft: TemplateDraft,
  count: number,
  library: Exercise[],
): TemplateDraft {
  const [min, max] = LIMITS[draft.type].blocks;
  const n = clampInt(count, min, max);
  const blocks = draft.blocks.slice(0, n);
  while (blocks.length < n)
    blocks.push(newBlock(draft.type, blocks.length, library));
  return { ...draft, blocks };
}

export function setExerciseCount(
  block: Block,
  count: number,
  library: Exercise[],
): Block {
  const [min, max] = LIMITS.superset.exercises;
  const n = clampInt(count, min, max);
  const exercises = block.exercises.slice(0, n);
  while (exercises.length < n)
    exercises.push(blockExercise(pickExercise(library, exercises.length)));
  return { ...block, exercises };
}

/** Changing type keeps each block's first exercise(s) and clamps counts. */
export function changeType(
  draft: TemplateDraft,
  type: WorkoutType,
  library: Exercise[],
): TemplateDraft {
  if (draft.type === type) return draft;
  const [, maxBlocks] = LIMITS[type].blocks;
  const blocks = draft.blocks.slice(0, maxBlocks).map((b, i) => {
    const renamed = b.name === blockLabel(draft.type, i);
    const base = { ...b, name: renamed ? blockLabel(type, i) : b.name };
    return type === "sets"
      ? { ...base, exercises: base.exercises.slice(0, 1) }
      : setExerciseCount(base, base.exercises.length, library);
  });
  return { ...draft, type, blocks };
}

export function validateDraft(draft: TemplateDraft): string[] {
  const errors: string[] = [];
  if (!draft.name.trim()) errors.push("Name your workout");
  const limits = LIMITS[draft.type];
  if (
    draft.blocks.length < limits.blocks[0] ||
    draft.blocks.length > limits.blocks[1]
  )
    errors.push(`Use ${limits.blocks[0]}–${limits.blocks[1]} blocks`);
  draft.blocks.forEach((b, i) => {
    const label = b.name.trim() || `Block ${i + 1}`;
    if (b.exercises.some((e) => !e.exercise.id))
      errors.push(`${label}: choose every exercise`);
    if (b.rounds < limits.rounds[0] || b.rounds > limits.rounds[1])
      errors.push(`${label}: invalid round count`);
  });
  return errors;
}

/** Refresh snapshot names from the library when the exercise still exists. */
export function refreshSnapshots(
  blocks: Block[],
  library: Exercise[],
): Block[] {
  const byId = new Map(library.map((e) => [e.id, e]));
  return blocks.map((b) => ({
    ...b,
    exercises: b.exercises.map((x) => {
      const e = byId.get(x.exercise.id);
      return e
        ? { ...x, exercise: { id: e.id, name: e.name, equipment: e.equipment } }
        : x;
    }),
  }));
}

export function saveDraft(
  templates: WorkoutTemplate[],
  draft: TemplateDraft,
  library: Exercise[],
  now: number,
  mode: "update" | "new",
): { templates: WorkoutTemplate[]; template: WorkoutTemplate } {
  const blocks = refreshSnapshots(draft.blocks, library).map((b, i) => ({
    ...b,
    name: b.name.trim() || blockLabel(draft.type, i),
  }));
  const existing =
    mode === "update" ? templates.find((t) => t.id === draft.id) : undefined;
  const template: WorkoutTemplate = {
    id: existing?.id ?? newId("tpl"),
    name: draft.name.trim(),
    type: draft.type,
    blocks,
    timerEnabled: draft.timerEnabled,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  return {
    template,
    templates: existing
      ? templates.map((t) => (t.id === template.id ? template : t))
      : [...templates, template],
  };
}

export function duplicateTemplate(
  templates: WorkoutTemplate[],
  id: string,
  now: number,
): WorkoutTemplate[] {
  const source = templates.find((t) => t.id === id);
  if (!source) return templates;
  const names = new Set(templates.map((t) => t.name));
  let name = `${source.name} (copy)`;
  for (let n = 2; names.has(name); n++) name = `${source.name} (copy ${n})`;
  return [
    ...templates,
    {
      ...structuredClone(source),
      id: newId("tpl"),
      name,
      blocks: source.blocks.map((b) => ({
        ...structuredClone(b),
        id: newId("blk"),
      })),
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export const deleteTemplate = (templates: WorkoutTemplate[], id: string) =>
  templates.filter((t) => t.id !== id);

export const sortTemplates = (templates: WorkoutTemplate[]) =>
  [...templates].sort((a, b) => b.updatedAt - a.updatedAt);

export function describeTemplate(t: WorkoutTemplate): string {
  const n = t.blocks.length;
  return t.type === "superset"
    ? `${n} superset${n === 1 ? "" : "s"}`
    : `${n} exercise${n === 1 ? "" : "s"} · sets`;
}
