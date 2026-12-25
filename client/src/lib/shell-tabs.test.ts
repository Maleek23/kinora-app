/**
 * Darkroom shell: "nothing is lost". Every app route in the router belongs to
 * one of the five tabs, the tabs are the agreed ones, and the camera reads as
 * no tab (Create opens it).
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { TABS, tabFor } from "../components/shell/tabs";
import { isAppRoute } from "./app-routes";

const app = fs.readFileSync(path.resolve(import.meta.dirname, "../App.tsx"), "utf8");
const routes = [...app.matchAll(/path="([^"]+)"/g)].map((m) => m[1]).filter((p) => !p.includes(":"));

test("the tabs are Home · Looks · Create · Library · Me", () => {
  assert.deepEqual(TABS.map((t) => t.label), ["Home", "Looks", "Create", "Library", "Me"]);
});

test("every app route has a tab", () => {
  const orphans = routes.filter((p) => isAppRoute(p) && tabFor(p) === null);
  // Redirect-only aliases resolve to a routed page with a tab.
  const aliases = new Set(["/develop", "/shoot", "/look-lab", "/dashboard", "/workflows", "/learn"]);
  assert.deepEqual(orphans.filter((p) => !aliases.has(p)), []);
});

test("routes land on the right tab", () => {
  assert.equal(tabFor("/"), "home");
  assert.equal(tabFor("/looks"), "looks");
  assert.equal(tabFor("/looks/compare"), "looks");
  assert.equal(tabFor("/community"), "home");
  assert.equal(tabFor("/u/someone"), "home");
  assert.equal(tabFor("/p/abc"), "home");
  assert.equal(tabFor("/lab"), "library");
  assert.equal(tabFor("/studio"), "looks");
  assert.equal(tabFor("/templates"), "home");
  assert.equal(tabFor("/downloads"), "me");
  assert.equal(tabFor("/analyze"), "library");
  assert.equal(tabFor("/settings"), "me");
  assert.equal(tabFor("/upgrade"), "me");
  assert.equal(tabFor("/lab", "?camera=1"), null);
  assert.equal(tabFor("/lookbook"), null);
});
