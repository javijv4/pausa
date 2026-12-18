# Pausa

A private web app for logging cravings: what you want, how strong it is, and a few sentences about what's going on. It records the date and time, shows trends on the home screen, and has small distractions (a breathing exercise for now).

**Live at https://javijv4.github.io/pausa/**. Pushing to `main` redeploys automatically through GitHub Pages.

Your data is stored **only on your phone** (in the browser's IndexedDB). There's no server and no account.

## Files

| File | What it does |
|---|---|
| `index.html` | All screens |
| `styles.css` | Look and feel (light and dark mode) |
| `app.js` | Storage, logging flow, trends, history, export/import |
| `games/breathing.js` | Breathing game; copy this pattern to add more games |
| `games/pathways.js` | Pathways puzzle: connect matching dots, fill every square |
| `games/pathways-puzzles.js` | The puzzles (generated, each with exactly one solution) |
| `tools/make_pathways.py` | Generates more Pathways puzzles |
| `sw.js` | Makes it work offline |
| `manifest.webmanifest`, `icons/` | Lets Android install it as an app |

## Try it on your computer

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765.

## Put it on your Android phone

The app has to be served over **https** to install. Two free options:

**Option A: Netlify Drop (no account setup, ~2 minutes)**
1. Go to https://app.netlify.com/drop
2. Drag this whole folder onto the page
3. Open the URL it gives you on your phone in Chrome

**Option B: GitHub Pages**
1. Create a GitHub repository and upload these files
2. Repository → Settings → Pages → deploy from the `main` branch
3. Open `https://<your-username>.github.io/<repo-name>/` on your phone in Chrome

**Then install it:** in Chrome on your phone, tap ⋮ → **Add to Home screen** (or **Install app**). It opens full-screen like a normal app and works offline.

## Backups

Settings (⋯ on the home screen) → **Export backup** saves a `.json` file to Downloads. If you clear Chrome's data or switch phones, use **Import backup** to restore it.

## Updating the app

After you change any file, bump `VERSION` in `sw.js` (for example `pausa-v5`) and redeploy. The phone picks up the new version the next time you open the app after that (it may take two opens).

## Adding a game

1. Create `games/yourgame.js` that pushes `{ id, name, description, start(stage, { exit }) }` onto `window.CravingGames`. `start` draws into `stage` and returns a cleanup function.
2. Add `<script src="games/yourgame.js"></script>` in `index.html` before `app.js`.
3. Add the file to `ASSETS` in `sw.js`.

## More Pathways puzzles

```bash
python3 tools/make_pathways.py 80 > games/pathways-puzzles.js
```

The number is puzzles per board size. 8×8 is the slowest, about 3 seconds per puzzle. Bump `VERSION` in `sw.js` afterwards.
