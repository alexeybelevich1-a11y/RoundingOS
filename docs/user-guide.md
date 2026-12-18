# RoundingOS user guide

How the app keeps and moves data. RoundingOS is a hobby research project for test data only:
see the notice and medical disclaimer in the [README](../README.md).

## First start
A fresh install opens straight to an **empty census**: there is no passphrase, no recovery words and no lock screen. ⋯ → **Add 14 test patients** loads the sample patients.

## No passphrase (since 2026-12-18)
- Records are still stored encrypted (AES-256-GCM), but with a random **device key** kept in this browser's
  `localStorage`, so the app unlocks itself. The key sits next to the data: anyone who can use this browser profile
  can open the census. That is the trade for a hobby project with test data only.
- A device set up with a passphrase before this change asks for it **once** (or the recovery words), then switches to
  a device key and never asks again.
- Clearing this site's data in the browser deletes the device key, and with it the census. Export a backup regularly.
- Backups (.rnos) still have their own passphrase, typed at export.

## Where data lives
- Only on the device, in the installed app's on-device database (IndexedDB, one encrypted record per patient; see
  `src/core/store.js`). Only ids, dates and counts are readable there. The first start after the update moves older data out of `localStorage` and deletes the
  old copy only after checking the move. The web address serves code only;
  nothing is uploaded. The app's Content-Security-Policy blocks network requests to any other address.
- **Discharged patients:** Actions → *Discharged: move to archive* takes a patient off the census (the census
  filter's *Archive* option still shows them, and *Return to census* brings them back). Archived patients are
  deleted from the device after 30 days, including from saved copies. Both times are in ⋯ → Settings & backup.
  "Discharge today" never archives or deletes anyone.
- **Saved copies:** the app keeps the last 7 copies of all data (daily, and before an import, a restore or clearing
  the census). ⋯ → Settings & backup → *Saved copies…* lists them; you can restore one (with Undo) or delete it.
- Each device keeps its own data. The app asks the browser to keep its storage (`navigator.storage.persist()`).
  On iPhone, use the installed app, not a Safari tab, or Safari may clear the data after 7 days unused.
- **No voice input.** RoundingOS has no dictation or voice commands, so no audio is recorded or sent anywhere.
  To fill in a new patient quickly, paste a summary into **Add patient → Paste a summary to fill the fields**.

## Backup and moving between devices
⋯ → **Settings & backup → Export encrypted (.rnos)**, then **Import backup…** on the other device.
Import shows a summary ("2 new, 5 updated, 1 kept local (newer)") and offers **Merge** (the newer copy of each
patient wins, and patients deleted on either device stay deleted) or **Replace everything**. Either one can be
undone from the toast; a copy of the data is kept before every import.
Moving from the old `localhost`/`file://` app works the same way: export there, import in the installed app.
Afterwards delete any old plain-text `data/` folder and `backup-*.json` files.

## If encryption can't open
If the encrypted database can't open on a browser (the app then shows "Not encrypted on this device"), it falls
back to plain browser storage: **use test data only** there.

## Quick exam
**Quick exam** beside the exam field opens the Physical Exam Quick-Builder: 8 systems, about 150 findings and
31 condition presets with search. `physical-exam-builder.html` is a standalone preview of it.
