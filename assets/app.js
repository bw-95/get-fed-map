// Get Fed Food Map. Plain browser JavaScript (an ES module), no build step.
// Data comes from data/*.json; data/spots.json is rebuilt from the Google Sheet by scripts/sync-sheet.mjs.
import { dishOf } from "./dishes.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Spot data is typed by other people in a shared sheet, so only plain web links ever become clickable.
const safeUrl = u => (/^https?:\/\/[^\s"'<>]+$/i.test(String(u ?? "")) ? String(u) : "");
const EXT = 'target="_blank" rel="noopener noreferrer"';
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const dark = () => darkQuery.matches;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: just don't remember */ } },
};

// ---------------------------------------------------------------- load
function fatal(msg) {
  $("list").innerHTML = `<div class="empty" role="alert"><b>${esc(msg)}</b><br>Check your connection and try again.<br><button class="btn" type="button" id="retry">Reload</button></div>`;
  $("retry").onclick = () => location.reload();
}
async function getJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}
let SHEET, DATA, AREAS, REGION, MRT, PHOTOS;
try {
  if (!window.L || !L.markerClusterGroup) throw new Error("map library missing");
  const [spots, basemap, mrt] = await Promise.all([getJson("data/spots.json"), getJson("data/basemap.json"), getJson("data/mrt.json")]);
  SHEET = spots; DATA = spots.spots; AREAS = basemap.areas; REGION = basemap.region; MRT = mrt;
  // Example dish photos (from Wikipedia, see scripts/dish-photos.mjs) are a nice-to-have: carry on without them.
  PHOTOS = await getJson("data/dish-photos.json").catch(() => ({}));
} catch (e) {
  fatal("Couldn't load the food map.");
  throw e;
}

// ---------------------------------------------------------------- data
const isHalal = r => /YES|MUSLIM/.test(r.halal) || /halal|muslim/i.test(r.category);
const catOf = r => (r.category || "Other").split("\n")[0].replace(/^Viet$/, "Vietnamese").trim() || "Other";
// r.i is the row number used inside the page; r.id is the stable name used in share links.
DATA.forEach((r, i) => { r.i = i; r.cat = catOf(r); r.isHalal = isHalal(r); r.dish = dishOf(r.name, r.cat); });
const BY_ID = new Map(DATA.map(r => [r.id, r]));

// Seasons come from the data, newest first, so a new tab in the sheet shows up without a code change.
const seasonRank = s => { const m = /^S(\d+)\s+(\d{4})$/.exec(s); return m ? [0, -m[2], -m[1]] : [1, s === "Shorts" ? 0 : s === "Travels" ? 1 : 2, 0]; };
const SEASONS = [...new Set(DATA.map(r => r.season))].sort((a, b) => { const x = seasonRank(a), y = seasonRank(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.localeCompare(b); });
const SEASON_COLOUR = { "S3 2026": 3, "S2 2025": 2, "S1 2024": 4, "S1 2023": 1, Shorts: 5, Travels: 6 };
{ let next = 7; SEASONS.forEach(s => { if (!SEASON_COLOUR[s]) SEASON_COLOUR[s] = next > 8 ? 1 + (next++ % 8) : next++; }); }
const sc = r => `sc-${SEASON_COLOUR[r.season]}`;
const bySeason = (a, b) => SEASONS.indexOf(a.season) - SEASONS.indexOf(b.season);

function km(a, b) {
  const R = 6371, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lng - a.lng) * t;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const fmtD = d => (d < 1 ? `${Math.round(d * 100) * 10} m` : `${d < 10 ? d.toFixed(1) : Math.round(d)} km`);
const walk = d => (d <= 2.5 ? ` · ${Math.max(1, Math.round(d * 1000 / 80))} min walk` : "");
const shortAddr = a => a.replace(/,?\s*Singapore\s*\d{6}.*$/i, "").replace(/,?\s*Malaysia\s*$/i, "").slice(0, 70);
const linkify = s => esc(s).replace(/(https?:\/\/[^\s<]+)/g, (m) => (safeUrl(m.replace(/&amp;/g, "&")) ? `<a href="${m}" ${EXT}>${m}</a>` : m));

// Spots within 25 m of each other (same hawker centre, mall or block) form one "place" and share one pin.
{
  const par = DATA.map((_, i) => i), f = i => (par[i] === i ? i : (par[i] = f(par[i])));
  const geo = DATA.filter(r => r.lat != null);
  geo.forEach((a, i) => { for (let j = i + 1; j < geo.length; j++) if (km(a, geo[j]) < 0.025) par[f(a.i)] = f(geo[j].i); });
  DATA.forEach(r => (r.place = f(r.i)));
}
const unitOf = r => (r.address.match(/#\s?[\w-]+(?:\/\w+)*|\bB\d-\d+\w*/i) || [""])[0];
const placeName = r => shortAddr(r.address).replace(/,?\s*(#|\bB\d-\d).*$/i, "") || r.name;

const LOGO = "assets/img/logo-96.png";
const icon = r => `<span class="fi ${sc(r)}" aria-hidden="true">${r.dish.e ? r.dish.e : `<img src="${LOGO}" alt="">`}</span>`;
const dishTag = r => (r.dish.e && r.dish.label !== r.cat ? esc(r.dish.label) + " · " : "");
const ytId = u => (String(u).match(/(?:youtu\.be\/|[?&]v=|shorts\/)([\w-]{11})/) || [])[1];

const state = { q: "", seasons: new Set(), halal: false, cat: "", dish: "", stack: null, me: null, meLabel: "", rad: 1, sel: null };
try { const s = JSON.parse(store.get("getfed-filters") || "{}"); if (s.rad != null) state.rad = +s.rad || 0; if (s.halal) state.halal = true; } catch { /* ignore a corrupt saved value */ }
const saveFilters = () => store.set("getfed-filters", JSON.stringify({ rad: state.rad, halal: state.halal }));

// ---------------------------------------------------------------- small UI helpers
let toastTimer;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2600); }
const fly = () => ({ animate: !reducedMotion.matches, duration: 0.6 });

// ---------------------------------------------------------------- map
const map = L.map("map", { zoomControl: false, minZoom: 9, maxZoom: 19, attributionControl: true }).setView([1.3521, 103.8198], 12);
map.attributionControl.setPrefix(`<a href="https://leafletjs.com" ${EXT}>Leaflet</a>`);
L.control.zoom({ position: "topright" }).addTo(map);
map.createPane("base"); map.getPane("base").style.zIndex = 150;
map.createPane("labels"); map.getPane("labels").style.zIndex = 350; map.getPane("labels").style.pointerEvents = "none";

// The drawn outline map: always underneath, so there is something to see if street tiles are slow or blocked.
let regionLayer, areaLayer;
function drawBase() {
  regionLayer && regionLayer.remove(); areaLayer && areaLayer.remove();
  regionLayer = L.geoJSON(REGION, { pane: "base", interactive: false, style: { color: css("--land-line"), weight: 0.8, fillColor: css("--other-land"), fillOpacity: 1 } }).addTo(map);
  areaLayer = L.geoJSON(AREAS, { pane: "base", interactive: false, style: { color: css("--land-line"), weight: 0.8, fillColor: css("--land"), fillOpacity: 1 } }).addTo(map);
}
drawBase();
const labelLayer = L.layerGroup();
AREAS.features.forEach(f => {
  const c = L.geoJSON(f).getBounds().getCenter();
  labelLayer.addLayer(L.tooltip({ permanent: true, direction: "center", className: "area-label", pane: "labels", interactive: false }).setLatLng(c).setContent(esc(f.properties.name)));
});

// Map backgrounds. All are free and need no key. "tint" ones are darkened with a CSS filter in dark mode.
const OSM = `&copy; <a href="https://www.openstreetmap.org/copyright" ${EXT}>OpenStreetMap</a> contributors`;
const BASEMAPS = {
  streets: { name: "Streets", url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", tint: true, attr: OSM },
  colourful: { name: "Colourful", url: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", tint: true, attr: `${OSM}, style by <a href="https://www.hotosm.org/" ${EXT}>HOT</a>` },
  onemap: {
    name: "OneMap (Singapore only)", url: () => `https://www.onemap.gov.sg/maps/tiles/${dark() ? "Night" : "Default"}/{z}/{x}/{y}.png`, min: 11, bounds: [[1.13, 103.55], [1.5, 104.15]],
    attr: `<a href="https://www.onemap.gov.sg/" ${EXT}>OneMap</a> &copy; contributors | <a href="https://www.sla.gov.sg/" ${EXT}>Singapore Land Authority</a>`,
  },
  satellite: { name: "Satellite", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", native: 18, attr: "Imagery &copy; Esri, Maxar, Earthstar Geographics" },
  plain: { name: "Plain (fastest)", url: null },
};
let base = BASEMAPS[store.get("getfed-base")] ? store.get("getfed-base") : "streets";
let tiles, tilesOk = false;
// Area names on the drawn map, only while no street tiles are showing.
function syncLabels() { if (tilesOk) return; map.getZoom() >= 12 && map.getZoom() <= 14 ? labelLayer.addTo(map) : labelLayer.remove(); }
function addTiles() {
  tiles && tiles.remove(); tiles = null; tilesOk = false;
  const b = BASEMAPS[base];
  if (b.url) {
    tiles = L.tileLayer(typeof b.url === "function" ? b.url() : b.url, {
      subdomains: "abc", maxZoom: 19, maxNativeZoom: b.native || 19, minZoom: b.min || 0, bounds: b.bounds,
      className: b.tint && dark() ? "tiles-dark" : "", attribution: b.attr,
    });
    tiles.on("tileload", () => { if (!tilesOk) { tilesOk = true; labelLayer.remove(); } });
    tiles.addTo(map);
  }
  syncLabels();
}
addTiles();
map.on("zoomend", syncLabels);

let closeBaseMenu = () => {};
const BaseCtl = L.Control.extend({
  options: { position: "topright" },
  onAdd() {
    const d = L.DomUtil.create("div", "leaflet-bar basectl");
    d.innerHTML = `<button type="button" class="basebtn" title="Map style" aria-label="Map style" aria-expanded="false" aria-controls="basemenu"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 8l10 5 10-5-10-5Z"/><path d="m2 13 10 5 10-5"/></svg></button>
      <div class="basemenu" id="basemenu" role="group" aria-label="Map style" hidden>${Object.entries(BASEMAPS).map(([k, b]) => `<button type="button" data-k="${k}" aria-pressed="${k === base}">${b.name}</button>`).join("")}</div>`;
    L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
    const btn = d.querySelector(".basebtn"), menu = d.querySelector(".basemenu");
    const show = v => { menu.hidden = !v; btn.setAttribute("aria-expanded", v); };
    closeBaseMenu = () => { if (menu.hidden) return false; show(false); btn.focus(); return true; };
    btn.onclick = () => show(menu.hidden);
    map.on("click movestart", () => show(false));
    menu.querySelectorAll("[data-k]").forEach(o => (o.onclick = () => {
      base = o.dataset.k; store.set("getfed-base", base);
      menu.querySelectorAll("[data-k]").forEach(x => x.setAttribute("aria-pressed", x === o));
      addTiles(); show(false);
    }));
    return d;
  },
});
new BaseCtl().addTo(map);
darkQuery.addEventListener("change", () => { drawBase(); addTiles(); render(); });

// ---------------------------------------------------------------- pins
const idsOf = c => c.getAllChildMarkers().map(m => m.options.spot);
const isStack = ids => ids.every(i => DATA[i].place === DATA[ids[0]].place);
const topOf = ids => (ids.includes(state.sel) ? DATA[state.sel] : ids.map(i => DATA[i]).sort(bySeason)[0]);
const PIN = { className: "", iconSize: [34, 42], iconAnchor: [17, 42], tooltipAnchor: [0, -42] };
const cluster = L.markerClusterGroup({
  showCoverageOnHover: false, spiderfyOnMaxZoom: false, zoomToBoundsOnClick: false,
  // Close-up, only pins that would actually overlap get grouped.
  maxClusterRadius: z => (z >= 16 ? 26 : 42),
  iconCreateFunction(c) {
    const ids = idsOf(c), n = ids.length;
    if (!isStack(ids)) return L.divIcon({ className: "marker-cluster", iconSize: [40, 40], html: `<div><span>${n}<span class="sr-only"> spots, zoom in</span></span></div>` });
    const top = topOf(ids), sel = ids.includes(state.sel) || (state.stack && state.stack.includes(ids[0]));
    return L.divIcon({ ...PIN, html: `<div class="mk stack ${sc(top)}${sel ? " sel" : ""}"><span class="fi back"></span>${icon(top)}<span class="cnt" aria-hidden="true">${n}</span><span class="sr-only">${n} spots at ${esc(placeName(top))}</span></div>` });
  },
});
cluster.on("clusterclick", e => {
  e.layer.closeTooltip();
  const ids = idsOf(e.layer);
  if (isStack(ids) || map.getZoom() >= map.getMaxZoom()) openStack(ids); else e.layer.zoomToBounds({ padding: [48, 48] });
});
cluster.on("clusterkeypress", e => { if (e.originalEvent.key === "Enter") cluster.fire("clusterclick", e); });
cluster.on("clustermouseover", e => {
  const ids = idsOf(e.layer);
  if (!isStack(ids)) return;
  e.layer.bindTooltip(`<b>${ids.length} spots here</b>${ids.slice(0, 4).map(i => esc(DATA[i].name)).join("<br>")}${ids.length > 4 ? "<br>…" : ""}`, { direction: "top" }).openTooltip();
});
cluster.on("clustermouseout", e => e.layer.closeTooltip());
map.addLayer(cluster);

const markers = new Map();
const pinIcon = (r, sel) => L.divIcon({ ...PIN, html: `<div class="mk ${sc(r)}${sel ? " sel" : ""}">${icon(r)}<span class="sr-only">${esc(r.name)}</span></div>` });
DATA.forEach(r => {
  if (r.lat == null) return;
  const m = L.marker([r.lat, r.lng], { icon: pinIcon(r), keyboard: true, riseOnHover: true, spot: r.i });
  m.bindTooltip(`<b>${esc(r.name)}</b>${dishTag(r)}${esc(r.cat)}${r.isHalal ? " · Halal" : ""}<br><span class="dim">${esc(r.season)}</span>`, { direction: "top" });
  m.on("click", () => select(r.i, false));
  markers.set(r.i, m);
});

// ---------------------------------------------------------------- "where am I"
let meMarker, meCircle;
function setMe(lat, lng, label, move = true) {
  state.me = { lat, lng }; state.meLabel = label;
  meMarker && meMarker.remove(); meCircle && meCircle.remove();
  // Drawn underneath the food pins so it never covers one.
  meMarker = L.marker([lat, lng], { icon: L.divIcon({ className: "", html: '<div class="you"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: -5000, interactive: false, keyboard: false }).addTo(map);
  if (state.rad > 0) meCircle = L.circle([lat, lng], { radius: state.rad * 1000, color: css("--you"), weight: 1.5, fillOpacity: 0.06, interactive: false }).addTo(map);
  if (move) { state.rad > 0 ? map.flyToBounds(L.latLng(lat, lng).toBounds(state.rad * 2000), fly()) : map.flyTo([lat, lng], 14, fly()); }
  render();
}
$("locate").onclick = () => {
  const msg = $("locmsg"), btn = $("locate");
  const help = "Pick your <b>MRT station</b>, or <b>press and hold on the map</b> where you are.";
  if (!navigator.geolocation) { msg.innerHTML = "This browser can't share your location. " + help; return; }
  msg.textContent = "Finding you…"; btn.disabled = true;
  navigator.geolocation.getCurrentPosition(
    p => { btn.disabled = false; setMe(p.coords.latitude, p.coords.longitude, `your location (±${Math.round(p.coords.accuracy)} m)`); },
    e => { btn.disabled = false; msg.innerHTML = (e.code === 1 ? "Location access is switched off for this site. " : "Couldn't get a GPS fix. ") + help; },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
};
// Press and hold on the map (or right-click) to drop your spot. A plain tap does nothing, so panning around never moves it.
{
  const el = map.getContainer();
  let t = null, start = null, ring = null;
  const cancel = () => { clearTimeout(t); t = null; ring && ring.remove(); ring = null; };
  const drop = ll => { cancel(); navigator.vibrate?.(25); setMe(ll.lat, ll.lng, "the spot you picked", false); };
  el.addEventListener("pointerdown", e => {
    if (t) { cancel(); return; } // a second finger means pinch-zoom
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target.closest(".leaflet-control,.leaflet-marker-icon,.detail")) return;
    const r = el.getBoundingClientRect(), pt = L.point(e.clientX - r.left, e.clientY - r.top);
    start = pt;
    ring = document.createElement("div"); ring.className = "hold-ring"; ring.style.left = pt.x + "px"; ring.style.top = pt.y + "px"; el.appendChild(ring);
    t = setTimeout(() => drop(map.containerPointToLatLng(pt)), 600);
  });
  el.addEventListener("pointermove", e => {
    if (!t) return;
    const r = el.getBoundingClientRect();
    if (Math.hypot(e.clientX - r.left - start.x, e.clientY - r.top - start.y) > 10) cancel();
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach(n => el.addEventListener(n, cancel));
  map.on("dragstart zoomstart", cancel);
  map.on("contextmenu", e => drop(e.latlng));
}
const mrtSel = $("mrt");
MRT.forEach(([n], i) => { const o = document.createElement("option"); o.value = i; o.textContent = n; mrtSel.appendChild(o); });
mrtSel.onchange = () => { if (mrtSel.value === "") return; const [n, la, lo] = MRT[+mrtSel.value]; setMe(la, lo, `${n} station`); };
const radSel = $("rad");
radSel.value = String(state.rad);
radSel.onchange = () => { state.rad = +radSel.value; saveFilters(); if (state.me) setMe(state.me.lat, state.me.lng, state.meLabel); else render(); };

// ---------------------------------------------------------------- filters
const seasonBox = $("seasons");
SEASONS.forEach(s => {
  const b = document.createElement("button");
  b.type = "button"; b.className = "chip"; b.setAttribute("aria-pressed", "false"); b.dataset.season = s;
  b.innerHTML = `<span class="dot sc-${SEASON_COLOUR[s]}"></span>${esc(s)}`;
  b.onclick = () => { state.seasons.has(s) ? state.seasons.delete(s) : state.seasons.add(s); syncFilterUi(); render(); };
  seasonBox.appendChild(b);
});
const catSel = $("cat"), dishSel = $("dish"), halalBtn = $("halal"), qInput = $("q");
catSel.innerHTML = `<option value="">All cuisines</option>` + [...new Set(DATA.map(r => r.cat))].sort().map(c => `<option>${esc(c)}</option>`).join("");
catSel.onchange = () => { state.cat = catSel.value; syncFilterUi(); render(); };
dishSel.innerHTML = `<option value="">All dishes</option>` + [...new Set(DATA.map(r => r.dish.label))].filter(x => x !== "Other").sort().map(d => `<option>${esc(d)}</option>`).join("") + `<option>Other</option>`;
dishSel.onchange = () => { state.dish = dishSel.value; syncFilterUi(); render(); };
halalBtn.onclick = () => { state.halal = !state.halal; saveFilters(); syncFilterUi(); render(); };
let qTimer;
qInput.oninput = e => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.q = e.target.value.trim().toLowerCase(); render(); }, 120); };

const filtersBox = $("filters"), toggleBtn = $("toggle"), clearBtn = $("clear");
const filterCount = () => state.seasons.size + (state.halal ? 1 : 0) + (state.cat ? 1 : 0) + (state.dish ? 1 : 0);
function syncFilterUi() {
  seasonBox.querySelectorAll(".chip").forEach(b => b.setAttribute("aria-pressed", state.seasons.has(b.dataset.season)));
  halalBtn.setAttribute("aria-pressed", state.halal);
  catSel.value = state.cat; dishSel.value = state.dish;
  const n = filterCount();
  toggleBtn.textContent = n ? `Filters (${n})` : "Filters";
  clearBtn.hidden = !n;
}
function clearFilters(andSearch) {
  state.seasons.clear(); state.halal = false; state.cat = ""; state.dish = "";
  if (andSearch) { state.q = ""; qInput.value = ""; }
  saveFilters(); syncFilterUi(); render();
}
clearBtn.onclick = () => clearFilters(false);
const showFilters = v => { filtersBox.hidden = !v; toggleBtn.setAttribute("aria-expanded", v); };
toggleBtn.onclick = () => showFilters(filtersBox.hidden);
showFilters(!matchMedia("(max-width:760px)").matches);
syncFilterUi();

function matches(r) {
  if (state.seasons.size && !state.seasons.has(r.season)) return false;
  if (state.halal && !r.isHalal) return false;
  if (state.cat && r.cat !== state.cat) return false;
  if (state.dish && r.dish.label !== state.dish) return false;
  if (state.q && !(r.name + " " + r.address + " " + r.episode + " " + r.category + " " + r.dish.label).toLowerCase().includes(state.q)) return false;
  return true;
}

// ---------------------------------------------------------------- list
const row = (r, right) => `<button class="item${state.sel === r.i ? " on" : ""}" data-i="${r.i}" type="button"${state.sel === r.i ? ' aria-current="true"' : ""}>
  ${icon(r)}
  <span class="txt"><span class="nm">${esc(r.name)}${r.isHalal ? '<span class="tag halal">Halal</span>' : ""}</span>
  <span class="sub">${right.sub}</span></span>
  <span class="dist">${right.side}</span></button>`;
const TOTAL_MAPPED = DATA.filter(r => r.lat != null).length;

function render() {
  const vis = DATA.filter(matches);
  cluster.clearLayers();
  const shown = [];
  vis.forEach(r => { const m = markers.get(r.i); if (m) { m.setIcon(pinIcon(r, state.sel === r.i)); m.setZIndexOffset(state.sel === r.i ? 5000 : 0); shown.push(m); } });
  cluster.addLayers(shown);

  const mapped = vis.filter(r => r.lat != null);
  let rows, head;
  if (state.me) {
    mapped.forEach(r => (r._d = km(state.me, r)));
    rows = mapped.slice().sort((a, b) => a._d - b._d);
    const near = state.rad > 0 ? rows.filter(r => r._d <= state.rad) : rows;
    head = state.rad > 0 ? `${near.length} within ${fmtD(state.rad)} of ${state.meLabel}` : `Nearest to ${state.meLabel}`;
    if (!near.length && state.rad > 0 && rows.length) head = `Nothing within ${fmtD(state.rad)} — here are the ${Math.min(15, rows.length)} closest to ${state.meLabel}`;
    rows = near.length ? near : rows.slice(0, 15);
    $("locmsg").innerHTML = `Showing spots near <b>${esc(state.meLabel)}</b>. Press and hold the map to move your spot.`;
  } else {
    rows = mapped.slice().sort(bySeason);
    head = `${mapped.length} spot${mapped.length === 1 ? "" : "s"}, newest season first`;
  }
  $("count").textContent = `${mapped.length} of ${TOTAL_MAPPED} on map`;

  const items = rows.map(r => row(r, { sub: `${dishTag(r)}${esc(r.cat)} · ${esc(r.season)} · ${esc(shortAddr(r.address))}`, side: state.me ? fmtD(r._d) : "" })).join("");
  const offMap = vis.filter(r => r.lat == null);
  const filtered = filterCount() || state.q;
  $("list").innerHTML = `<div class="listhead">${esc(head)}</div>` +
    (items || `<div class="empty">No spots match${filtered ? " your search and filters" : ""}.${filtered ? ' <button class="linkbtn" type="button" id="reset">Clear search and filters</button>' : ""}</div>`) +
    (offMap.length ? `<details class="delivery"><summary>${offMap.length} delivery / online-only (not on map)</summary>${offMap.map(r => `<p><b>${esc(r.name)}</b> — ${linkify(r.address)}</p>`).join("")}</details>` : "");
  const reset = $("reset"); if (reset) reset.onclick = () => clearFilters(true);
}
// One set of listeners for the whole list, instead of one per row on every redraw.
$("list").addEventListener("click", e => { const b = e.target.closest(".item"); if (b) select(+b.dataset.i, true); });
$("list").addEventListener("mouseover", e => { const b = e.target.closest(".item"); const m = b && markers.get(+b.dataset.i); if (m && cluster.getVisibleParent(m) === m) m.openTooltip(); });
$("list").addEventListener("mouseout", e => { const b = e.target.closest(".item"); const m = b && markers.get(+b.dataset.i); m && m.closeTooltip(); });

// ---------------------------------------------------------------- details
const detail = $("detail");
const TITLE = document.title;
let opener = null;
function setHash(r) { history.replaceState(null, "", r ? "#spot=" + encodeURIComponent(r.id) : location.pathname + location.search); document.title = r ? `${r.name} · ${TITLE}` : TITLE; }
function openPanel(html) {
  if (detail.hidden) opener = document.activeElement;
  detail.innerHTML = html; detail.hidden = false; detail.scrollTop = 0;
  detail.querySelector(".close").onclick = closeDetail;
  detail.querySelector("h2").focus({ preventScroll: true });
}
function closeDetail() {
  if (detail.hidden) return;
  const was = opener && opener.dataset ? opener.dataset.i : null;
  detail.hidden = true; state.sel = null; state.stack = null; setHash(null); render();
  // Hand keyboard focus back to where the person came from.
  const back = (was != null && $("list").querySelector(`.item[data-i="${was}"]`)) || (opener && opener.isConnected ? opener : map.getContainer());
  back.focus({ preventScroll: true }); opener = null;
}

function openStack(ids) {
  const rs = ids.map(i => DATA[i]).sort((a, b) => bySeason(a, b) || a.name.localeCompare(b.name));
  state.sel = null; state.stack = rs.map(r => r.i);
  openPanel(`<button class="close" type="button" aria-label="Close">×</button>
    <div class="ep">${rs.length} Get Fed spots at this place</div>
    <h2 tabindex="-1">${esc(placeName(rs[0]))}</h2>
    <div class="stacklist">${rs.map(r => row(r, { sub: `${dishTag(r)}${esc(r.cat)} · ${esc(r.season)}`, side: esc(unitOf(r)) })).join("")}</div>`);
  detail.querySelectorAll(".item").forEach(b => (b.onclick = () => select(+b.dataset.i, false)));
  setHash(null); render();
}

async function share(r) {
  const url = location.origin + location.pathname + "#spot=" + encodeURIComponent(r.id);
  try {
    if (navigator.share) await navigator.share({ title: `${r.name} · Get Fed Food Map`, text: `${r.name} — ${shortAddr(r.address)}`, url });
    else { await navigator.clipboard.writeText(url); toast("Link copied"); }
  } catch (e) { if (e.name !== "AbortError") toast("Couldn't copy. The link is in your address bar."); }
}

function select(i, move) {
  const r = DATA[i];
  // A share link can point at a spot the current search or filters hide: show it anyway.
  if (!matches(r)) clearFilters(true);
  state.sel = i;
  const here = DATA.filter(x => x.place === r.place && x.lat != null && matches(x)).map(x => x.i);
  state.stack = here.length > 1 ? here : null;
  const gq = encodeURIComponent(r.name + " " + r.address), yt = ytId(r.video), video = safeUrl(r.video), ig = safeUrl(r.ig);
  const ph = r.dish.wiki && PHOTOS[r.dish.wiki], phOk = ph && safeUrl(ph.src) && safeUrl(ph.page);
  const gimg = "https://www.google.com/search?udm=2&q=" + encodeURIComponent(r.name + " " + (r.country || shortAddr(r.address) || "Singapore") + " food");
  const dist = state.me && r.lat != null ? `<dt>Distance</dt><dd>${fmtD(km(state.me, r))}${walk(km(state.me, r))} from ${esc(state.meLabel)}</dd>` : "";
  const halal = r.isHalal ? (/OWNED/.test(r.halal) ? "Muslim-owned" : /FRIENDLY/.test(r.halal) ? "Muslim-friendly" : "Yes") : "No";
  openPanel(`<button class="close" type="button" aria-label="Close details">×</button>
    ${state.stack ? `<button class="back" type="button">← ${state.stack.length} spots here</button>` : ""}
    <div class="ep"><span class="dot ${sc(r)}"></span>${esc(r.season)}${r.episode ? " · " + esc(r.episode) : ""}</div>
    <h2 tabindex="-1">${esc(r.name)}</h2>
    <div class="dishline">${icon(r)}${r.dish.e ? esc(r.dish.label) : esc(r.cat)}</div>
    <div class="photos">${yt && video ? `<a class="ph" href="${esc(video)}" ${EXT}><img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" alt="" loading="lazy" data-optional><span class="play" aria-hidden="true">▶</span><span class="cap">Watch the episode</span></a>` : ""}${phOk ? `<figure class="ph"><img src="${esc(ph.src)}" alt="${esc(r.dish.label)}, example photo" loading="lazy" data-optional><figcaption class="cap">What ${esc(r.dish.label.toLowerCase())} looks like · <a href="${esc(ph.page)}" ${EXT}>Photo: ${esc(ph.author || "Wikimedia Commons")}, ${esc(ph.licence)}</a></figcaption></figure>` : ""}</div>
    <dl class="kv">
      <dt>Cuisine</dt><dd>${esc(r.cat)}</dd>
      <dt>Halal</dt><dd>${halal}</dd>
      <dt>Address</dt><dd>${linkify(r.address)}</dd>
      <dt>Hours</dt><dd>${esc(r.hours || "Not listed")}</dd>
      ${r.promo ? `<dt>Promo</dt><dd><b>${linkify(r.promo)}</b></dd>` : ""}
      ${r.country ? `<dt>Trip</dt><dd>${esc(r.country)}</dd>` : ""}
      ${dist}
    </dl>
    <div class="links">
      ${r.lat != null ? `<a class="primary" href="https://www.google.com/maps/dir/?api=1&destination=${gq}" ${EXT}>Directions</a>` : ""}
      <a href="https://www.google.com/maps/search/?api=1&query=${gq}" ${EXT}>Google Maps</a>
      <a href="${gimg}" ${EXT}>Food photos</a>
      ${video ? `<a href="${esc(video)}" ${EXT}>Watch episode</a>` : ""}
      ${ig ? `<a href="${esc(ig)}" ${EXT}>Instagram</a>` : ""}
      <button type="button" class="sharebtn">Share</button>
    </div>
    <p class="note">${r.geo === "approx" ? "Pin placed from the area or nearest postal code, so it may be off by a block or two. " : ""}Hours and details are from the Get Fed sheet and can go out of date. Check before you go.</p>`);
  detail.querySelectorAll("img[data-optional]").forEach(im => im.addEventListener("error", () => im.closest(".ph").remove()));
  detail.querySelector(".sharebtn").onclick = () => share(r);
  const back = detail.querySelector(".back"); if (back) back.onclick = () => openStack(state.stack);
  setHash(r); render();
  const m = markers.get(i);
  // Spots that share a place can't be pulled apart by zooming, so just fly to the shared pin.
  if (m && move && cluster.hasLayer(m)) {
    if (state.stack) map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 17), fly());
    else cluster.zoomToShowLayer(m, () => { map.panTo(m.getLatLng(), { animate: !reducedMotion.matches }); m.openTooltip(); });
  }
  const li = $("list").querySelector(`.item[data-i="${i}"]`); li && li.scrollIntoView({ block: "nearest" });
}

// ---------------------------------------------------------------- about, keyboard, share links
const about = $("about");
$("aboutbtn").onclick = () => about.showModal();
$("aboutclose").onclick = () => about.close();
about.addEventListener("click", e => { if (e.target === about) about.close(); }); // click on the backdrop
if (SHEET.updated) { const d = new Date(SHEET.updated + "T00:00:00"); if (!isNaN(d)) $("updated").textContent = d.toLocaleDateString("en-SG", { day: "numeric", month: "long", year: "numeric" }); }
if (safeUrl(SHEET.source)) $("sheetlink").href = SHEET.source;

document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || about.open) return;
  if (closeBaseMenu()) return;
  closeDetail();
});

// A link like …/#spot=928-yishun-laksa opens that spot.
function openFromHash() {
  const m = /^#spot=(.+)$/.exec(location.hash);
  if (!m) return;
  let id = m[1]; try { id = decodeURIComponent(id); } catch { /* keep as typed */ }
  const r = BY_ID.get(id);
  if (!r) { toast("That spot isn't on the map any more."); setHash(null); return; }
  if (state.sel !== r.i) select(r.i, true);
}
addEventListener("hashchange", openFromHash);

render();
openFromHash();
