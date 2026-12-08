/**
 * Versioned, revisioned key-value persistence. The engine never touches this
 * module; replacing localStorage (e.g. with IndexedDB) means providing another
 * KeyValueStore and adapting the repository, not the progression logic.
 */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SCHEMA_VERSION = 1;
export const KEYS = {
  exercises: "loaded.workout.exercises.v1",
  templates: "loaded.workout.templates.v1",
  active: "loaded.workout.activeSession.v1",
  history: "loaded.workout.history.v1",
  /** Flexible-block workouts (weekly plan). Separate from v0.5 templates so
   * an older app version never drops them while rewriting its own list. */
  planned: "loaded.workout.plannedWorkouts.v1",
  schedule: "loaded.workout.schedule.v1",
} as const;
export type StoreKey = keyof typeof KEYS;
/** Library migration marker: { libraryVersion: number }. */
export const META_KEY = "loaded.workout.meta.v1";

type Envelope<T> = {
  schema: number;
  revision: number;
  savedAt: number;
  data: T;
};

export type LoadStatus = "ok" | "missing" | "recovered" | "corrupt";
export type Loaded<T> = {
  data: T;
  revision: number;
  status: LoadStatus;
  backupKey?: string;
};

export type WriteResult =
  | { ok: true; revision: number }
  | { ok: false; reason: "conflict" | "failed"; message: string };

function backup(store: KeyValueStore, key: string, raw: string, now: number) {
  const backupKey = `${key}.corrupt.${now}`;
  try {
    store.setItem(backupKey, raw);
    return backupKey;
  } catch {
    return undefined;
  }
}

function readEnvelope(raw: string): Envelope<unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === "object" &&
      value !== null &&
      "schema" in value &&
      "revision" in value &&
      "data" in value &&
      value.schema === SCHEMA_VERSION &&
      Number.isInteger(value.revision)
    )
      return value as Envelope<unknown>;
  } catch {
    /* fall through */
  }
  return null;
}

/** Stored revision without validating payload; 0 when absent/unreadable. */
export function storedRevision(store: KeyValueStore, key: string): number {
  try {
    const raw = store.getItem(key);
    return raw === null ? 0 : (readEnvelope(raw)?.revision ?? 0);
  } catch {
    return 0;
  }
}

/**
 * Load a list, keeping every valid item. Invalid input is backed up under a
 * separate key before anything is dropped, so nothing valid is erased.
 */
export function loadList<T>(
  store: KeyValueStore,
  key: string,
  isItem: (v: unknown) => v is T,
  now: number,
): Loaded<T[]> {
  let raw: string | null;
  try {
    raw = store.getItem(key);
  } catch {
    return { data: [], revision: 0, status: "corrupt" };
  }
  if (raw === null) return { data: [], revision: 0, status: "missing" };
  const env = readEnvelope(raw);
  if (!env || !Array.isArray(env.data))
    return {
      data: [],
      revision: env?.revision ?? 0,
      status: "corrupt",
      backupKey: backup(store, key, raw, now),
    };
  const data = env.data.filter(isItem);
  if (data.length === env.data.length)
    return { data, revision: env.revision, status: "ok" };
  return {
    data,
    revision: env.revision,
    status: "recovered",
    backupKey: backup(store, key, raw, now),
  };
}

export function loadValue<T>(
  store: KeyValueStore,
  key: string,
  isValue: (v: unknown) => v is T,
  now: number,
): Loaded<T | null> {
  let raw: string | null;
  try {
    raw = store.getItem(key);
  } catch {
    return { data: null, revision: 0, status: "corrupt" };
  }
  if (raw === null) return { data: null, revision: 0, status: "missing" };
  const env = readEnvelope(raw);
  if (env && (env.data === null || isValue(env.data)))
    return { data: env.data as T | null, revision: env.revision, status: "ok" };
  return {
    data: null,
    revision: env?.revision ?? 0,
    status: "corrupt",
    backupKey: backup(store, key, raw, now),
  };
}

/**
 * Write only if nobody (e.g. another tab) stored a newer revision since we
 * loaded `baseRevision`; stale state never overwrites newer state.
 */
export function write<T>(
  store: KeyValueStore,
  key: string,
  data: T,
  baseRevision: number,
  now: number,
): WriteResult {
  const current = storedRevision(store, key);
  if (current > baseRevision)
    return {
      ok: false,
      reason: "conflict",
      message: "Newer data was saved in another window. Reloaded it.",
    };
  const revision = Math.max(current, baseRevision) + 1;
  const env: Envelope<T> = {
    schema: SCHEMA_VERSION,
    revision,
    savedAt: now,
    data,
  };
  try {
    store.setItem(key, JSON.stringify(env));
    return { ok: true, revision };
  } catch (error) {
    const quota =
      error instanceof Error &&
      (error.name === "QuotaExceededError" || /quota/i.test(error.message));
    return {
      ok: false,
      reason: "failed",
      message: quota
        ? "Device storage is full. Changes are kept on screen but not saved."
        : "Could not save to device storage. Changes are kept on screen but not saved.",
    };
  }
}

export function memoryStore(
  initial: Record<string, string> = {},
): KeyValueStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v);
    },
    removeItem: (k) => {
      delete data[k];
    },
  };
}
