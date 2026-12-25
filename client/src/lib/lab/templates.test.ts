import { test } from "node:test";
import assert from "node:assert/strict";
import { isPublicAppRoute } from "../app-routes";
import { TEMPLATES, gridCells, stampText, templateProblems, type Template } from "./templates";

test("every template is valid: known looks, sensible photo counts, enough samples", () => {
  assert.deepEqual(templateProblems(TEMPLATES), []);
});

test("a template with an unknown look or bad counts is caught", () => {
  const bad: Template = { ...TEMPLATES[0], id: "x", look: "no-such-look", photos: [3, 2] };
  const p = templateProblems([bad, { ...TEMPLATES[1], id: "x" }]);
  assert.ok(p.some(m => m.includes("unknown look")));
  assert.ok(p.some(m => m.includes("photos 3-2")));
  assert.ok(p.some(m => m.includes("used twice")));
});

test("grid cells fill the area without overlapping", () => {
  for (let n = 1; n <= 9; n++) {
    const cells = gridCells(n, 1080, 1350, 10);
    assert.equal(cells.length, n, `n=${n}`);
    let area = 0;
    for (const c of cells) {
      assert.ok(c.x >= -0.01 && c.y >= -0.01 && c.x + c.w <= 1080.01 && c.y + c.h <= 1350.01, `n=${n} inside`);
      area += c.w * c.h;
    }
    assert.ok(area > 1080 * 1350 * 0.9, `n=${n} covers the area`);
  }
});

test("no lonely last photo in a grid", () => {
  for (const n of [5, 7]) {
    const cells = gridCells(n, 1080, 1350, 10);
    const lastRowY = Math.max(...cells.map(c => c.y));
    assert.ok(cells.filter(c => c.y === lastRowY).length >= 2, `n=${n}`);
  }
});

test("digicam date stamp format", () => {
  assert.equal(stampText(new Date(2026, 11, 24)), "12 24 '26");
});

test("Templates is an app page: bottom bar, no website header", () => {
  assert.ok(isPublicAppRoute("/templates") && isPublicAppRoute("/templates/photo-dump"));
});
