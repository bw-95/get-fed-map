// Run with: node --test
import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "../scripts/lib/csv.mjs";
import { nil, safeUrl, seasonOf, mapHeader, rowsToSpots, dedupe, assignIds, slug } from "../scripts/lib/normalise.mjs";

test("CSV: quotes, commas and line breaks inside cells", () => {
  assert.deepEqual(parseCsv('a,"b, c","d ""e""\nf"\r\n1,2,3\n'), [["a", "b, c", 'd "e"\nf'], ["1", "2", "3"]]);
  assert.deepEqual(parseCsv(""), []);
});

test("sheet words for 'nothing' become empty", () => {
  for (const v of ["NIL", " nil ", "N/A", "-"]) assert.equal(nil(v), "");
  assert.equal(nil(" Quote  GETFED "), "Quote GETFED");
});

test("only plain web links are kept", () => {
  assert.equal(safeUrl("https://youtu.be/abc "), "https://youtu.be/abc");
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "NIL", "", "bit.ly/x"]) assert.equal(safeUrl(bad), "");
});

test("tab names become season labels", () => {
  assert.equal(seasonOf("Get Fed S3 2026"), "S3 2026");
  assert.equal(seasonOf("Get Fed Travels"), "Travels");
  assert.equal(seasonOf("Shorts"), "Shorts");
});

const HEAD = ["Episode", "Name", "Category", "HALAL?", "Address", "Opening Hours", "Promo Code", "Instagram", "Video Link", ""];

test("episode and video carry down to the rows beneath them", () => {
  const rows = [
    ["EP 1 |\nFirst", " Stall A ", "Local", "No", "1 Road,\nSingapore 123456", "9am-5pm", "NIL", "NIL", "https://youtu.be/11111111111"],
    ["", "Stall B", "Dessert\nLocal", "YES ", "2 Road", "NIL", "Quote X", "https://bit.ly/b", ""],
    ["", "", "", "", "", "", "", "", ""],
    ["EP 2", "Stall C", "Thai", "NO", "3 Road", "", "", "javascript:alert(1)", ""],
  ];
  const s = rowsToSpots(rows, mapHeader(HEAD), "S1 2023");
  assert.equal(s.length, 3);
  assert.deepEqual([s[0].episode, s[0].name, s[0].address, s[0].halal], ["EP 1 | First", "Stall A", "1 Road, Singapore 123456", "NO"]);
  assert.deepEqual([s[1].episode, s[1].video, s[1].category, s[1].halal, s[1].hours, s[1].promo], ["EP 1 | First", "https://youtu.be/11111111111", "Dessert\nLocal", "YES", "", "Quote X"]);
  assert.deepEqual([s[2].episode, s[2].video, s[2].ig], ["EP 2", "", ""]);
});

test("a renamed episode header and the Travels layout are both understood", () => {
  const odd = mapHeader(["yar", ...HEAD.slice(1)]);
  assert.equal(odd.episode, 0);
  const cols = mapHeader(["COUNTRY", "Episode", "Name", "Category", "HALAL?", "Address", "Opening Hours", "Promo Code", "Video Link"]);
  const s = rowsToSpots([["Malaysia, KL ", "EP 1", "Stall", "Malaysian", "NO", "Jalan 1", "9am", "NIL", "https://youtu.be/22222222222"], ["", "", "Stall 2", "Malaysian", "NO", "Jalan 2", "", "", ""]], cols, "Travels");
  assert.deepEqual(s.map(x => [x.country, x.episode, x.ig]), [["Malaysia, KL", "EP 1", ""], ["Malaysia, KL", "EP 1", ""]]);
  assert.equal(mapHeader(["Foo", "Bar"]).name, null);
});

test("copy-pasted duplicates are dropped, repeat visits are kept", () => {
  const a = { season: "S1", episode: "EP 1", name: "Stall", address: "1 Road" };
  assert.equal(dedupe([a, { ...a, name: "STALL", address: "1 road " }, { ...a, episode: "EP 9" }]).length, 2);
});

test("ids are readable, unique and stay the same between syncs", () => {
  assert.equal(slug("Tracy’s Sarawak Kitchen & Bar"), "tracys-sarawak-kitchen-and-bar");
  const spots = [{ season: "S2 2025", episode: "EP 1", name: "Whole Earth", address: "76 Peck Seah St" }, { season: "S2 2025", episode: "EP 2", name: "Whole Earth", address: "76 Peck Seah St" }];
  assignIds(spots);
  assert.deepEqual(spots.map(s => s.id), ["whole-earth", "whole-earth-s2-2025"]);
  const next = [{ ...spots[1], id: undefined }, { season: "S3 2026", episode: "EP 3", name: "Whole Earth", address: "1 New Rd" }, { ...spots[0], id: undefined }];
  assignIds(next, spots);
  assert.deepEqual(next.map(s => s.id), ["whole-earth-s2-2025", "whole-earth-s3-2026", "whole-earth"]);
});
