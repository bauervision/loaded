import { useMemo, useSyncExternalStore } from "react";
import { browserStorage } from "../calculator";
import { currentPlannedNames, currentTemplateNames, nameIndex } from "./names";
import { WorkoutRepository } from "./repository";
import { memoryStore } from "./storage";

let repository: WorkoutRepository | null = null;

export function getRepository(): WorkoutRepository {
  if (repository) return repository;
  const storage = browserStorage();
  repository = new WorkoutRepository(storage ?? memoryStore());
  if (!storage)
    repository.warn(
      "Device storage is unavailable. Workouts will be lost when this page closes.",
    );
  const repo = repository;
  window.addEventListener("storage", (event) => {
    if (event.storageArea === storage) repo.handleExternalChange(event.key);
  });
  return repo;
}

export function useWorkout() {
  const repo = getRepository();
  const data = useSyncExternalStore(repo.subscribe, repo.getState);
  return [data, repo] as const;
}

/**
 * Like useWorkout, but reusable workouts (planned and templates) show current
 * library names. Stored data is unchanged; sessions keep captured names.
 */
export function useWorkoutView() {
  const [data, repo] = useWorkout();
  const view = useMemo(() => {
    const names = nameIndex(data.exercises);
    return {
      ...data,
      planned: data.planned.map((w) => currentPlannedNames(w, names)),
      templates: data.templates.map((t) => currentTemplateNames(t, names)),
    };
  }, [data]);
  return [view, repo] as const;
}
