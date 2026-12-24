import { test } from "node:test";
import assert from "node:assert/strict";
import { TIER_CONFIG } from "@shared/tiers";
import { FREE_MONTHLY_LUTS, FREE_PROMISE, PLANS_LEDE } from "./freePromise";

test("the free promise states the LUT allowance the plan actually enforces", () => {
  assert.equal(FREE_MONTHLY_LUTS, TIER_CONFIG.free.monthlyLuts);
  assert.ok(FREE_PROMISE.body.includes(`${TIER_CONFIG.free.monthlyLuts} LUTs a month`));
});

test("the promise and the plans line name no prices and don't say exporting costs money", () => {
  for (const text of [FREE_PROMISE.title, FREE_PROMISE.body, FREE_PROMISE.paid, PLANS_LEDE]) {
    assert.doesNotMatch(text, /\$\d/);
    assert.doesNotMatch(text, /pay when you export/i);
  }
});
