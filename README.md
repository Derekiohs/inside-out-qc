# Inside Out QC

Job checklists with photo and video proof for **Inside Out Home Solutions** (Katy, TX).

- **Field lead** works each job from a step-by-step checklist on his phone. A step can't be checked off without its proof: a checkbox, a photo, a video, or a start and end video (flood tests, pressure tests). Every photo is time- and GPS-stamped.
- **Owner** tracks every job from anywhere: a live feed of photos and videos, red flags, and an end-of-day summary. There are no approvals and nobody waits on him. If something looks off, he taps Call or Text right on the photo.
- **Templates** for 20 job types (723 steps) are built in, from a drywall patch to new construction. Every job starts with tools and protecting the house and ends with clean-up and a walk-out. Change any of them in the app.

No build step, no npm, no server code. It is a web app you add to the phone's home screen.

---

## 1. Try it right now (local mode)

With `scripts/firebase-config.js` left empty, the app runs in **local mode**: everything stays on the one device. Good for trying it out, but the two brothers won't see each other's jobs.

Open `index.html` through any web server, for example:

```
python3 -m http.server 8000
```

then go to http://localhost:8000. The first time, the app asks you to create the **owner login** (email and password). The owner then adds the **field lead login** in Settings > Logins on this device. After that, the opening page is the logo and a login. In local mode these logins live on that one device.

## 2. Put it on GitHub Pages (free hosting)

1. On GitHub, create a new repository in your brother's account, for example `inside-out-qc`.
2. Upload these files (drag the folder onto the repo page, or `git push`).
3. Repo > **Settings > Pages** > Source: *Deploy from a branch*, Branch: `main`, folder `/ (root)` > Save.
4. After a minute the app is at `https://<his-username>.github.io/inside-out-qc/`.
5. On each phone, open that link in Safari (iPhone) or Chrome (Android) > Share / menu > **Add to Home Screen**.

## 3. Share jobs between both phones (Firebase)

Firebase keeps the jobs in sync and stores the photos and videos. Small companies usually stay inside Firebase's free allowance. Google now asks for the pay-as-you-go (Blaze) plan before turning on Cloud Storage for photos, so set a budget alert when you add a card.

1. Go to https://console.firebase.google.com > **Add project** (e.g. `inside-out-qc`).
2. **Build > Authentication** > Get started > **Email/Password** > Enable.
   Then **Users > Add user**: one for the owner, one for the field lead (real emails, a strong password each).
   Under Authentication > Settings > User actions, turn off **Enable create (sign-up)** so nobody else can make an account.
3. **Build > Firestore Database** > Create database (production mode, region `us-central` or nearest).
4. **Build > Storage** > Get started.
5. **Project settings** (gear) > Your apps > **Web** (`</>`) > register the app > copy the `firebaseConfig` values.
6. Paste them into `scripts/firebase-config.js`, and put the owner's email in `ownerEmails`.
7. Paste `firestore.rules` into **Firestore > Rules** and `storage.rules` into **Storage > Rules**, then **Publish** each. Only the owner email in `firestore.rules` can change templates or delete jobs; anyone with a login can use the app. Because sign-up is turned off, a login exists only if the owner adds it under Authentication > Users. To add a crew member later, just add them there.
8. **Authentication > Settings > Authorized domains** > add `<his-username>.github.io`.
9. Push the change to GitHub. Both phones now sign in with their email and password and see the same jobs live.

The Firebase web config is not a secret (it is in every web app that uses Firebase). The rules files are what keep the data private, so don't skip step 7.

## 4. How the app works

| | Field lead | Owner |
|---|---|---|
| Home | **Today**: one card per active job with the next step and a big button | **Feed**: end-of-day summary, then every photo, video and check-off |
| Proof | Taps the step, takes the photo or video in the app, adds the sub's name and a note | Taps a photo to see it full size, when it was taken, and the map pin |
| Problems | Adds punch-list items on the job | **Flags** tab: no proof by 11 am, skipped steps, old photo (maybe from the camera roll), overdue end video, behind schedule or past due |
| Templates | Uses them | Edits them |

**Calendar**
- *Owner > Calendar*: the month, with each job as a bar from its start date to its target finish (blue scheduled, red past its finish date, amber paused, green finished). Tap a day to see what's on it or start a new job that day. Tap a bar to open the job or reschedule it: a day earlier or later, new dates, or *Move* and then tap the new start day (the job keeps its length).
- Days with more jobs going than the limit in Settings (2 by default) get a red number and a warning at the top.
- *Week* view lists each day's jobs with "Day 3 of 5" and progress. The field lead's *Week* tab opens here (read-only).
- Jobs with no start date are listed under the calendar until they get one.

**Proof rules**
- *Photo / video*: taken with the camera from inside the app. If the file is more than 15 minutes old when it is attached, it is marked "may be from the camera roll" and shows in red flags.
- *Start + end video*: the end video can't be recorded until the wait time has passed (24 hours for a shower flood test). Meanwhile the app moves on to other steps, so nobody stands around.
- Photos are shrunk to about 1600 px before upload. Videos over 150 MB get a warning (short clips are better).
- No signal? Photos and videos save on the phone and upload when signal comes back. The top bar shows how many are waiting.

**Jobs with more than one kind of work** (a bath remodel and a patch & paint, say): pick every template that applies when creating the job. The tools, protection, clean-up and walk-out steps are combined so each shows once. You can also add another template's steps to a job later.

## 5. Changing the checklists

- **In the app** (easiest): Owner > Templates > tap one > change any step, proof type, tip or wait time > Save. *Reset to the original checklist* undoes app edits. Hidden templates can be restored at the bottom of the list. Edits affect **new** jobs only; jobs already created keep their own steps (add one-off steps with *+ Add a punch-list item*).
- **In the code**: `scripts/templates-data.js`. Each step is one line: `"P | What to do | Tip"` where the first letter is `C` (checkbox), `P` (photo), `V` (video) or `VV24` (start + end video, 24 hours apart). An edit made in the app wins over this file for that template.

The built-in steps follow common trade practice and manufacturer norms (for example 95% thinset coverage in showers, a 24-hour flood test, the kick-out flashing on roofs), but codes and products differ. The owner should read each template once and adjust it to how Inside Out does the work.

## 6. Files

| File | What it is |
|---|---|
| `index.html` | Page shell |
| `scripts/templates-data.js` | The built-in checklists |
| `scripts/templates-model.js` | Reads checklists, merges app edits, builds a job's steps |
| `scripts/jobs-model.js` | Proof rules, progress, feed, red flags, daily summary |
| `scripts/store.js` | Saving: local mode or Firebase, photo/video upload queue |
| `scripts/media.js` | Camera, photo shrinking, GPS |
| `scripts/ui-common.js` | Navigation, the job screen, the step sheet |
| `scripts/field-ui.js` | Field lead's Today screen |
| `scripts/owner-ui.js` | Feed, red flags, jobs list, new job, settings |
| `scripts/templates-ui.js` | Template list and editor |
| `scripts/calendar-model.js`, `scripts/calendar-ui.js` | Calendar: date math, month and week views |
| `scripts/app.js` | Start-up, sign-in, bottom bar |
| `firestore.rules`, `storage.rules` | Who can read and write (Firebase) |
| `tests/*.test.js` | `node tests/models.test.js` and `node tests/calendar.test.js` |

## 7. Coming next (v2 and later)

Homeowner progress view and sign-off, change orders signed in the app, punch-list walkthrough, review requests with before and after photos, assigning jobs to different crew members or subs, CRM and estimates.
