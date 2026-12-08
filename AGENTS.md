# Agent notes

- Package manager: **pnpm only**.
- Dev server port: **5287** (`strictPort`). Preview / Playwright port: **4173** (`strictPort`). Never use 3000; never fall back to another port.
- Do not kill servers you did not start. Stop any server you start before handoff.
- Gates: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:browser` (needs a fresh build; uses installed Microsoft Edge).
- localStorage keys: `loaded.preferences.v1` (calculator) and `loaded.workout.*.v1` (workouts). Never erase user data silently; see `src/workout/storage.ts`.
- The workout engine (`src/workout/engine.ts`) must stay pure (no storage, clocks or UI).
- Do not commit, push or deploy without explicit approval. Keep private reports out of the repo (see `.gitignore`).
