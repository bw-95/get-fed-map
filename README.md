# Get Fed Food Map

An unofficial, fan-made map of the food spots featured on Get Fed: https://bw-95.github.io/get-fed-map/

It is a plain static website. No server, no database, no build step, no packages to install, no API keys.

## Using the map

- **Your spot**: tap **Find me**, pick an MRT station, or **press and hold** anywhere on the map (right-click on a computer). A normal tap just pans, so your spot won't move by accident.
- **Places with several spots**: spots in the same hawker centre, mall or block share one pin with a number on it. Tap it to pick a spot.
- **Map style**: the layers button under the zoom buttons switches between Streets, Colourful, OneMap (Singapore only), Satellite and Plain.
- **Share**: every spot has its own link (the **Share** button, or copy the address bar).

## How the spots stay up to date

The spots come from the [Get Fed master sheet](https://docs.google.com/spreadsheets/d/1JP69uMSU98lJYbotlLhP7LjVtJaqdaHYp83EknJGLPs/). Once a day a GitHub Action:

1. downloads every tab of the sheet,
2. looks up map coordinates for any new Singapore address (using OneMap, free, no key),
3. saves the result to `data/spots.json`, runs the tests, and republishes the site.

If the sheet is broken or suddenly much shorter, the sync stops and leaves the site as it was.

- **Sync right now**: repo → **Actions** → **Site** → **Run workflow**.
- **Overseas spots** (and anything OneMap can't find) can't be placed automatically. The sync run's summary lists them under "Need coordinates". Add them to `data/overrides.json`, keyed by the address exactly as the sheet has it:
  ```json
  { "23G, Jalan SS 22/23, Damansara Jaya, 47400 Petaling Jaya, Selangor, Malaysia": { "lat": 3.1269, "lng": 101.625 } }
  ```
  The same file fixes a pin that is in the wrong place.
- **Spots that aren't in the sheet** go in `data/extra-spots.json`.
- GitHub pauses scheduled Actions after 60 days with no activity in the repo, and emails you first. Re-enable it from the Actions tab.

## One-time setup

Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**. (This lets the daily sync publish by itself.)

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `assets/app.css`, `assets/app.js` | The page |
| `assets/dishes.js` | Matches words in a stall's name to a food icon ("laksa" → 🍜). Add a line to teach it a new dish, then run `node scripts/dish-photos.mjs` |
| `assets/img/logo.png` | Logo: header, default pin, app icons |
| `data/spots.json` | All spots. **Written by the sync; don't edit by hand** |
| `data/overrides.json`, `data/extra-spots.json` | Your manual fixes and additions |
| `data/dish-photos.json` | One example photo per dish type, with its author and licence |
| `scripts/` | The sync and photo scripts (plain Node 20+, no packages) |
| `tests/` | Checks run before every publish |
| `vendor/` | Leaflet, the map library (kept in the repo so the site doesn't rely on a CDN) |

Colours live at the top of `assets/app.css` (`--brand` and friends).

## Working on it

```sh
python3 -m http.server 8080      # then open http://localhost:8080
node --test                      # run the checks
node scripts/sync-sheet.mjs --check   # see what a sync would change, without changing anything
```

See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for licences and credits.
