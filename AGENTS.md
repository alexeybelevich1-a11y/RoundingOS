# Instructions for AI coding agents

Read [`docs/architecture.md`](docs/architecture.md) and [`CONTRIBUTING.md`](CONTRIBUTING.md) first.
The roadmap is [`docs/plan.md`](docs/plan.md). These rules apply to every change.

## Stack

- Plain JavaScript loaded with `<script>` tags, following the existing IIFE-global module pattern.
- No React, Vue, Tailwind, TypeScript, runtime npm packages, bundlers or any build step.
- `package.json` (pnpm) holds dev tooling only: `pnpm dev` and `pnpm test`. Never add a runtime dependency
  or make the app need `node_modules/`; GitHub Pages serves the repo files as they are.
- New libraries only when the plan calls for them, copied into `vendor/` with the version in `vendor/VERSIONS.md`. Never load from a CDN.
- Put new files in the folder for their role (see the layout in `docs/architecture.md`): `src/core`, `src/clinical`,
  `src/features`. `index.html`, `manifest.json` and `sw.js` stay at the root.
- Keep `src/core/app.js`'s in-memory `state` and the synchronous `saveState()` contract; do not rewrite the controller.

## UI

- Keep the current UI unchanged: layout, wording, styles and behavior.
- No voice input: dictation and voice commands were removed on 2026-12-04 (inaccurate, and cloud speech sends audio
  off the device). Don't add them back without a new decision in `docs/plan.md`. Add new UI only where the task requires it,
  reusing existing markup patterns and CSS classes.
- No inline `<script>`, `<style>` or `on*=` handlers in HTML (the Content-Security-Policy blocks them).

## Patient data and privacy

- Escape all patient and user text before inserting it as HTML (use the existing `esc()` helpers). Prefer `textContent`.
- No network requests that send data off the device: no analytics, telemetry, remote logging, fonts or CDNs.
  The only allowed fetches are the app's own files.
- No real patient data (PHI) anywhere in the repo: code, tests, fixtures, comments, commit messages or PR text.
  Use obviously fictional patients.
- Do not add plaintext copies of patient data or log patient data to the console. Records stay encrypted, with a device
  key in `localStorage` instead of a passphrase (decision of 2026-12-18 in `docs/plan.md`); don't add a lock screen or
  passphrase back without a new decision there.

## Clinical content

- Calculator formulas, thresholds, doses and expected test values must cite a source in a comment
  (guideline, paper, or a named reference calculator).
- Never invent a clinical value. If you cannot verify it, leave a `TODO(clinical): needs source` and say so in the PR.

## Before opening a PR

- Run `pnpm test` and confirm all tests pass; report the result in the PR.
- Load the app with `pnpm dev`, click through the screens you touched with the console open, and fix any errors.
- If you added, moved or renamed an app file, update `index.html` (and `tests/index.html` if tests load it) and
  `APP_FILES` in `sw.js`, and bump `CACHE_VERSION`.
- Keep the change small and focused on one task. Note user-visible changes in `CHANGES.md`.
