import * as engine from "./engine";
import { newId } from "./ids";
import {
  createExercise,
  deleteExercise,
  missingSeeds,
  seedExercise,
  seedLibrary,
  snapshot,
  updateExercise,
  validateExerciseInput,
  type ExerciseInput,
} from "./library";
import {
  LEGACY_LIBRARY_VERSION,
  LIBRARY_VERSION,
  migrateLibrary,
} from "./migrations";
import { currentPlannedNames, currentTemplateNames, nameIndex } from "./names";
import * as plan from "./plan";
import {
  adjustPlannedBlockRounds,
  endPlannedSession,
  isPlannedSessionRecord,
  resetPlannedItemTimer,
  setPlannedBlockIndex,
  startPlannedItemTimer,
  startPlannedSession,
  stopPlannedItemTimer,
  type AnySession,
  type PlannedSession,
} from "./plannedSession";
import { workoutFromPlannedSession } from "./quickWorkout";
import { isPlannedWorkout, isSchedule } from "./planSchema";
import { isAnySession, isExercise, isMeta, isTemplate } from "./schema";
import {
  KEYS,
  META_KEY,
  loadList,
  loadValue,
  write,
  type KeyValueStore,
  type Loaded,
  type StoreKey,
} from "./storage";
import * as templates from "./templates";
import { pauseTimer, resumeTimer, setTimerVisible } from "./timer";
import type { Exercise, WorkoutSession, WorkoutTemplate } from "./types";

export type Notice = {
  id: number;
  kind: "error" | "info";
  text: string;
  /** Offer a retry for unsaved changes still held in memory. */
  retry?: boolean;
};

export type WorkoutData = {
  exercises: Exercise[];
  templates: WorkoutTemplate[];
  active: AnySession | null;
  history: AnySession[];
  /** Flexible-block workouts for the weekly plan. */
  planned: plan.PlannedWorkout[];
  schedule: plan.WeeklySchedule;
  notices: Notice[];
};

type Options = { now?: () => number; id?: (prefix: string) => string };
export type CommitResult = "ok" | "conflict" | "failed";

export type PlannedSaveResult =
  | { ok: true; workout: plan.PlannedWorkout; saved: CommitResult }
  | { ok: false; errors: string[] };

export type StartPlannedResult =
  | { ok: true; session: PlannedSession }
  | { ok: false; reason: "active"; existing: AnySession }
  | { ok: false; reason: "pending_end"; existing: PlannedSession }
  | {
      ok: false;
      reason: "missing" | "failed" | "conflict";
      message: string;
    };

export type EndPlannedResult =
  | { ok: true; session: PlannedSession; fromOtherTab?: boolean }
  | { ok: false; reason: "failed"; session: PlannedSession; message: string }
  | { ok: false; reason: "conflict" | "none" };

const LABELS: Record<StoreKey, string> = {
  exercises: "exercise library",
  templates: "saved workouts",
  active: "active workout",
  history: "workout history",
  planned: "planned workouts",
  schedule: "weekly plan",
};

export class WorkoutRepository {
  private state: WorkoutData;
  private revisions: Record<StoreKey, number> = {
    exercises: 0,
    templates: 0,
    active: 0,
    history: 0,
    planned: 0,
    schedule: 0,
  };
  /** Sections whose latest in-memory state failed to save. */
  private unsaved = new Set<StoreKey>();
  /** Planned session whose End write failed; keeps original end timestamp. */
  private pendingPlannedEnd: PlannedSession | null = null;
  private listeners = new Set<() => void>();
  private noticeId = 0;
  private readonly now: () => number;
  private readonly id: (prefix: string) => string;

  constructor(
    private readonly store: KeyValueStore,
    options: Options = {},
  ) {
    this.now = options.now ?? Date.now;
    this.id = options.id ?? newId;
    this.state = {
      exercises: [],
      templates: [],
      active: null,
      history: [],
      planned: [],
      schedule: plan.emptySchedule(),
      notices: [],
    };
    this.loadAll();
  }

  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<WorkoutData>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  private notify(kind: Notice["kind"], text: string, retry = false) {
    if (this.state.notices.some((n) => n.text === text)) return;
    this.set({
      notices: [
        ...this.state.notices,
        { id: ++this.noticeId, kind, text, ...(retry ? { retry } : {}) },
      ],
    });
  }

  private clearRetryNoticesIfClean() {
    if (this.unsaved.size === 0 && !this.pendingPlannedEnd)
      this.set({ notices: this.state.notices.filter((n) => !n.retry) });
  }

  /** Re-attempt saving every section whose changes are only in memory. */
  retryUnsaved = (): CommitResult => {
    let result: CommitResult = "ok";
    if (this.pendingPlannedEnd) {
      const endRes = this.endPlannedWorkout();
      if (!endRes.ok)
        result = endRes.reason === "conflict" ? "conflict" : "failed";
    }
    for (const key of [...this.unsaved]) {
      if (this.pendingPlannedEnd && (key === "history" || key === "active"))
        continue;
      const r = this.commit(key, this.state[key]);
      if (r !== "ok") result = r;
    }
    this.clearRetryNoticesIfClean();
    return result;
  };

  warn = (text: string) => this.notify("error", text);
  info = (text: string) => this.notify("info", text);

  dismissNotice = (id: number) =>
    this.set({ notices: this.state.notices.filter((n) => n.id !== id) });

  private report<T>(key: StoreKey, loaded: Loaded<T>) {
    this.revisions[key] = loaded.revision;
    if (loaded.status === "corrupt")
      this.notify(
        "error",
        `Some saved ${LABELS[key]} data was unreadable${loaded.backupKey ? " and was backed up" : ""}. Starting fresh for that section.`,
      );
    if (loaded.status === "recovered")
      this.notify(
        "error",
        `Some damaged ${LABELS[key]} entries were skipped (original backed up).`,
      );
    return loaded.data;
  }

  /** Reload one section from storage (initial load or another tab's write). */
  reload(key: StoreKey) {
    const now = this.now();
    if (key === "exercises") {
      const loaded = loadList(this.store, KEYS.exercises, isExercise, now);
      let exercises = this.report(key, loaded);
      const meta = loadValue(this.store, META_KEY, isMeta, now);
      this.metaRevision = meta.revision;
      const version = meta.data?.libraryVersion ?? LEGACY_LIBRARY_VERSION;
      // Seed only when the library has never been created.
      if (loaded.status === "missing") {
        exercises = seedLibrary(now);
        if (this.commit("exercises", exercises) === "ok")
          this.markLibraryVersion();
      } else if (loaded.status !== "corrupt" && version < LIBRARY_VERSION) {
        // Migrate once; the marker stops deleted defaults from returning.
        const migrated = migrateLibrary(exercises, version, now);
        const saved =
          migrated === exercises ? "ok" : this.commit("exercises", migrated);
        // On conflict the nested reload already published newer data.
        if (saved === "conflict") return;
        exercises = migrated;
        if (saved === "ok") this.markLibraryVersion();
      }
      this.set({ exercises });
    } else if (key === "templates")
      this.set({
        templates: this.report(
          key,
          loadList(this.store, KEYS.templates, isTemplate, now),
        ),
      });
    else if (key === "planned")
      this.set({
        planned: this.report(
          key,
          loadList(this.store, KEYS.planned, isPlannedWorkout, now),
        ),
      });
    else if (key === "schedule")
      // Missing means never planned: nothing is written until the user acts.
      this.set({
        schedule:
          this.report(
            key,
            loadValue(this.store, KEYS.schedule, isSchedule, now),
          ) ?? plan.emptySchedule(),
      });
    else if (key === "history")
      this.set({
        history: this.report(
          key,
          loadList(this.store, KEYS.history, isAnySession, now),
        ),
      });
    else {
      const active = this.report(
        key,
        loadValue(this.store, KEYS.active, isAnySession, now),
      );
      if (
        this.pendingPlannedEnd &&
        (!active || active.id !== this.pendingPlannedEnd.id)
      )
        this.pendingPlannedEnd = null;
      if (active && this.state.history.some((s) => s.id === active.id)) {
        // Already persisted in history; finish clearing the active slot.
        this.set({ active });
        this.persist("active", null);
        return;
      }
      this.set({ active });
      // A finished session left behind (interrupted archive) is archived now.
      if (active && active.status !== "active") this.archive(active);
    }
  }

  private metaRevision = 0;
  /** Written only after the library itself was saved successfully. */
  private markLibraryVersion() {
    const result = write(
      this.store,
      META_KEY,
      { libraryVersion: LIBRARY_VERSION },
      this.metaRevision,
      this.now(),
    );
    if (result.ok) this.metaRevision = result.revision;
  }

  private loadAll() {
    (
      [
        "exercises",
        "templates",
        "history",
        "active",
        "planned",
        "schedule",
      ] as const
    ).forEach((k) => this.reload(k));
  }

  /** Reacts to localStorage events from other tabs. */
  handleExternalChange(storageKey: string | null) {
    (Object.keys(KEYS) as StoreKey[]).forEach((k) => {
      if (storageKey === null || storageKey === KEYS[k]) this.reload(k);
    });
  }

  private commit(key: StoreKey, data: unknown): CommitResult {
    const result = write(
      this.store,
      KEYS[key],
      data,
      this.revisions[key],
      this.now(),
    );
    if (result.ok) {
      this.revisions[key] = result.revision;
      this.unsaved.delete(key);
      return "ok";
    }
    if (result.reason === "conflict") {
      this.unsaved.delete(key);
      this.reload(key);
      this.notify("info", result.message);
    } else {
      this.unsaved.add(key);
      this.notify("error", result.message, true);
    }
    return result.reason;
  }

  /**
   * Persist then publish. On conflict the reloaded newer state wins; on a
   * write failure the change stays in memory and a visible notice is shown.
   */
  private persist<K extends StoreKey>(
    key: K,
    data: WorkoutData[K],
  ): CommitResult {
    const result = this.commit(key, data);
    if (result !== "conflict")
      this.set({ [key]: data } as Partial<WorkoutData>);
    return result;
  }

  // ---- Exercise library ------------------------------------------------

  addExercise = (input: ExerciseInput): string | null => {
    const result = this.createExercise(input);
    return "error" in result ? result.error : null;
  };

  /**
   * Adds an exercise and returns it so a picker can hand it straight back to
   * the block that asked. A failed write keeps it in memory with Retry.
   */
  createExercise = (
    input: ExerciseInput,
  ): { exercise: Exercise } | { error: string } => {
    const error = validateExerciseInput(input, this.state.exercises);
    if (error) return { error };
    const list = createExercise(
      this.state.exercises,
      input,
      this.now(),
      this.id("ex"),
    );
    if (this.persist("exercises", list) === "conflict")
      return { error: "The library changed in another window. Try again." };
    return { exercise: list[list.length - 1] };
  };

  editExercise = (id: string, input: ExerciseInput): string | null => {
    const result = this.updateExercise(id, input);
    return "error" in result ? result.error : null;
  };

  /**
   * Edit (e.g. rename) in place: id, references and history are untouched.
   * "failed" keeps the change in memory with a Retry notice; the caller can
   * keep its form open and call retryUnsaved.
   */
  updateExercise = (
    id: string,
    input: ExerciseInput,
  ): { error: string } | { saved: "ok" | "failed" } => {
    if (!this.state.exercises.some((e) => e.id === id))
      return { error: "This exercise is no longer in the library." };
    const error = validateExerciseInput(input, this.state.exercises, id);
    if (error) return { error };
    const saved = this.persist(
      "exercises",
      updateExercise(this.state.exercises, id, input, this.now()),
    );
    if (saved === "conflict")
      return {
        error:
          "The library changed in another window and was reloaded. Save again.",
      };
    return { saved };
  };

  removeExercise = (id: string) =>
    this.persist("exercises", deleteExercise(this.state.exercises, id));

  /** Explicit user action: re-add starter exercises missing by name. */
  restoreStarterExercises = () => {
    const now = this.now();
    const missing = missingSeeds(this.state.exercises);
    if (missing.length)
      this.persist("exercises", [
        ...this.state.exercises,
        ...missing.map((s) => seedExercise(s, now)),
      ]);
  };

  // ---- Templates ---------------------------------------------------------

  saveTemplate = (
    draft: templates.TemplateDraft,
    mode: "update" | "new",
  ): { template: WorkoutTemplate } | { errors: string[] } => {
    const errors = templates.validateDraft(draft);
    if (errors.length) return { errors };
    const result = templates.saveDraft(
      this.state.templates,
      draft,
      this.state.exercises,
      this.now(),
      mode,
    );
    if (this.persist("templates", result.templates) === "conflict")
      return {
        errors: [
          "Saved workouts changed in another window. Review and save again.",
        ],
      };
    return { template: result.template };
  };

  duplicateTemplate = (id: string) =>
    this.persist(
      "templates",
      templates.duplicateTemplate(this.state.templates, id, this.now()),
    );

  deleteTemplate = (id: string) =>
    this.persist(
      "templates",
      templates.deleteTemplate(this.state.templates, id),
    );

  // ---- Weekly plan and planned workouts ----------------------------------

  /** Days referencing a workout of either format. */
  daysUsing = (workoutId: string) =>
    plan.daysUsing(this.state.schedule, workoutId);

  setDay = (day: plan.Weekday, next: plan.DayPlan): CommitResult =>
    this.persist("schedule", plan.setDayPlan(this.state.schedule, day, next));

  /**
   * Save a planned workout. A new workout (empty id) gets an id; with
   * `assignTo`, the day is assigned after the workout itself is stored.
   * On a write failure the edits stay in memory with a retry notice.
   */
  savePlanned = (
    draft: plan.PlannedWorkout,
    assignTo?: plan.Weekday,
  ): PlannedSaveResult => {
    const errors = plan.validatePlannedWorkout(draft);
    if (errors.length) return { ok: false, errors };
    const now = this.now();
    const byId = new Map(this.state.exercises.map((e) => [e.id, e]));
    const existing = draft.id
      ? this.state.planned.find((w) => w.id === draft.id)
      : undefined;
    const blocks = draft.blocks.map((b, i): plan.PlanBlock => {
      const name = b.name.trim() || `${plan.BLOCK_LABELS[b.kind]} ${i + 1}`;
      if (b.kind === "cardio" || b.kind === "stretch")
        return {
          ...b,
          name,
          items: b.items.map((x) => {
            // Library-backed entries follow the library name; free-text
            // (pre-v0.6) entries keep their text and are never auto-matched.
            const e = x.exercise && byId.get(x.exercise.id);
            return e
              ? { ...x, name: e.name, exercise: snapshot(e) }
              : { ...x, name: x.name.trim() };
          }),
        } as plan.PlanBlock;
      // Refresh exercise names from the library; identities never change.
      return {
        ...b,
        name,
        items: b.items.map((x) => {
          const e = byId.get(x.exercise.id);
          return e
            ? {
                ...x,
                exercise: snapshot(e),
              }
            : x;
        }),
      };
    });
    const workout: plan.PlannedWorkout = {
      ...structuredClone(draft),
      blocks: structuredClone(blocks),
      id: existing?.id ?? this.id("pw"),
      name: draft.name.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const list = existing
      ? this.state.planned.map((w) => (w.id === workout.id ? workout : w))
      : [...this.state.planned, workout];
    const saved = this.persist("planned", list);
    if (saved === "conflict")
      return {
        ok: false,
        errors: [
          "Planned workouts changed in another window. Review and save again.",
        ],
      };
    if (assignTo)
      this.setDay(assignTo, { status: "active", workoutId: workout.id });
    return { ok: true, workout, saved };
  };

  /** Independent copy; optionally replaces one day's assignment with it. */
  duplicatePlanned = (id: string, assignTo?: plan.Weekday): string | null => {
    const source = this.state.planned.find((w) => w.id === id);
    if (!source) return null;
    // A copy for a day is named after that day; the source is unchanged.
    // Duplicate names are fine: identity is the id.
    const copy = plan.clonePlannedWorkout(
      source,
      assignTo
        ? plan.defaultWorkoutName(assignTo)
        : plan.uniqueCopyName(
            source.name,
            [...this.state.planned, ...this.state.templates].map((w) => w.name),
          ),
      this.now(),
      this.id,
    );
    if (this.persist("planned", [...this.state.planned, copy]) === "conflict")
      return null;
    if (assignTo)
      this.setDay(assignTo, { status: "active", workoutId: copy.id });
    return copy.id;
  };

  /** Schedule references are kept and shown as missing until reassigned. */
  deletePlanned = (id: string) =>
    this.persist(
      "planned",
      this.state.planned.filter((w) => w.id !== id),
    );

  // ---- Sessions ------------------------------------------------------------

  startWorkout = (templateId: string): string | null => {
    if (this.pendingPlannedEnd)
      return "Finish saving your ended workout first.";
    if (this.state.active?.status === "active")
      return "Finish or end your active workout first.";
    // A finished session whose archive write failed must not be replaced.
    if (this.state.active) this.archive(this.state.active);
    if (this.state.active)
      return "Your last workout could not be saved to history yet. Free up storage and try again.";
    const template = this.state.templates.find((t) => t.id === templateId);
    if (!template) return "That workout no longer exists.";
    // The session captures the names current at its start; later renames
    // never reach it.
    const session = engine.startSession(
      currentTemplateNames(template, nameIndex(this.state.exercises)),
      this.now(),
      this.id("ses"),
    );
    this.persist("active", session);
    return null;
  };

  private launchPlannedSession(
    workout: plan.PlannedWorkout,
    quick: boolean,
  ): StartPlannedResult {
    // Capture current library names into the session snapshot at start time.
    const fresh = currentPlannedNames(workout, nameIndex(this.state.exercises));
    const session = startPlannedSession(
      fresh,
      this.now(),
      this.id("pses"),
      quick ? { quick: true } : undefined,
    );
    const result = write(
      this.store,
      KEYS.active,
      session,
      this.revisions.active,
      this.now(),
    );
    if (result.ok) {
      this.revisions.active = result.revision;
      this.unsaved.delete("active");
      this.set({ active: session });
      return { ok: true, session };
    }
    if (result.reason === "conflict") {
      this.unsaved.delete("active");
      this.reload("active");
      const reloaded = this.getState().active;
      if (reloaded?.status === "active")
        return { ok: false, reason: "active", existing: reloaded };
      this.notify("info", result.message);
      return { ok: false, reason: "conflict", message: result.message };
    }
    // Start must not appear successful when persistence fails.
    this.notify("error", `Could not start workout. ${result.message}`);
    return { ok: false, reason: "failed", message: result.message };
  }

  private ensureCanStartPlanned(): StartPlannedResult | null {
    if (this.pendingPlannedEnd)
      return {
        ok: false,
        reason: "pending_end",
        existing: this.pendingPlannedEnd,
      };
    if (this.state.active?.status === "active")
      return { ok: false, reason: "active", existing: this.state.active };
    if (this.state.active) this.archive(this.state.active);
    if (this.state.active) {
      const message =
        "Your last workout could not be saved to history yet. Free up storage and try again.";
      this.notify("error", message);
      return { ok: false, reason: "failed", message };
    }
    return null;
  }

  /**
   * Start a saved planned workout. Fails loudly if the active session cannot
   * be persisted, never overwriting an existing active workout (planned or
   * legacy) or creating duplicate sessions on rapid taps.
   */
  startPlannedWorkout = (workoutId: string): StartPlannedResult => {
    const blocked = this.ensureCanStartPlanned();
    if (blocked) return blocked;
    const workout = this.state.planned.find((w) => w.id === workoutId);
    if (!workout) {
      const message = "That workout no longer exists.";
      this.notify("error", message);
      return { ok: false, reason: "missing", message };
    }
    return this.launchPlannedSession(workout, false);
  };

  /**
   * Start a freshly generated Quick workout without adding it to saved
   * planned workouts yet; the user can opt to save it after ending.
   */
  startQuickPlannedWorkout = (
    workout: plan.PlannedWorkout,
  ): StartPlannedResult => {
    const blocked = this.ensureCanStartPlanned();
    if (blocked) return blocked;
    return this.launchPlannedSession(workout, true);
  };

  /**
   * Save a finished Quick workout session into reusable planned workouts.
   * Idempotent by `session.plannedWorkoutId` so repeated taps never duplicate.
   */
  saveSessionAsPlanned = (
    sessionId: string,
    customName?: string,
  ): PlannedSaveResult => {
    const session =
      this.state.history.find((s) => s.id === sessionId) ??
      (this.state.active?.id === sessionId ? this.state.active : undefined);
    if (!session || !isPlannedSessionRecord(session))
      return {
        ok: false,
        errors: ["That workout session is no longer available."],
      };
    const existing = this.state.planned.find(
      (w) => w.id === session.plannedWorkoutId,
    );
    if (existing) return { ok: true, workout: existing, saved: "ok" };

    const draft = workoutFromPlannedSession(session, customName, this.now());
    const errors = plan.validatePlannedWorkout(draft);
    if (errors.length) return { ok: false, errors };
    const list = [...this.state.planned, draft];
    const saved = this.persist("planned", list);
    if (saved === "conflict")
      return {
        ok: false,
        errors: [
          "Planned workouts changed in another window. Try saving again.",
        ],
      };
    return { ok: true, workout: draft, saved };
  };

  /** Move to another circuit/block on an active planned session. */
  setPlannedBlock = (index: number) => {
    const current = this.state.active;
    if (
      !current ||
      !isPlannedSessionRecord(current) ||
      current.status !== "active"
    )
      return;
    const next = setPlannedBlockIndex(current, index, this.now());
    if (next === current) return;
    this.persist("active", next);
  };

  /** Adjust the completed round count on one circuit/block of an active planned session. */
  adjustPlannedRounds = (blockIndex: number, delta: number) => {
    const current = this.state.active;
    if (
      !current ||
      !isPlannedSessionRecord(current) ||
      current.status !== "active"
    )
      return;
    const next = adjustPlannedBlockRounds(current, blockIndex, delta);
    if (next === current) return;
    this.persist("active", next);
  };

  /** Start an optional per-exercise timer on an active planned session. */
  startItemTimer = (itemId: string) => {
    const current = this.state.active;
    if (
      !current ||
      !isPlannedSessionRecord(current) ||
      current.status !== "active"
    )
      return;
    const next = startPlannedItemTimer(current, itemId, this.now());
    if (next === current) return;
    this.persist("active", next);
  };

  /** Stop and record a running per-exercise timer on an active planned session. */
  stopItemTimer = (itemId: string) => {
    const current = this.state.active;
    if (
      !current ||
      !isPlannedSessionRecord(current) ||
      current.status !== "active"
    )
      return;
    const next = stopPlannedItemTimer(current, itemId, this.now());
    if (next === current) return;
    this.persist("active", next);
  };

  /** Reset a per-exercise timer back to 00:00 on an active planned session. */
  resetItemTimer = (itemId: string) => {
    const current = this.state.active;
    if (
      !current ||
      !isPlannedSessionRecord(current) ||
      current.status !== "active"
    )
      return;
    const next = resetPlannedItemTimer(current, itemId);
    if (next === current) return;
    this.persist("active", next);
  };

  /**
   * End an active planned workout (or retry a previously failed End).
   * Preserves the intended end timestamp on failure so retries never extend
   * duration or duplicate history entries.
   */
  endPlannedWorkout = (): EndPlannedResult => {
    const current = this.pendingPlannedEnd ?? this.state.active;
    if (!current || !isPlannedSessionRecord(current))
      return { ok: false, reason: "none" };
    const ended =
      current.status === "ended"
        ? current
        : endPlannedSession(current, this.now());

    // 1. Persist ended session to history exactly once.
    if (!this.state.history.some((s) => s.id === ended.id)) {
      let hr = this.commit("history", [...this.state.history, ended]);
      if (hr === "conflict") {
        this.reload("active");
        const fromOther = this.state.history.find(
          (s): s is PlannedSession =>
            s.id === ended.id && isPlannedSessionRecord(s),
        );
        if (fromOther) {
          this.pendingPlannedEnd = null;
          this.unsaved.delete("history");
          this.unsaved.delete("active");
          if (this.state.active?.id === ended.id) {
            const cr = this.commit("active", null);
            if (cr === "ok") this.set({ active: null });
          }
          this.clearRetryNoticesIfClean();
          return { ok: true, session: fromOther, fromOtherTab: true };
        }
        if (this.state.active?.id !== ended.id) {
          this.pendingPlannedEnd = null;
          this.clearRetryNoticesIfClean();
          return { ok: false, reason: "conflict" };
        }
        hr = this.commit("history", [...this.state.history, ended]);
      }
      if (hr !== "ok") {
        this.pendingPlannedEnd = ended;
        this.set({ active: ended });
        return {
          ok: false,
          reason: "failed",
          session: ended,
          message: "Could not save your ended workout. Your stop time is kept.",
        };
      }
      this.set({ history: [...this.state.history, ended] });
    }

    // 2. Clear the active slot so reload cannot resurrect an active session.
    let ar = this.commit("active", null);
    if (ar === "conflict") {
      if (this.state.active === null) {
        this.pendingPlannedEnd = null;
        this.unsaved.delete("active");
        this.unsaved.delete("history");
        this.clearRetryNoticesIfClean();
        return { ok: true, session: ended };
      }
      if (this.state.active.id === ended.id) {
        ar = this.commit("active", null);
      } else {
        this.pendingPlannedEnd = null;
        this.unsaved.delete("active");
        this.unsaved.delete("history");
        this.clearRetryNoticesIfClean();
        return { ok: true, session: ended };
      }
    }
    if (ar !== "ok") {
      this.pendingPlannedEnd = ended;
      this.set({ active: ended });
      return {
        ok: false,
        reason: "failed",
        session: ended,
        message:
          "Could not finish clearing the active workout. Retry to complete saving.",
      };
    }

    this.pendingPlannedEnd = null;
    this.unsaved.delete("active");
    this.unsaved.delete("history");
    this.set({
      active: null,
      notices: this.state.notices.filter(
        (n) =>
          !(
            n.kind === "info" &&
            (n.text.startsWith("Returned to your active workout") ||
              n.text.startsWith("Finish saving your ended workout"))
          ),
      ),
    });
    this.clearRetryNoticesIfClean();
    return { ok: true, session: ended };
  };

  /** All legacy sessions used for prefill lookups. */
  sessions = (): WorkoutSession[] => {
    const list = this.state.active
      ? [...this.state.history, this.state.active]
      : this.state.history;
    return list.filter((s): s is WorkoutSession => !isPlannedSessionRecord(s));
  };

  /** Returns the resulting session, or null when nothing changed. */
  private updateSession(
    fn: (s: WorkoutSession, now: number) => WorkoutSession,
  ): WorkoutSession | null {
    const current = this.state.active;
    if (
      !current ||
      current.status !== "active" ||
      isPlannedSessionRecord(current)
    )
      return null;
    const next = fn(current, this.now());
    if (next === current) return null; // stale or repeated tap: no record
    if (this.persist("active", next) === "conflict") return null;
    if (next.status !== "active") this.archive(next);
    return next;
  }

  /** Append to history (idempotent) before clearing the active slot. */
  private archive(session: AnySession) {
    const history = this.state.history.some((s) => s.id === session.id)
      ? this.state.history
      : [...this.state.history, session];
    if (
      history !== this.state.history &&
      this.persist("history", history) !== "ok"
    )
      return; // keep the stored active copy so nothing is lost; retried on load
    this.persist("active", null);
  }

  completeOccurrence = (id: string, p: engine.Performance) =>
    this.updateSession((s, now) => engine.completeOccurrence(s, id, p, now));

  completeRound = (
    roundKey: string,
    entries: Record<string, engine.Performance>,
  ) =>
    this.updateSession((s, now) =>
      engine.completeRound(s, roundKey, entries, now),
    );

  skipBlock = (blockId: string) =>
    this.updateSession((s, now) => engine.skipBlock(s, blockId, now));

  endWorkout = () => this.updateSession((s, now) => engine.endSession(s, now));

  setTimerVisible = (visible: boolean) =>
    this.updateSession((s) => {
      const timer = setTimerVisible(s.timer, visible);
      return timer === s.timer ? s : { ...s, timer };
    });

  pauseTimer = () =>
    this.updateSession((s, now) => {
      const timer = pauseTimer(s.timer, now);
      return timer === s.timer ? s : { ...s, timer };
    });

  resumeTimer = () =>
    this.updateSession((s, now) => {
      const timer = resumeTimer(s.timer, now);
      return timer === s.timer ? s : { ...s, timer };
    });
}
