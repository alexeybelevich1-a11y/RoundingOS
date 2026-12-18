# Architecture

RoundingOS is a static web app: plain HTML, CSS and JavaScript, no framework, no runtime dependencies, no build step (pnpm is dev tooling only: `pnpm dev`, `pnpm test`).
Everything runs in the browser and all patient data stays on the device.

## Current structure (`main`)

```
index.html                  the app page (all markup); loads the scripts below in order
physical-exam-builder.html  standalone preview of the exam builder
manifest.json  sw.js        PWA manifest and service worker (must stay at the root)
styles/styles.css           all styles (light, dark, sepia)
icons/                      app icons
src/
  core/       app.js (controller, loads last)  data.js  crypto.js  store.js  retention.js  transfer.js  pwa.js
  clinical/   calc.js (calculators)  algorithms.js  dotphrases.js (templates)  summary-parser.js (paste a summary)
  features/   planbuilder.js  progressnote.js  exambuilder.js  physical-exam-builder.js  reminders.js  signout.js
vendor/       dexie/ (Dexie 4.4.7)  bip39/  transformers-v4/ (4.3.2, test page only)  VERSIONS.md
labs/         llm-bench.html  (on-device language model test page; not loaded by the app)
tests/        index.html  harness.js  *.test.js  ui-baseline/
scripts/      serve.mjs (pnpm dev)  test.mjs (pnpm test)
docs/         architecture.md  plan.md  user-guide.md
```

Files are grouped by role: `src/core` runs the app, `src/clinical` holds clinical math and content (no DOM),
`src/features` holds one screen or tool per file. Paths in `index.html`, `sw.js`
and `tests/index.html` are relative to the repo root, which GitHub Pages serves as is.

`index.html` holds all markup (no inline scripts or handlers) and loads these plain scripts in this order
(`src/core/pwa.js` first):

| Script | Global | Role |
|---|---|---|
| `vendor/dexie/dexie.min.js` | `Dexie` | IndexedDB wrapper (vendored, see `vendor/VERSIONS.md`) |
| `src/core/data.js` | `CHECKLIST_DEFINITIONS`, `getDefaultAppState()`, `getInitialTestPatients()` | Data schema, defaults, 14 fictional test patients |
| `vendor/bip39/english.js` | `BIP39_ENGLISH` | The standard 2048-word list for the recovery words |
| `src/core/crypto.js` | `CryptoUtil`, `BackupCrypto`, `KeyCrypto`, `RecoveryWords` | AES-256-GCM + PBKDF2 for the export file (`.rnos`); the data key, its wrapping, record encryption; the 12 recovery words |
| `src/core/store.js` | `Store` | The on-device database: the only code that reads or writes saved data, and holds the key while unlocked |
| `src/core/lock.js` | `LockScreen` | The lock screen: first-time setup (passphrase, recovery words), unlock, recovery |
| `src/core/retention.js` | `Retention` | Discharged patients: when they move to the archive and when they are deleted (pure functions) |
| `src/core/transfer.js` | `Transfer` | Export payload and the merging import (pure functions) |
| `src/clinical/dotphrases.js` | dot-phrase data | Note templates |
| `src/features/progressnote.js` | `ProgressNoteEngine` | Builds the live progress note |
| `src/features/exambuilder.js` | `ExamBuilder` | Physical Exam Quick-Builder |
| `src/clinical/algorithms.js` | `ClinicalAlgorithms` | 10 branching clinical algorithms (pure data + functions, no DOM) |
| `src/clinical/calc.js` | `Calc` | Bedside calculators as pure functions (numbers in, result out, `null` on missing input, no DOM) |
| `src/features/planbuilder.js` | `PlanBuilder` | Plan Builder templates; draws the calculators and calls `Calc` |
| `src/features/reminders.js` | `ReminderEngine` | Alarms and reminders |
| `src/clinical/summary-parser.js` | `SummaryParser` | Turns a pasted patient summary into patient form fields (pure text, no DOM) |
| `src/features/signout.js` | `SignOutEngine` | I-PASS sign-out text |
| `src/core/app.js` | (none, IIFE) | Main controller; loads last |

`physical-exam-builder.html` is a standalone preview of the exam builder. `styles/styles.css` holds all styles
(light, dark and sepia themes).

### Module pattern

Each feature file is an IIFE that returns one global object:

```js
const PlanBuilder = (() => {
  // private state and helpers
  return { open, renderAll /* public API */ };
})();
```

Load order in `index.html` is the dependency order. A new module goes before the files that use it,
and `app.js` stays last. There are no imports or bundling.

### `app.js` controller

- One in-memory `state` object (from `getDefaultAppState()`) holds the census, settings, UI state,
  dot phrases and reminders.
- Every change mutates `state`, then calls `saveState()` (about 70 call sites, synchronous) and re-renders.
- `renderAll()` redraws the census summary, census list, detail pane, right dock, and the Plan Builder if open.
  Rendering builds HTML strings; user text goes through `esc()` (`signout.js` has `escHtml`, `exambuilder.js` has `esc`).
- Persistence: `saveState()` stays synchronous. It stamps `lastSavedAt` and schedules `Store.save(state)`
  300 ms later (at once on `pagehide`/`visibilitychange`). `Store.save` compares each patient with what it last
  wrote and writes only changed rows, setting `updatedAt` on real edits. A `BroadcastChannel` tells other tabs
  to reload. If IndexedDB can't be opened, or the one-time move from `localStorage['roundingos_hospitalist_v1']`
  fails its check, the app keeps saving to `localStorage` as before.
- Database `roundingos` (tests use `roundingos-test` via `index.html?testdb=1`): `meta`, `patients` (id, purgeAfter),
  `settings`, `snapshots`, `tombstones`. Each record sits in a `payload`: `{ fmt: 'aes-gcm-1', iv, ct }` once set up,
  with the table and id bound in as AES-GCM additional data. `meta['crypto']` holds the data key wrapped by the
  passphrase and by the recovery key, never the key itself. Before setup (phase-3 databases, unit tests) payloads are
  `{ fmt: 'plain', json }`; `Store.setup()` seals them all in one transaction and checks them by re-reading.
- Startup: `Store.open()`, then unlock with the device key in `localStorage['roundingos_device_key:<db>']`
  (`Store.setup()` with a new random key the first time), then `Store.load()`. No lock screen, Lock now or auto-lock
  (removed 2026-12-18). `LockScreen.runUnlock` shows only for a database still locked by a passphrase, once; the
  passphrase is then replaced by a device key (`Store.changePassphrase`). `LockScreen.runSetup` is only a fallback
  for when `localStorage` can't hold the key.
  The app never saves to `localStorage`: if the database or WebCrypto can't be used, `storageMode` is `'error'`
  and nothing is saved (HIPAA H3). An old `localStorage` save is only read once, to move it into the database.
- Discharged patients (`dischargedAt`, `archivedAt` on the patient) are hidden from the census, sign-out and
  rollover once archived, and deleted after the window in `state.retention` (defaults: archive right away, delete
  after 30 days), from the database and from snapshots. Settings & backup → Saved copies lists, restores and
  deletes snapshots.
- No voice input. The patient form's "Paste a summary" box calls `SummaryParser.parse()`.

## Target design

The full plan is in [`plan.md`](plan.md). In short:

- **PWA (phase 1, PR #2):** `manifest.json`, `sw.js` (cache-first, `CACHE_VERSION`, no auto-reload),
  `src/core/pwa.js` (install item, update toast), a strict Content-Security-Policy that blocks off-device requests.
  Hosted as code only on GitHub Pages. `server.ps1` and the `.bat` launcher go away.
- **Calculators (phase 2, done):** `calc.js` holds each calculator as a pure function; `planbuilder.js` only wires the DOM.
  Tests live in `tests/` (a browser test page, no dependencies): `calc.test.js`, `summary-parser.test.js`.
- **On-device database (phase 3) and encryption (phase 4):** `src/core/store.js` (Dexie/IndexedDB, per-record AES-GCM,
  passphrase + recovery words) is the only code that touches storage or keys. `app.js` keeps its `state` object and `saveState()` callers;
  only load/save changes. `src/core/transfer.js` does export/import with merge.
- **Voice (phase 5): dropped 2026-12-04.** On-device tests were too inaccurate for clinical numbers, and cloud speech
  sends audio off the device, so dictation and voice commands were removed. See `plan.md`.

Third-party libraries are copied into `vendor/` with versions in `vendor/VERSIONS.md`. Nothing loads from a CDN at runtime.
