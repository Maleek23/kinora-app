import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MOODS, moodProblems, moodById } from "./moods";

test("every mood names real looks, no repeats, no brand names", () => {
  assert.deepEqual(moodProblems(), []);
});

test("the checker catches unknown looks and brand words", () => {
  const bad = moodProblems([{ id: "x", name: "Portra days", blurb: "", sample: "/media/a.jpg", looks: ["film-p400", "film-p400", "nope", "mono"] }]);
  assert.ok(bad.some(p => p.includes("unknown look nope")));
  assert.ok(bad.some(p => p.includes("listed twice")));
  assert.ok(bad.some(p => p.includes("brand")));
});

test("every mood's sample photo is in the app", () => {
  const pub = fileURLToPath(new URL("../../../public", import.meta.url));
  for (const m of MOODS) assert.ok(existsSync(pub + m.sample), `${m.id}: ${m.sample} missing`);
});

test("moods are found by id", () => {
  assert.equal(moodById("night-out")?.name, "Night out");
  assert.equal(moodById("nope"), null);
});
