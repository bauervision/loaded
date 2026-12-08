# Loaded · v0.8

Mobile-first workout companion and barbell calculator built with React, TypeScript and Vite. No accounts, Firebase SDK, analytics, database or backend. Two tabs: **Today's Workout** (default) and **Weight Calculator**. Both stay mounted, so switching tabs never resets calculator plates, Remove mode, or an in-progress workout form.

The calculator is unchanged from v0.3: all counts represent physical plates. Counts and Remove mode reset on a fresh launch; only bar and pair/single preferences are saved locally. Clear plates preserves the bar and quantity settings.

The static header wordmark is a reusable inline SVG in `src/Wordmark.tsx`, with mirrored lime plates, metallic gray shaft details, and warm white lettering. Its accessible name is LOADED. It scales proportionally within the header next to the tab switch and stays independent of calculator state and animations. The existing PWA icon is preserved for legibility at small sizes.

## Workouts

- **Exercise library** — seeded once with 34 starter exercises when the library has never existed; never re-seeded after edits or deletions (a "Restore missing starter exercises" action re-adds them on request). Create, edit, delete and search (by name or equipment) in a compact dialog. Each exercise has a **category** — Strength, Cardio or Mobility — independent of its **equipment** (Barbell, Dumbbell, Cable, Bodyweight, Bench, Other, or None for movements that need nothing). Exercises saved before v0.6 have no stored category and are treated as Strength; they are never rewritten to add one. Changing a category is library metadata only: saved workouts, plans and history are not modified.
- **Renaming** — every exercise, built-in or custom, in any category, has an **Edit** action (labelled “Edit <name>”) in the library and in the picker. Tapping the row still selects it; Edit opens the form in place without selecting or closing. The name is prefilled and trimmed on save; blank, duplicate or over-60-character names are refused inline. The ID, category, equipment, notes and creation time are kept (an exercise saved without a category keeps none), and nothing is recreated or rewritten elsewhere. From a picker, Save and Cancel return to the same list with its search and filter; if the new name no longer matches, a brief message says so. A failed save keeps the form open with **Retry save**. A renamed built-in keeps its permanent ID, so starter restore and migrations (which match by ID or name) never bring back its original name.
- **Names in workouts and history** — saved superset/sets workouts and planned workouts store each exercise's ID plus the name at the time. Wherever they are shown or opened for editing (Today, weekly plan, workout review, editors), the current library name is displayed by ID, so a rename appears at once; the stored copy is refreshed only when that workout is next saved. If the exercise is no longer in the library, the saved name is shown. Free-text cardio/mobility entries are independent. Sessions are different: an active or completed session keeps the names it was started with, and a new session records the names current when it starts.
- **Picker** — All / Strength / Cardio / Mobility filters combine with search. Search, filters, New and Close stay fixed while results scroll inside the sheet. It opens on the category that suits the caller (strength blocks and the superset/sets builder: Strength; Cardio blocks: Cardio; Mobility blocks: Mobility; library browsing: All), but any exercise can be chosen anywhere. An empty result offers **Create “…” as <category>**; New defaults to the selected category (Strength under All), the category can be changed in the form, and an exercise created from a picker goes straight back to the block that asked.
- **Library migrations** — `src/workout/migrations.ts` holds versioned, idempotent steps; the applied version is stored in `loaded.workout.meta.v1` and written only after the library save succeeds. Version 2 (v0.5) adds Tricep Pull Down, Lat Pulldown, Rear Delt Extension (Cable), Back Extension (Bodyweight) and Side Lat Row (Dumbbell), skipping any whose ID or name already exists, and renames the seeded Overhead Press to Military Press under the same ID only if the user never renamed it. Version 3 (v0.6) adds six Cardio starters (Kicks on Pads, Walking, Running, Cycling, Jump Rope, Rowing Machine) and seven Mobility starters (Shoulder Circles, Hip Circles, Cat-Cow, Thoracic Rotation, Hip Flexor Stretch, Hamstring Stretch, Calf Stretch) with permanent IDs `seed_22`–`seed_34`, again skipping any whose ID or name already exists. They are library entries only: nothing is added to the schedule and no targets are set. Deleted or customized records are left alone, defaults deleted later never return, and saved workouts and history snapshots are not modified. A corrupt library is not migrated.
- **Design new** — Supersets (1–4 blocks, 2–6 exercises, rounds) or Sets (1–10 exercises, sets). Target reps and optional target weight per exercise, workout name, timer preference. Blocks can be revisited in any order before saving.
- **Open previous** — saved workouts, most recently updated first. Each row offers **Edit**, **Delete** (confirmation names the workout) and **Start**; tapping the title opens a review with duplicate. Edit reuses the builder fully populated; _Save changes_ updates the same ID (creation time kept, modification time updated), _Save as new_ creates a copy, and _Cancel_ discards edits (confirming only when something changed). Templates are independent of history and of an active session. Name clashes and concurrent edits require confirmation; nothing is silently overwritten.
- **Active workout** — starting creates an independent session snapshot. Supersets run exercise → exercise within a round, then the next round, then the next block; Sets repeat one exercise for every set. Actions: _Set completed_ / _Complete set_, _Complete round_ (edit all remaining exercises of the round; already completed ones are kept), _Skip superset/exercise_ (remaining entries marked skipped, never fabricated), and _End workout_ (confirmation; remaining work skipped). Reps use a slider plus direct entry (whole numbers, zero allowed); weight is pounds as entered (zero allowed, ±5 stepper, no low maximum, dumbbell weight is not doubled). Prefill uses the latest recorded performance of that exercise, else targets.
- **Timer** — elapsed time derives from persisted timestamps (recovers after sleep, reload or PWA reopen); pause/resume and show/hide without affecting progress. No rest timer in this version.
- **Completion** — duration (when the timer was enabled), completed and skipped counts, total reps and a per-set review; sessions are kept in local history.

The progression engine (`src/workout/engine.ts`) is pure and UI-independent. Persistence (`src/workout/storage.ts`, `repository.ts`) uses versioned, revisioned localStorage envelopes behind a small key-value interface so IndexedDB can replace it later. Unreadable or damaged data is backed up under a `*.corrupt.<time>` key and reported instead of being silently erased; writes that would overwrite newer data from another tab are refused and reloaded; quota/write failures are shown on screen while changes remain in memory.

**Data is stored only on this device, in this browser.** Clearing site data, private browsing, or browser storage eviction will erase workouts, history, the weekly plan and the exercise library. There is no sync or backup.

## Exercise plan (weekly schedule)

- **Today** — the top of Today's Workout shows the local weekday (device time zone, never UTC; it rolls over at local midnight and when the app is reopened), the planned workout's title and first four blocks with **View workout**, a rest-day state, or an empty state with **Plan <day>**. Day chips preview other weekdays without changing the schedule.
- **Weekly plan** — a recurring Monday–Sunday list. Each day is _Unplanned_ (the default; stored as no entry), _Rest_, or a _Workout_. Days never become rest implicitly, and nothing is written until the user plans something. **＋ Create workout for <day>** prefills the editable name with the day being planned, not today (“Tuesday's Circuit”); outside a day context the default is “My Workout”. The app never changes the name afterwards — not when blocks change, nor when the workout is assigned to another day. Names may repeat: identity is the stable ID, and lists add the planned days (and, in the day sheet, the edit date) to tell same-named workouts apart. Any saved workout can be assigned — existing superset/sets workouts and the new planned workouts — and the same workout can be reused on several days. The day sheet says where else a workout is used and offers **Use a separate copy on <day>**, which is named after that day and leaves the source unchanged. Deleting an assigned workout warns which days reference it; those days then show **Workout missing** with a fix action.
- **Planned workouts** — ordered, renamable, duplicable, collapsible blocks: _Circuit_ (rounds; exercises in execution order; one working target per round), _Exercises_ (each with its own sets), _Cardio_ (reps, duration, or distance with an explicit unit, e.g. Kicks on Pads × 100 reps) and _Mobility_ (timed hold or reps). Cardio and Mobility entries are chosen from the shared exercise library (with New for custom ones) and never ask for weights. Blocks, exercises and sets are reordered with ↑/↓ buttons. Strength exercises keep **warmup** sets (performed once, before round 1 in a circuit) separate from **working** sets; each set has a weight (lb), bodyweight, or no target, plus fixed reps, a rep range or AMRAP with an optional goal, and an optional note. Any target can be left unset ("Target not set") to outline first. Optional planned timing (overall and block targets, rest between exercises/sets and between rounds, stretch holds) is stored for a future runner and labelled as targets, not cutoffs.
- Planned workouts appear in **Open previous** as "Planned · N blocks" with **View** instead of **Start**: no session runner, logging or running timers exist for them yet. Existing superset/sets workouts keep their builder, Start and runner unchanged.

Mobility blocks are stored with the internal kind `stretch`, so blocks saved as “Stretching” keep loading unchanged (and keep their saved block name). Cardio and Mobility entries saved before v0.6 are free text: they load, display, edit and save with their names, targets, notes and order intact. In the editor they are marked “Typed entry, not linked to the exercise library” and offer **Choose from library**, which links the entry to an exercise while keeping its targets and notes. Nothing is matched by name and no custom exercises are created automatically. Library-backed entries store the exercise ID plus its name.

Storage: `loaded.workout.plannedWorkouts.v1` (a separate list, so an older cached app version rewriting `templates.v1` can never drop them) and `loaded.workout.schedule.v1` (`{ days: { mon: { status: "rest" } | { status: "active", workoutId } } }`). Both use the same envelopes, revision conflict checks and corrupt-data backups. A failed save keeps edits on screen with a **Retry** action. The model lives in `src/workout/plan.ts` (pure) with runtime validation in `planSchema.ts`; UI in `PlanViews.tsx` and `PlannedEditor.tsx`.

### Next slices (not implemented)

- **Session runner for planned workouts** — snapshot the planned workout into a session (like `engine.startSession`), flatten in execution order (all circuit warmups, then rounds × items; then other blocks), and store actual weight/reps per set separately from targets; never write results into the plan. Extend `PerformanceRecord` with the planned item and set ids so progression can match history to targets.
- **Timers** — rest and hold timers should derive from persisted timestamps like the existing session timer (`timer.ts`) so they survive sleep, reload and PWA reopen.
- **Progression and absences** — rule-based suggestions from completed history, using the AMRAP goal field; absence confirmation before temporary return adjustments. Not started.
- **Morning notification** ("Tuesday: Today is Mobility and Cardio!") — agreed direction, not built. Constraints found: the app has no backend, accounts or push subscription store; the service worker is generated by `vite-plugin-pwa` (`generateSW`, `registerType: "autoUpdate"`), so push handling needs `injectManifest` or an imported script, plus a push service and permission UX. iOS delivers web push only to installed home-screen apps. Without a server, only in-app reminders on open are possible.

## Development

Requires Node.js 22+ and pnpm 11.10.0 (pnpm only). On Windows PowerShell with script restrictions, use `pnpm.cmd` instead of `pnpm`.

```sh
pnpm install
pnpm dev        # http://localhost:5287 (strict: fails if the port is taken)
pnpm validate
pnpm preview    # http://localhost:4173 (strict)
```

Assigned ports: dev **5287**, preview/browser tests **4173**. Both use `strictPort`, so a collision fails loudly rather than moving to another port. Port 3000 is not used.

`validate` runs Prettier (check), ESLint, TypeScript, 138 unit tests, the production build, and 58 browser tests using installed Microsoft Edge. If Edge is unavailable, install it or change `channel` in `playwright.config.ts` to an installed Playwright browser. Production output is `dist/`. Run `pnpm test:browser` to repeat browser checks after a build. Viewport screenshots are saved in `test-results/`.

## Barbell visualization and motion

The SVG derives directly from physical plate counts. In Pairs view, each denomination is divided equally, with an odd extra plate placed on the right. In Singles view, all plates are illustrated on the right for landmine loading. Switching views never changes inventory, arithmetic, or animation state. Since v0.1 did not record sides or tap history, side allocation is illustrative rather than a record of past loading.

Each stack is sorted from the center outward: 45, 25, 10, 5, then the outer collar. The left stack mirrors the right. Larger plates are taller. Each denomination shows at most three silhouettes; larger groups have quantity labels (compact notation for thousands). Exact quantities remain available in the plate buttons and accessible illustration description. Rendering work and stack width stay bounded with no new count limit. Disabling bar weight dims the shaft while keeping the loading illustration visible.

A single reducer reuses the calculation helpers and atomically updates inventory, preferences, and a transient motion event derived from the actual weight delta. A new event replaces the animated SVG wrapper, restarting CSS transforms immediately without timers, queues, or stale completion callbacks. Additions drop and briefly shake the illustration (200–320 ms); removals lift and rebound (250 ms); clearing gives a larger lift (300 ms). Controls stay fixed. Bar toggles follow the same weight-delta rules. No-op actions produce no new motion. Reduced motion disables all effects without affecting state or rendering. The illustration has a non-live accessible description; the existing total remains the live announcement.

## Firebase Hosting

No project ID or credentials are included. Firebase client configuration is unnecessary for static hosting. With Firebase CLI installed, explicitly choose your personal account and hosting project:

```sh
firebase login
firebase login:use YOUR_ACCOUNT_EMAIL
pnpm build
firebase emulators:start --only hosting --project YOUR_PROJECT_ID
# Only after reviewing and authorizing deployment:
firebase deploy --only hosting --project YOUR_PROJECT_ID
```

`firebase.json` serves `dist/`, provides SPA fallback, and avoids stale HTML/service-worker caching. LOADED v0.3 is deployed at https://barbell-weight-calc.web.app (Hosting site `barbell-weight-calc`). For future deployments, explicitly select this site in a local deployment config as well as the intended project and account; the project contains multiple Hosting sites. The shared config intentionally contains no project or site binding.

## PWA / checks

The production build generates a manifest and service worker, precaching application assets for offline use after a successful initial load. Service workers require HTTPS or localhost. Development mode intentionally does not install a service worker. Install using the browser's install action; on iOS use Share → Add to Home Screen.

Browser tests check the calculator and workout layouts at 100% zoom in 390×844, 375×667, 1366×768 and 1440×900 viewports, touch-target sizes, removal behavior, preference persistence, fresh-launch count reset, offline reload, tab switching, workout design/execution, recovery after reload, timer pause/resume, corrupt storage and write failures. Remaining manual checks: real-device installation (including iOS), keyboard feel and screen-reader total announcements. Very small screens and enlarged text retain normal document scrolling.
