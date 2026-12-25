/**
 * The hero shelf, the kits and plain-word look search.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOOKS } from "./pipeline";
import { HERO_LOOKS, KITS, kitLooks, searchLooks } from "./kits";

const ids = new Set(LOOKS.map(l => l.id));
const BRANDS = /\b(?:kodak|fuji|portra|cinestill|ilford|agfa|polaroid|instax|velvia|ektar|tri-?x|kodachrome|ektachrome|superia|provia|eterna|vision ?3)\b/i;

test("hero shelf: ten real looks, no repeats", () => {
  assert.equal(HERO_LOOKS.length, 10);
  assert.equal(new Set(HERO_LOOKS).size, HERO_LOOKS.length);
  for (const id of HERO_LOOKS) assert.ok(ids.has(id), `hero ${id} is not a look`);
});

test("kits: every look exists, 4 to 8 looks each, kit ids unique", () => {
  assert.equal(new Set(KITS.map(k => k.id)).size, KITS.length);
  for (const k of KITS) {
    assert.ok(k.looks.length >= 4 && k.looks.length <= 8, `${k.name} has ${k.looks.length} looks`);
    for (const id of k.looks) assert.ok(ids.has(id), `${k.name}: ${id} is not a look`);
    assert.equal(kitLooks(k.id).length, k.looks.length);
  }
  assert.deepEqual(kitLooks("nope"), []);
});

test("no brand names in kit names, blurbs or search words", () => {
  for (const k of KITS) assert.doesNotMatch([k.name, k.blurb, ...k.words].join(" "), BRANDS, k.name);
});

test("search: plain words find the looks people mean", () => {
  const top = (q: string, n = 6) => searchLooks(q).slice(0, n).map(l => l.id);
  assert.ok(top("night").includes("film-500t"));
  assert.ok(top("flash").includes("style-y2k-flash"));
  assert.ok(top("digicam").includes("body-pocket-ccd"));
  assert.ok(top("soft skin").includes("film-160s"));
  assert.ok(top("wedding").includes("style-wedding"));
  assert.ok(top("black and white").includes("film-m400"));
  assert.ok(top("vlog").includes("style-cine-vlog"));
  assert.ok(top("golden").includes("film-g200"));
});

test("search: name matches, then hero looks, come first; case doesn't matter", () => {
  assert.equal(searchLooks("NIGHT")[0]?.id, searchLooks("night")[0]?.id);
  const r = searchLooks("night").map(l => l.id);
  assert.equal(r[0], "film-500t");
  assert.ok(r.indexOf("film-500t") < r.indexOf("style-sodium"));
  assert.ok(r.indexOf("style-neon-night") < r.indexOf("style-y2k-flash"));
});

test("search: empty finds nothing; brand names find nothing", () => {
  assert.deepEqual(searchLooks(""), []);
  assert.deepEqual(searchLooks("   "), []);
  for (const b of ["kodak", "cinestill", "fuji", "ilford", "kodachrome"]) assert.deepEqual(searchLooks(b), [], b);
});
