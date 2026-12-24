import { test } from "node:test";
import assert from "node:assert/strict";
import { DROPS, LAUNCH_DROP, activeDrop, dropLooks, dropProblems, type Drop } from "./drops";
import { HERO_LOOKS } from "./kits";

test("the drops in the app are valid: every look exists, dates are real and in order", () => {
  assert.deepEqual(dropProblems(DROPS), []);
});

test("the launch drop is five looks, all from the hero shelf", () => {
  assert.equal(LAUNCH_DROP.looks.length, 5);
  for (const id of LAUNCH_DROP.looks) assert.ok(HERO_LOOKS.includes(id), id);
  assert.equal(dropLooks(LAUNCH_DROP).length, 5);
});

test("a drop that names a look that doesn't exist fails validation", () => {
  const bad: Drop[] = [{ id: "typo", name: "Typo", looks: ["film-500t", "film-does-not-exist"] }];
  assert.ok(dropProblems(bad).some(p => p.includes("film-does-not-exist")));
});

test("bad dates, reversed dates, empty and repeated drops are caught", () => {
  const p = dropProblems([
    { id: "a", name: "A", looks: ["film-500t"], from: "2027-02-01", until: "2027-01-01" },
    { id: "a", name: "A again", looks: ["film-500t"] },
    { id: "b", name: "B", looks: [] },
    { id: "c", name: "C", looks: ["film-500t"], from: "1 Jan" },
  ]);
  assert.ok(p.some(x => x.includes("ends before it starts")));
  assert.ok(p.some(x => x.includes("used twice")));
  assert.ok(p.some(x => x.includes("b: no looks")));
  assert.ok(p.some(x => x.includes("YYYY-MM-DD")));
});

test("swapping the featured drop is a data change only", () => {
  const night: Drop[] = [{ id: "night", name: "Night", looks: ["film-500t", "style-neon-night", "style-tokyo-night-print"], from: "2027-03-01", until: "2027-03-31" }];
  assert.deepEqual(dropProblems(night), []);
  const d = activeDrop(new Date(2027, 2, 15), night);
  assert.equal(d.id, "night");
  assert.deepEqual(dropLooks(d).map(l => l.id), ["film-500t", "style-neon-night", "style-tokyo-night-print"]);
});

test("the first and last days count; outside them, or with no drops, the launch drop shows", () => {
  const one: Drop[] = [{ id: "x", name: "X", looks: ["film-500t"], from: "2027-03-01", until: "2027-03-31" }];
  assert.equal(activeDrop(new Date(2027, 2, 1, 0, 5), one).id, "x");
  assert.equal(activeDrop(new Date(2027, 2, 31, 23, 55), one).id, "x");
  assert.equal(activeDrop(new Date(2027, 3, 1), one).id, "launch");
  assert.equal(activeDrop(new Date(2027, 1, 28), one).id, "launch");
  assert.equal(activeDrop(new Date(2027, 2, 15), []).id, "launch");
});

test("the party drop runs over the holidays and ends on 8 January", () => {
  assert.equal(activeDrop(new Date(2026, 11, 24)).id, "party-2026");
  assert.equal(activeDrop(new Date(2027, 0, 8)).id, "party-2026");
  assert.equal(activeDrop(new Date(2027, 0, 9)).id, "launch");
});
