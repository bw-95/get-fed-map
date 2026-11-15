// Turns raw sheet rows into the tidy spot records the site uses. Pure functions, covered by tests/.

export const clean = s => String(s ?? "").replace(/\s+/g, " ").trim();
// The sheet writes "NIL" for "nothing".
export const nil = s => (/^(nil|n\/a|na|-|–|none)$/i.test(clean(s)) ? "" : clean(s));
// The sheet is edited by other people, so only plain web links are ever published.
export const safeUrl = s => { try { const u = new URL(clean(s)); return u.protocol === "https:" || u.protocol === "http:" ? u.href : ""; } catch { return ""; } };
export const seasonOf = tabName => clean(tabName).replace(/^get\s*fed\s*/i, "") || clean(tabName);
export const addrKey = a => clean(a).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const slug = s => clean(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/['’`]/g, "")
  .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");

// Column positions by header label. The episode header has been overwritten before, so it's "whatever sits left of Name".
export function mapHeader(header) {
  const h = header.map(x => clean(x).toLowerCase());
  const find = (...names) => { const i = h.findIndex(x => names.some(n => x === n || x.startsWith(n))); return i < 0 ? null : i; };
  const name = find("name");
  return {
    name, episode: name > 0 ? name - 1 : null, country: find("country"), category: find("category"), halal: find("halal"),
    address: find("address"), hours: find("opening hours", "hours"), promo: find("promo"), ig: find("instagram"), video: find("video"),
  };
}

export function rowsToSpots(rows, cols, season) {
  const at = (r, c) => (c == null ? "" : r[c] ?? "");
  const spots = [];
  let episode = "", video = "", country = "";
  for (const r of rows) {
    if (!r.some(c => clean(c))) continue;
    // Episode, video link and country are written once per episode (merged cells), so they carry down.
    if (clean(at(r, cols.episode))) { episode = clean(at(r, cols.episode)); video = ""; }
    if (nil(at(r, cols.video))) video = safeUrl(nil(at(r, cols.video)));
    if (cols.country != null && clean(at(r, cols.country))) country = clean(at(r, cols.country));
    const name = clean(at(r, cols.name));
    if (!name) continue;
    spots.push({
      season, episode, name,
      category: String(at(r, cols.category)).split(/\n/).map(clean).filter(Boolean).join("\n"),
      halal: clean(at(r, cols.halal)).toUpperCase(),
      address: clean(at(r, cols.address)), hours: nil(at(r, cols.hours)), promo: nil(at(r, cols.promo)),
      ig: safeUrl(nil(at(r, cols.ig))), video, country: cols.country != null ? country : "",
    });
  }
  return spots;
}

// The same stall entered twice under the same episode is a copy-paste slip; keep one.
export function dedupe(spots) {
  const seen = new Set();
  return spots.filter(s => { const k = [s.season, s.episode, s.name.toLowerCase(), addrKey(s.address)].join("|"); return seen.has(k) ? false : (seen.add(k), true); });
}

// Stable, readable ids for share links. A spot keeps the id it already has; new ones get the name, made unique.
export function assignIds(spots, previous = []) {
  const key = s => [s.season, s.episode, s.name.toLowerCase(), addrKey(s.address)].join("|");
  const old = new Map(previous.filter(s => s.id).map(s => [key(s), s.id]));
  const used = new Set();
  const pending = [];
  for (const s of spots) { const id = old.get(key(s)); if (id && !used.has(id)) { s.id = id; used.add(id); } else pending.push(s); }
  for (const s of pending) {
    const base = slug(s.name) || "spot";
    let id = base;
    if (used.has(id)) id = `${base}-${slug(s.season)}`;
    for (let n = 2; used.has(id); n++) id = `${base}-${slug(s.season)}-${n}`;
    s.id = id; used.add(id);
  }
  return spots;
}
