# Inside Out QC: rules for AI bots

Goal: make small changes without reading the whole app. Read `README.md` section 4 once for how it works.

## Reading rules

1. No build step. `index.html` is a short shell; each feature is one classic script in `scripts/`, sharing globals (`IO`, `IOStore`, `IOJobs`, `IOTemplates`).
2. Find the feature in the table below and open only the files in its row.
3. Search first (`grep -n "name" scripts`), then read about 100 lines around the match.
4. `scripts/templates-data.js` is long (checklist text). Don't read it unless the task is about default checklist wording.
5. If you think you need more than 3 files, stop and tell the owner which files and why.

## Is it a data change or a code change?

- **Checklist wording, steps, proof types, tips**: the owner can do this in the app (Templates). For a default change for every new install, edit `scripts/templates-data.js` (format at the top of that file).
- **Jobs, photos, names, phone numbers**: data in Firebase, not in this repo. Don't edit code for these.
- **Code** (new screen, button, rule, bug): use the table.

## Where things are

| Feature | Open these |
|---|---|
| Checklist format, merging templates into a job | `scripts/templates-model.js` |
| Proof rules (photo, video, start + end video), progress, next step | `scripts/jobs-model.js` (`applyProof`, `pairStage`, `nextSteps`) |
| Red flags and their thresholds | `scripts/jobs-model.js` (`flags`, constants at the top) |
| End-of-day summary | `scripts/jobs-model.js` (`daySummary`), shown in `scripts/owner-ui.js` (`IO.views.feed`) |
| Field lead's Today screen | `scripts/field-ui.js` |
| Job screen, step sheet, taking a photo | `scripts/ui-common.js` (`IO.views.job`, `IO.openStep`, `IO.actions.capture`) |
| Owner feed, flags, jobs list, new job form, settings | `scripts/owner-ui.js` |
| Template editor | `scripts/templates-ui.js` |
| Calendar (month and week views, moving jobs) | `scripts/calendar-ui.js`, date math and bar layout in `scripts/calendar-model.js` |
| Saving, Firebase, upload queue | `scripts/store.js` |
| Camera, photo size, GPS | `scripts/media.js` |
| Bottom bar, sign-in, tap handling | `scripts/app.js` |
| Colors and layout | `styles/app.css` |
| Who can read/write | `firestore.rules`, `storage.rules` |

## Rules

- Taps use `data-action="name"` and are handled by `IO.actions[name]`. Add new actions next to the screen they belong to.
- Screens are `IO.views[name] = { title, render(params), after?(el, params), form?, nav? }`. Set `form: true` on screens with text inputs so live updates don't wipe what someone is typing.
- No approvals. The owner tracks; nothing in the app should make the crew wait on him.
- A new job field must be added in the form (`owner-ui.js`, `IO.views.jobForm` and `save-job`). Nothing else to update; Firestore rules don't list fields.
- Add a new feature as its own file in `scripts/`, loaded with a `<script src>` in `index.html`, and add it to the `SHELL` list in `sw.js`.
- After changing any file, bump `?v=` on its `<script>`/`<link>` in `index.html` and `CACHE` in `sw.js`, or phones keep the old copy.

## Before you finish

- Run `node tests/models.test.js` if you touched `templates-data.js`, `templates-model.js` or `jobs-model.js`, and `node tests/calendar.test.js` for `calendar-model.js`.
- Don't push to `main`, deploy, or publish rules unless the owner says yes to that exact step. GitHub Pages serves `main`, so a push there goes live.
- Never commit passwords or customer details.
- Report in 5 lines or less: what changed, which files, test result.
