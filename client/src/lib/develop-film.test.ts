/**
 * Develop's film shelf: codes, ISO and families come from Kinora's own film
 * looks, and nothing the shelf shows names a film brand.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { filmShelf, lookCode, lookIso, lookTitle, processFor } from "../pages/lab/develop/film";
import { LOOKS } from "./lab/pipeline";

const BRANDS = /\b(kodak|fuji(film)?|ilford|polaroid|agfa|portra|ektar|ektachrome|kodachrome|velvia|provia|superia|cinestill|tri-?x|hp5|vision ?3|eterna|instax|lomo|rollei|foma|kentmere|delta)\b/i;

test("codes and titles split a look's name", () => {
  assert.equal(lookCode("N-500T Night Cine"), "N-500T");
  assert.equal(lookTitle("N-500T Night Cine"), "Night Cine");
  assert.equal(lookCode("K-1 Kinora Print"), "K-1");
  assert.equal(lookCode("Kinora Neutral"), "RAW");
  assert.equal(lookCode("Dye Transfer"), "DT");
  assert.equal(lookCode(undefined), "RAW");
});

test("ISO is read from the code", () => {
  assert.equal(lookIso("N-500T Night Cine"), 500);
  assert.equal(lookIso("K-64 Vintage Slide"), 64);
  assert.equal(lookIso("I-1000 Instant"), 1000);
  assert.equal(lookIso("K-1 Kinora Print"), null);
});

test("the shelf holds every film look, once, in its family", () => {
  const shelf = filmShelf();
  assert.deepEqual(shelf.map((g) => g.family.id), ["neg", "slide", "bw", "cine"]);
  const ids = shelf.flatMap((g) => g.cans.map((c) => c.look.id));
  assert.equal(new Set(ids).size, ids.length);
  const film = LOOKS.filter((l) => ["Photo", "Slide & Instant", "Black & White", "Cinema"].includes(l.section ?? ""));
  assert.equal(ids.length, film.length);
  for (const g of shelf) for (const c of g.cans) assert.ok(processFor(c.look), c.look.id);
});

test("nothing on the shelf names a film brand", () => {
  for (const g of filmShelf()) {
    assert.doesNotMatch(g.family.label, BRANDS);
    for (const c of g.cans) {
      for (const s of [c.code, c.title, c.proc, c.look.note]) assert.doesNotMatch(s, BRANDS, `${c.look.id}: ${s}`);
    }
  }
});
