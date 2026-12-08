import { useEffect, useState } from "react";
import { Confirm, Modal } from "./Controls";
import {
  categoryOf,
  defaultEquipment,
  exerciseMeta,
  searchExercises,
  type CategoryFilter,
} from "./library";
import {
  EQUIPMENT,
  EXERCISE_CATEGORIES,
  type Equipment,
  type Exercise,
  type ExerciseCategory,
} from "./types";
import { useWorkout } from "./useWorkout";

type Form = {
  id: string | null;
  name: string;
  category: ExerciseCategory;
  equipment: Equipment;
  /** Until the user picks equipment, it follows the category's default. */
  equipmentChosen: boolean;
  notes: string;
  /** Stored category when editing (absent on pre-v0.6 exercises). */
  originalCategory?: ExerciseCategory;
  /** The last save failed; the edit is kept on screen with Retry. */
  unsaved?: boolean;
};

const FILTERS: CategoryFilter[] = ["All", ...EXERCISE_CATEGORIES];

/**
 * Compact library manager; optionally doubles as an exercise picker.
 * `defaultCategory` is where the filter starts (it never restricts what can
 * be picked), and the category a new exercise starts with.
 */
export default function ExerciseLibrary({
  open,
  onClose,
  onPick,
  defaultCategory = "All",
}: {
  open: boolean;
  onClose: () => void;
  onPick?: (exercise: Exercise) => void;
  defaultCategory?: CategoryFilter;
}) {
  const [{ exercises }, repo] = useWorkout();
  const [query, setQuery] = useState("");
  // null = not changed since opening, so each opening starts at its default.
  const [chosenFilter, setFilter] = useState<CategoryFilter | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Exercise | null>(null);
  // Brief, nonblocking result of an edit (e.g. renamed out of the results).
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(timer);
  }, [message]);
  const filter = chosenFilter ?? defaultCategory;
  const results = searchExercises(exercises, query, filter);
  const elsewhere =
    filter !== "All" && !results.length && query.trim()
      ? searchExercises(exercises, query).length
      : 0;
  const picking = Boolean(onPick);
  const newCategory: ExerciseCategory = filter === "All" ? "Strength" : filter;

  const close = () => {
    setForm(null);
    setError(null);
    setQuery("");
    setFilter(null);
    setMessage(null);
    onClose();
  };
  /** Opens editing in place; never selects the exercise or closes. */
  const startEdit = (e: Exercise) => {
    setMessage(null);
    setError(null);
    setForm({
      id: e.id,
      name: e.name,
      category: categoryOf(e),
      equipment: e.equipment,
      equipmentChosen: true,
      notes: e.notes ?? "",
      originalCategory: e.category,
    });
  };
  const cancelForm = () => {
    setForm(null);
    setError(null);
  };
  /** Back to the same list (query and filter kept), explaining a hidden row. */
  const finishEdit = (id: string, name: string) => {
    setForm(null);
    setError(null);
    const visible = searchExercises(
      repo.getState().exercises,
      query,
      filter,
    ).some((e) => e.id === id);
    setMessage(
      visible
        ? `Saved “${name}”.`
        : `Saved “${name}”. It no longer matches the current search or filter.`,
    );
  };
  const retry = () => {
    if (form?.id && repo.retryUnsaved() === "ok")
      finishEdit(form.id, form.name.trim());
  };
  const startNew = () =>
    setForm({
      id: null,
      name: query.trim(),
      category: newCategory,
      equipment: defaultEquipment(newCategory),
      equipmentChosen: false,
      notes: "",
    });
  /** A field changed: clear old feedback; a failed save is saved anew. */
  const patch = (changes: Partial<Form>) => {
    if (!form) return;
    setError(null);
    setForm({ ...form, ...changes, unsaved: false });
  };
  const setCategory = (category: ExerciseCategory) =>
    form &&
    patch({
      category,
      equipment: form.equipmentChosen
        ? form.equipment
        : defaultEquipment(category),
    });
  const save = () => {
    if (!form) return;
    const input = {
      name: form.name,
      category: form.category,
      equipment: form.equipment,
      notes: form.notes,
    };
    if (form.id) {
      const result = repo.updateExercise(form.id, {
        ...input,
        // Unchanged category: leave it as stored (legacy ones stay absent).
        category:
          form.category === categoryOf({ category: form.originalCategory })
            ? form.originalCategory
            : form.category,
      });
      if ("error" in result) return setError(result.error);
      if (result.saved === "failed") {
        setForm({ ...form, unsaved: true });
        return setError(
          "Not saved to this device yet. Your edit is kept here; try again.",
        );
      }
      return finishEdit(form.id, form.name.trim());
    }
    const result = repo.createExercise(input);
    if ("error" in result) return setError(result.error);
    setError(null);
    if (onPick) {
      // Straight back to the block that opened the picker.
      onPick(result.exercise);
      close();
      return;
    }
    setForm(null);
    setQuery("");
    // Keep the new exercise in view if a different category was showing.
    if (filter !== "All") setFilter(form.category);
  };

  const noun = filter === "All" ? "exercises" : `${filter} exercises`;
  const strength = form?.category === "Strength";

  return (
    <Modal
      open={open}
      title={picking ? "Choose exercise" : "Exercise library"}
      onClose={close}
      className="library-sheet"
      wide
    >
      {form ? (
        <div className="library-form">
          <h3 className="form-title">
            {form.id ? "Edit exercise" : "New exercise"}
          </h3>
          <label className="field-label" htmlFor="exercise-name">
            Name
          </label>
          <input
            id="exercise-name"
            className="text-input"
            value={form.name}
            maxLength={60}
            autoFocus
            onChange={(e) => patch({ name: e.target.value })}
          />
          <p className="field-label" id="exercise-category-label">
            Category
          </p>
          <div
            className="segment category-segment"
            role="group"
            aria-labelledby="exercise-category-label"
          >
            {EXERCISE_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={form.category === c}
                className={form.category === c ? "selected" : ""}
                onClick={() => setCategory(c)}
              >
                {c}
              </button>
            ))}
          </div>
          <label className="field-label" htmlFor="exercise-equipment">
            Equipment{strength ? "" : " (optional)"}
          </label>
          <select
            id="exercise-equipment"
            className="text-input"
            value={form.equipment}
            onChange={(e) =>
              patch({
                equipment: e.target.value as Equipment,
                equipmentChosen: true,
              })
            }
          >
            {EQUIPMENT.map((e) => (
              <option key={e} value={e}>
                {e === "None" ? "None needed" : e}
              </option>
            ))}
          </select>
          <label className="field-label" htmlFor="exercise-notes">
            Notes (optional)
          </label>
          <input
            id="exercise-notes"
            className="text-input"
            value={form.notes}
            maxLength={200}
            onChange={(e) => patch({ notes: e.target.value })}
          />
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="sheet-actions">
            <button className="secondary" onClick={cancelForm}>
              Cancel
            </button>
            <button className="primary" onClick={form.unsaved ? retry : save}>
              {form.unsaved
                ? "Retry save"
                : form.id
                  ? "Save exercise"
                  : picking
                    ? "Add and choose"
                    : "Add exercise"}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="library-tools">
            <input
              className="text-input"
              type="search"
              placeholder="Search exercises"
              aria-label="Search exercises"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button className="secondary" onClick={startNew}>
              + New
            </button>
          </div>
          <div
            className="segment category-filter"
            role="group"
            aria-label="Filter by category"
          >
            {FILTERS.map((c) => (
              <button
                key={c}
                aria-pressed={filter === c}
                className={filter === c ? "selected" : ""}
                onClick={() => setFilter(c)}
              >
                {c}
              </button>
            ))}
          </div>
          {message && (
            <p className="library-message" role="status">
              {message}
            </p>
          )}
          <div className="library-results">
            {results.length > 0 && (
              <ul className="exercise-list" aria-label={noun}>
                {results.map((e) => (
                  <li key={e.id}>
                    {picking ? (
                      <>
                        <button
                          className="exercise-pick"
                          onClick={() => {
                            onPick!(e);
                            close();
                          }}
                        >
                          <strong>{e.name}</strong>
                          <small>{exerciseMeta(e)}</small>
                        </button>
                        <button
                          className="link-button"
                          aria-label={`Edit ${e.name}`}
                          onClick={() => startEdit(e)}
                        >
                          Edit
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="exercise-info">
                          <strong>{e.name}</strong>
                          <small>
                            {exerciseMeta(e)}
                            {e.notes ? ` · ${e.notes}` : ""}
                          </small>
                        </span>
                        <button
                          className="link-button"
                          aria-label={`Edit ${e.name}`}
                          onClick={() => startEdit(e)}
                        >
                          Edit
                        </button>
                        <button
                          className="link-button danger-text"
                          aria-label={`Delete ${e.name}`}
                          onClick={() => setDeleting(e)}
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!results.length && (
              <div className="library-empty" role="status">
                <p className="empty">
                  {query.trim()
                    ? `No ${noun} match “${query.trim()}”.`
                    : exercises.length
                      ? `No ${noun} yet.`
                      : "Your library is empty."}
                </p>
                <button className="primary wide-button" onClick={startNew}>
                  ＋ Create {query.trim() ? `“${query.trim()}”` : "an exercise"}{" "}
                  as {newCategory}
                </button>
                {elsewhere > 0 && (
                  <button
                    className="secondary wide-button"
                    onClick={() => setFilter("All")}
                  >
                    Show {elsewhere} match{elsewhere === 1 ? "" : "es"} in other
                    categories
                  </button>
                )}
              </div>
            )}
            {!picking && (
              <button
                className="link-button"
                onClick={repo.restoreStarterExercises}
              >
                Restore missing starter exercises
              </button>
            )}
          </div>
        </>
      )}
      <Confirm
        open={Boolean(deleting)}
        title="Delete exercise?"
        message={`${deleting?.name} will be removed from the library. Saved workouts and history keep their copy.`}
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) repo.removeExercise(deleting.id);
          setDeleting(null);
        }}
      />
    </Modal>
  );
}
