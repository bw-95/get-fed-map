#!/usr/bin/env node
// Rebuilds data/spots.json from the Get Fed master Google Sheet.
//
//   node scripts/sync-sheet.mjs           fetch, geocode new addresses, write data/spots.json if anything changed
//   node scripts/sync-sheet.mjs --check   same, but write nothing (exit code 0; prints what would change)
//   node scripts/sync-sheet.mjs --force   skip the "sheet shrank a lot" safety check
//
// No dependencies: needs only Node 20+ (built-in fetch). No API keys.
// - Sheet tabs are read through Google's public CSV endpoint (the sheet must stay "anyone with the link can view").
// - Coordinates are reused from the previous data/spots.json. Only new or changed Singapore addresses are looked up,
//   with OneMap (the Singapore Land Authority's free search). Overseas addresses need an entry in data/overrides.json.
import { readFile, writeFile, appendFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseCsv } from "./lib/csv.mjs";
import { clean, nil, safeUrl, seasonOf, mapHeader, rowsToSpots, assignIds, addrKey, dedupe } from "./lib/normalise.mjs";

const SHEET_ID = "1JP69uMSU98lJYbotlLhP7LjVtJaqdaHYp83EknJGLPs";
const SHEET = `https://docs.google.com/spreadsheets/d/${SHEET_ID}`;
// Tabs that are hidden in the sheet don't show up in the tab list, so they are asked for by name.
const HIDDEN_TABS = ["Shorts"];
// Used only if the tab list can't be read from the sheet's web page.
const KNOWN_TABS = [
  { name: "Get Fed S3 2026", gid: "1916286314" }, { name: "Get Fed Travels", gid: "1812438890" },
  { name: "Get Fed S2 2025", gid: "342137840" }, { name: "Get Fed S1 2024", gid: "283199309" },
  { name: "Get Fed S1 2023", gid: "0" },
];
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = ROOT + "data/spots.json", EXTRA = ROOT + "data/extra-spots.json", OVERRIDES = ROOT + "data/overrides.json";
const args = new Set(process.argv.slice(2));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const readJson = async (p, fallback) => { try { return JSON.parse(await readFile(p, "utf8")); } catch (e) { if (e.code === "ENOENT") return fallback; throw e; } };

async function get(url, as = "text") {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": "food-map-sheet-sync/1.0" }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === "json" ? await res.json() : await res.text();
    } catch (e) {
      if (attempt >= 4) throw new Error(`${url.slice(0, 90)}… failed: ${e.message}`);
      await sleep(1500 * attempt);
    }
  }
}

async function listTabs() {
  try {
    const html = await get(`${SHEET}/htmlview`);
    const tabs = [...html.matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)", pageUrl: "[^"]*?gid=(\d+)/g)].map(m => ({ name: JSON.parse(`"${m[1]}"`), gid: m[2] }));
    if (tabs.length) return tabs;
    console.warn("! Couldn't read the tab list from the sheet page; using the built-in list.");
  } catch (e) { console.warn(`! ${e.message}; using the built-in tab list.`); }
  return KNOWN_TABS;
}
const tabCsv = t => get(`${SHEET}/gviz/tq?tqx=out:csv&headers=1&` + (t.gid != null ? `gid=${t.gid}` : `sheet=${encodeURIComponent(t.name)}`));

async function geocodeSG(address) {
  const ask = async q => {
    const j = await get(`https://www.onemap.gov.sg/api/common/elastic/search?searchVal=${encodeURIComponent(q)}&returnGeom=Y&getAddrDetails=Y&pageNum=1`, "json");
    const r = j.results && j.results[0];
    return r ? { lat: +(+r.LATITUDE).toFixed(5), lng: +(+r.LONGITUDE).toFixed(5) } : null;
  };
  const postal = (address.match(/\b(\d{6})\b(?!.*\b\d{6}\b)/) || [])[1];
  if (postal) { const hit = await ask(postal); if (hit) return { ...hit, geo: "exact" }; }
  // No (valid) postal code: try the street part, without the unit number or "Singapore".
  const street = address.replace(/#\s?[\w-]+(?:\/\w+)*/g, " ").replace(/\bSingapore\b.*$/i, " ").split(",")[0].trim();
  if (street.length > 5) { const hit = await ask(street); if (hit) return { ...hit, geo: "approx" }; }
  return null;
}

// ---------------------------------------------------------------- main
const previous = await readJson(OUT, { spots: [] });
const extras = await readJson(EXTRA, []);
const overrides = await readJson(OVERRIDES, {});

const tabs = [...(await listTabs()), ...HIDDEN_TABS.map(name => ({ name }))];
const csvs = [];
for (const t of tabs) { csvs.push(await tabCsv(t)); await sleep(300); }

let spots = [];
const carried = [];
tabs.forEach((t, i) => {
  const season = seasonOf(t.name);
  // Asking for a tab name that doesn't exist returns the first tab instead: treat that as "tab is gone" and keep what we had.
  if (t.gid == null && csvs.slice(0, i).includes(csvs[i])) {
    const old = previous.spots.filter(s => s.season === season);
    console.warn(`! Hidden tab "${t.name}" not found; keeping the ${old.length} "${season}" spots already on the site.`);
    spots.push(...old); carried.push(season); return;
  }
  const rows = parseCsv(csvs[i]);
  const cols = mapHeader(rows[0] || []);
  if (cols.name == null || cols.address == null) throw new Error(`Tab "${t.name}" has no Name/Address column. The sheet layout changed; not touching the site.`);
  const got = rowsToSpots(rows.slice(1), cols, season);
  console.log(`${t.name.padEnd(18)} ${String(got.length).padStart(4)} spots`);
  spots.push(...got);
});
const fromSheet = spots.length;
spots.push(...extras.map(e => ({ episode: "", category: "", halal: "NO", hours: "", promo: "", ig: "", video: "", country: "", ...e })));
spots = dedupe(spots);

if (!args.has("--force") && previous.spots.length && spots.length < previous.spots.length * 0.9)
  throw new Error(`The sheet now gives ${spots.length} spots but the site has ${previous.spots.length}. That looks like a broken sheet, so nothing was changed. Re-run with --force if it is intended.`);

// Coordinates: manual override > extra-spots.json > previous run (same address) > OneMap lookup.
const known = new Map(previous.spots.filter(s => s.lat != null).map(s => [addrKey(s.address), s]));
const fresh = [], unplaced = [];
for (const s of spots) {
  const o = overrides[s.name + " | " + s.address] || overrides[s.address];
  if (o) { Object.assign(s, { lat: o.lat ?? null, lng: o.lng ?? null, geo: o.lat != null ? (o.geo || "exact") : "" }); continue; }
  if (s.lat != null) { s.geo = s.geo || "exact"; continue; }
  const k = known.get(addrKey(s.address));
  if (k) { Object.assign(s, { lat: k.lat, lng: k.lng, geo: k.geo }); continue; }
  const overseas = s.country || /malaysia|johor|kuala lumpur|thailand|indonesia|vietnam|japan|korea|taiwan|hong kong/i.test(s.address);
  const noAddress = !/\d/.test(s.address) || /deliver|click here|online/i.test(s.address);
  let hit = null;
  if (!overseas && !noAddress) { try { hit = await geocodeSG(s.address); await sleep(250); } catch (e) { console.warn(`! Lookup failed for ${s.name}: ${e.message}`); } }
  Object.assign(s, hit || { lat: null, lng: null, geo: "" });
  if (hit) { fresh.push(s); known.set(addrKey(s.address), s); }
  else if (!noAddress) unplaced.push(s);
}
assignIds(spots, previous.spots);

const FIELDS = ["id", "season", "episode", "name", "category", "halal", "address", "hours", "promo", "ig", "video", "country", "lat", "lng", "geo"];
const tidy = s => Object.fromEntries(FIELDS.map(f => [f, f === "ig" || f === "video" ? safeUrl(s[f]) : s[f] ?? (f === "lat" || f === "lng" ? null : "")]));
const out = spots.map(tidy);
const sig = list => JSON.stringify(list);
const changed = sig(out) !== sig(previous.spots);

const before = new Map(previous.spots.map(s => [s.id, s])), after = new Map(out.map(s => [s.id, s]));
const added = out.filter(s => !before.has(s.id)), removed = previous.spots.filter(s => !after.has(s.id));
const edited = out.filter(s => before.has(s.id) && sig(s) !== sig(before.get(s.id)));
const lines = [
  `**${out.length} spots** (${fromSheet} from the sheet, ${extras.length} from data/extra-spots.json${carried.length ? `, ${carried.join(", ")} carried over` : ""}).`,
  changed ? `Added ${added.length}, removed ${removed.length}, edited ${edited.length}.` : "No changes.",
  ...added.map(s => `- ➕ ${s.name} (${s.season})${s.lat == null ? " — not on the map yet" : s.geo === "approx" ? " — pin is approximate" : ""}`),
  ...removed.map(s => `- ➖ ${s.name} (${s.season})`),
  ...(unplaced.length ? ["", "**Need coordinates** (add them to `data/overrides.json`, see README):", ...unplaced.map(s => `- ${s.name} — ${s.address}`)] : []),
];
console.log("\n" + lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, "## Sheet sync\n\n" + lines.join("\n") + "\n");

if (changed && !args.has("--check")) {
  const body = { updated: new Date().toISOString().slice(0, 10), source: `${SHEET}/`, spots: out };
  // One spot per line keeps the git history readable.
  await writeFile(OUT, `{"updated":${JSON.stringify(body.updated)},"source":${JSON.stringify(body.source)},"spots":[\n${out.map(s => JSON.stringify(s)).join(",\n")}\n]}\n`);
  console.log(`\nWrote data/spots.json`);
}
