// Checks the files the live site is made of. Run with: node --test
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { DISHES, dishOf } from "../assets/dishes.js";

const root = new URL("../", import.meta.url);
const read = p => readFile(new URL(p, root), "utf8");
const json = async p => JSON.parse(await read(p));

test("every spot is complete and safe to publish", async () => {
  const { spots, updated } = await json("data/spots.json");
  assert.match(updated, /^\d{4}-\d\d-\d\d$/);
  assert.ok(spots.length > 300, "suspiciously few spots");
  assert.equal(new Set(spots.map(s => s.id)).size, spots.length, "ids must be unique");
  for (const s of spots) {
    assert.ok(s.id && s.name && s.season, `incomplete spot: ${JSON.stringify(s).slice(0, 80)}`);
    for (const f of ["video", "ig"]) assert.match(s[f], /^(https?:\/\/\S+)?$/, `${s.name}: bad ${f} link`);
    if (s.lat == null) { assert.equal(s.lng, null); continue; }
    // Singapore and its neighbours; catches swapped or mistyped coordinates.
    assert.ok(s.lat > -11 && s.lat < 46 && s.lng > 92 && s.lng < 146, `${s.name}: coordinates ${s.lat},${s.lng} are outside the region`);
    assert.ok(["exact", "approx"].includes(s.geo), `${s.name}: geo`);
  }
});

test("the other data files have the shape the page expects", async () => {
  const { areas, region } = await json("data/basemap.json");
  assert.ok(areas.features.length > 10 && region.features.length > 0);
  for (const [name, lat, lng] of await json("data/mrt.json")) assert.ok(typeof name === "string" && lat > 1.2 && lat < 1.5 && lng > 103.6 && lng < 104.1, name);
  for (const [term, p] of Object.entries(await json("data/dish-photos.json"))) {
    assert.match(p.src, /^https:\/\/(upload|thumb)\.wikimedia\.org\/[^?]+$/, term);
    assert.match(p.page, /^https:\/\//, term);
    assert.ok(p.licence, `${term}: photo needs a licence for its credit`);
  }
});

test("dish icons: sample names land on the right dish", () => {
  const is = (name, label, cuisine = "Local") => assert.equal(dishOf(name, cuisine).label, label, name);
  is("928 Yishun Laksa", "Laksa");
  is("Nan Xiang Chicken Rice", "Chicken rice");
  is("Burgerlabo", "Burger", "Western");
  is("Swee Guan Hokkien Mee", "Hokkien mee");
  is("8889 Ji Gong Bao (8889 Chicken Hotpot)", "Hotpot");
  is("Jo Ju Bang", "Korean", "Korean");
  is("Paradox Singapore", "Other");
  assert.equal(dishOf("Paradox Singapore", "Local").e, null);
  for (const [re, emoji, label, wiki] of DISHES) assert.ok(re instanceof RegExp && emoji && label && wiki);
});

test("the page only loads files that exist, all from this site", async () => {
  const html = await read("index.html");
  const refs = [...html.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)="([^"]+)"/g)].map(m => m[1]);
  assert.ok(refs.length > 8);
  for (const ref of refs) {
    if (/^https:\/\/bw-95\.github\.io\//.test(ref)) continue; // canonical link
    assert.doesNotMatch(ref, /^(https?:)?\/\//, `${ref} is loaded from another site`);
    await access(new URL(ref, root));
  }
  assert.doesNotMatch(html, /\son\w+="|<script(?![^>]*\bsrc=)/, "no inline scripts (the security policy blocks them)");
  assert.doesNotMatch(html, /\sstyle="/, "no inline styles (the security policy blocks them)");
  const manifest = await json("site.webmanifest");
  for (const i of manifest.icons) await access(new URL(i.src, root));
  await access(new URL("assets/img/og.png", root));
});
