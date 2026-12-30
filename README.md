# Breath Table Trainer

An offline, mobile-first web app for static apnea training with CO₂ and O₂ tables.
Plain HTML, CSS and JavaScript. No dependencies, no build step, no backend: all data
stays in your browser's `localStorage`.

## ⚠️ Safety

- Do these tables **on land only**, sitting or lying down. Never in water, in a bath,
  or while driving.
- Never hold your breath underwater without a trained buddy watching.
- Do not hyperventilate before holds.
- Stop if you feel dizzy or tingly, or if you see tunnel vision.

This app is not medical advice. If you are pregnant, or have a heart, lung, blood
pressure or seizure condition, talk to a doctor before training.

## Run it locally

You need [Node.js](https://nodejs.org) 20 or newer. There is nothing to install.

```powershell
cd breath-table-trainer
```

```powershell
npm start
```

Open <http://localhost:8321>. Opening `index.html` directly from disk does not work,
because browsers block JavaScript modules and service workers on `file://` pages.

Any other static server also works, for example `python -m http.server 8321`.

**On your phone:** installing and offline use need HTTPS, so deploy it (below).
`node scripts/serve.js --host 0.0.0.0` lets a phone on the same Wi-Fi look at it via
your computer's IP address, but without offline mode or screen wake lock. It also
exposes these files to everyone on that network.

## Test

```powershell
npm test
```

Print the default tables for any PB:

```powershell
npm run tables -- 0:47 2:00
```

## Deploy for free

Both options give you an HTTPS address. All paths are relative, so the app also works
in a sub-folder such as `https://you.github.io/breath-table-trainer/`.

### GitHub Pages

1. Create a new repository on GitHub, for example `breath-table-trainer`. On a free
   account Pages needs the repository to be **public**.
2. From this folder, run (replace `YOUR-USERNAME`):

   ```powershell
   git init -b main
   git add .
   git commit -m "Breath Table Trainer"
   git remote add origin https://github.com/YOUR-USERNAME/breath-table-trainer.git
   git push -u origin main
   ```

3. In the repository: **Settings → Pages → Build and deployment**. Choose
   **Deploy from a branch**, branch `main`, folder `/ (root)`, and save.
4. After a minute or two, open
   `https://YOUR-USERNAME.github.io/breath-table-trainer/`.

### Netlify

1. Sign in at [netlify.com](https://www.netlify.com) (free).
2. Open <https://app.netlify.com/drop> and drag this whole folder onto the page.
3. Open the address Netlify gives you. To update, drag the folder onto the site's
   **Deploys** tab.

No build command is needed. If you connect a Git repository instead, leave the build
command empty and set the publish directory to the folder containing `index.html`.

## Install on your phone

- **iPhone (Safari):** open the address, tap **Share → Add to Home Screen**.
- **Android (Chrome):** open the address, tap **⋮ → Install app** (or
  **Add to Home screen**).

Open the installed app once while online; after that it works offline. Use the app
from the home screen consistently: on iPhone it keeps its data separately from Safari.

## Releasing an update

The service worker serves the cached copy. After changing any file, **increase
`VERSION` in [sw.js](sw.js)** and deploy. Phones download the new version in the
background and switch to it after the app has been fully closed and reopened. Your
saved data is not affected. A new file in `js/`, `css/` or `icons/` must also be added
to the list in `sw.js` (`npm test` checks this).

## How the tables are made

All times come from your PB, in whole seconds.

| | CO₂ table | O₂ table |
|---|---|---|
| Rounds | 8 | 8 |
| Hold | 50% of PB, every round | evenly from 40% to 80% of PB |
| Before the first hold | 0:15 countdown | 0:15 countdown |
| Rest between holds | 1:45, dropping 0:15 per round, minimum 0:15 | 2:00 every round |

- Percentages are rounded to the nearest second (50% of 0:47 = 23.5 s → 0:24).
- A table hold can never be longer than the PB, whatever is typed into settings or
  imported from a file. Only the max test is open-ended.
- Tables start with a 15-second countdown, not a breathe-up: settle your breathing
  before you press Start. The max test keeps its 2-minute guided breathe-up (4 s in,
  8 s out).
- After each hold there are 3 recovery breaths (quick inhale, brief hold, exhale),
  13.5 s in total, counted as part of the next rest.

## Behaviour worth knowing

- **Pause during a hold ends the hold** and logs the real time. A breath hold cannot
  be frozen and resumed.
- Leaving the app or locking the screen pauses a table session (ending any hold). A
  max test hold keeps timing and the result is flagged so you can check it.
- Resuming a rest always leaves at least 10 seconds before the next hold.
- Sessions are saved after every hold. Only **completed** sessions appear on the
  calendar, and only completed CO₂ and O₂ sessions count towards the weekly target
  (CO₂ ×2 and O₂ ×1, weeks start on Monday).
- The PB retest reminder appears 14 days after your PB was last set or tested.
- The max test has no halfway beep, as it has no planned length.

## Phone limitations

| Feature | Note |
|---|---|
| Vibration | Not supported by iPhone browsers. Works on most Android phones. |
| Sound on iPhone | Turn off silent mode and turn up the media volume. Use **Settings → Test cues**. |
| Voice | Uses the phone's built-in speech voices (Web Speech API). Can be switched off. |
| Keep screen awake | Uses the Wake Lock API. Installed iPhone apps need iOS 18.4 or later; otherwise set auto-lock to Never while training. Low-power modes may refuse it. |

## Your data

Saved in `localStorage` on this device only. Clearing site data or removing the app
may delete it, so use **History → Export data** now and then. **Import data** replaces
everything on the device with the backup (you still confirm the safety screen on a new
device).

## Project layout

```
index.html            App shell
css/styles.css        Theme and layout
js/tables.js          Table generation (pure, tested)
js/engine.js          Session timing, phases and breathing pacer (pure, tested)
js/stats.js           Dates, streaks, formatting (pure, tested)
js/storage.js         Validation, saving, backup (tested)
js/session.js         Live session and result screens
js/app.js             Routing, safety, home, previews
js/history.js         Chart, calendar, log, export/import
js/settings.js        Settings screen
js/cues.js            Voice, beeps, vibration, wake lock
js/record.js          Session table and rating, shared by result and history
js/store.js, ui.js    Shared app state and small DOM helpers
sw.js                 Offline cache
scripts/              Local server, icon generator, table printer
tests/                Unit tests (node --test)
```
