#!/usr/bin/env node
// Looks up one example photo per dish type on Wikipedia and saves it, with its author and licence,
// to data/dish-photos.json. The site reads that file, so visitors never call Wikipedia's API.
//
//   node scripts/dish-photos.mjs          look up dish types that have no photo yet
//   node scripts/dish-photos.mjs --all    look every dish type up again
//
// Run it after adding a dish to assets/dishes.js. No dependencies; needs Node 20+.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { DISHES, CUISINE_ICON } from "../assets/dishes.js";

const OUT = fileURLToPath(new URL("../data/dish-photos.json", import.meta.url));
const API = "https://en.wikipedia.org/w/api.php?format=json&formatversion=2&";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const text = html => String(html ?? "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();

async function api(query) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(API + query, { headers: { "user-agent": "food-map-dish-photos/1.0" }, signal: AbortSignal.timeout(30000) });
      return JSON.parse(await res.text());
    } catch (e) {
      if (attempt >= 5) throw new Error("Wikipedia is not answering (it may be throttling). Try again later. " + e.message);
      await sleep(20000 * attempt); // Wikipedia throttles bursts: back off properly
    }
  }
}
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
// Follows Wikipedia's "normalised" and "redirected" notes from the title we asked for to the page we got.
const resolver = q => { const hop = new Map([...(q.normalized ?? []), ...(q.redirects ?? [])].map(x => [x.from, x.to])); return t => { for (let i = 0; i < 5 && hop.has(t); i++) t = hop.get(t); return t; }; };

const terms = [...new Set([...DISHES.map(d => d[3]), ...Object.values(CUISINE_ICON).map(c => c[2])])];
let photos = {};
try { photos = JSON.parse(await readFile(OUT, "utf8")); } catch { /* first run */ }
if (process.argv.includes("--all")) photos = {};
const todo = terms.filter(t => !photos[t]);

// 1. Each term is an article title (or redirects to one): ask for the articles' lead images, 50 at a time.
const lead = new Map(); // term -> { article, file }
for (const group of chunks(todo, 50)) {
  const { query: q = {} } = await api("action=query&redirects=1&prop=pageimages&piprop=name&pilimit=50&titles=" + encodeURIComponent(group.join("|")));
  const to = resolver(q), pages = new Map((q.pages ?? []).map(p => [p.title, p]));
  for (const t of group) { const p = pages.get(to(t)); if (p?.pageimage) lead.set(t, { article: p.title, file: "File:" + p.pageimage.replace(/_/g, " ") }); }
}
// ...and for anything that isn't an exact title, take the top search hit.
for (const t of todo.filter(t => !lead.has(t))) {
  const { query: q = {} } = await api("action=query&generator=search&gsrlimit=1&prop=pageimages&piprop=name&gsrsearch=" + encodeURIComponent(t));
  const p = q.pages?.[0];
  if (p?.pageimage) lead.set(t, { article: p.title, file: "File:" + p.pageimage.replace(/_/g, " ") });
  else console.log(`MISS ${t} -> ${p?.title ?? "no article"}`);
}
// 2. Each image's address, author and licence, 50 at a time.
const files = new Map();
for (const group of chunks([...new Set([...lead.values()].map(l => l.file))], 50)) {
  const { query: q = {} } = await api("action=query&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=640&titles=" + encodeURIComponent(group.join("|")));
  const to = resolver(q), pages = new Map((q.pages ?? []).map(p => [p.title, p]));
  for (const f of group) files.set(f, pages.get(to(f))?.imageinfo?.[0]);
}
for (const [term, { article, file }] of lead) {
  const ii = files.get(file), meta = ii?.extmetadata ?? {}, licence = text(meta.LicenseShortName?.value);
  if (!ii?.thumburl || !licence) { console.log(`MISS ${term} -> ${article} (no usable image)`); continue; }
  photos[term] = { src: ii.thumburl.split("?")[0], page: ii.descriptionurl, article, author: text(meta.Artist?.value).replace(/^No machine-readable author provided\.\s*(.+?) assumed.*$/, "$1").slice(0, 60), licence };
  console.log(`ok   ${term.padEnd(26)} -> ${article} | ${photos[term].author} | ${licence}`);
}
for (const k of Object.keys(photos)) if (!terms.includes(k)) delete photos[k];
await writeFile(OUT, JSON.stringify(Object.fromEntries(Object.entries(photos).sort(([a], [b]) => a.localeCompare(b))), null, 1) + "\n");
console.log(`\n${Object.keys(photos).length} of ${terms.length} dish types have a photo.`);
