/**
 * Prices: one source of truth (shared/tiers.ts). Every displayed price comes
 * from these numbers through formatUsd, and checkout charges Stripe Price IDs
 * from env, never an amount written in code.
 *
 *   npm run test:server
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ONE_TIME, TIER_CONFIG, annualSavingPercent, formatUsd, tierPriceLabel } from "../../shared/tiers";

test("plan and pack prices are the agreed ones", () => {
  assert.equal(TIER_CONFIG.plus.priceMonthly, 4.99);
  assert.equal(TIER_CONFIG.plus.priceYearly, 39.99);
  assert.equal(TIER_CONFIG.pro.priceMonthly, 9.99);
  assert.equal(TIER_CONFIG.pro.priceYearly, 79.99);
  assert.equal(ONE_TIME.pack_starter.price, 24.99);
  assert.equal(ONE_TIME.pack_cineprint.price, 49.99);
});

test("yearly saving is rounded down and the same for Plus and Pro", () => {
  assert.equal(annualSavingPercent("plus"), 33);
  assert.equal(annualSavingPercent("pro"), 33);
  assert.equal(annualSavingPercent("free"), 0);
});

test("formatUsd keeps cents and drops .00", () => {
  assert.equal(formatUsd(79.99), "$79.99");
  assert.equal(formatUsd(24.99), "$24.99");
  assert.equal(formatUsd(149), "$149");
  assert.equal(formatUsd(4.9), "$4.90");
});

test("each plan's price label matches its numbers", () => {
  for (const tier of ["plus", "pro"] as const) {
    assert.equal(TIER_CONFIG[tier].price, tierPriceLabel(TIER_CONFIG[tier]), tier);
  }
  assert.equal(TIER_CONFIG.pro.price, "$9.99/mo or $79.99/yr");
});

test("no page formats prices with its own helper", () => {
  const root = path.resolve(import.meta.dirname, "../../client/src");
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !e.name.endsWith(".test.ts")) {
        const src = fs.readFileSync(p, "utf8");
        // The old hand-rolled formatter, or a "$" glued to a raw price number.
        if (/Number\.isInteger\(\w+\) \? `\$\$\{/.test(src) || /\$\$\{\w+\.price(Monthly|Yearly)?\}/.test(src)) offenders.push(path.relative(root, p));
      }
    }
  };
  walk(root);
  assert.deepEqual(offenders, []);
});

test("checkout charges Stripe Price IDs, not amounts in code", () => {
  const dir = path.resolve(import.meta.dirname, "../features/commerce");
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".ts"))) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    assert.ok(!/unit_amount\s*:/.test(src), `${f} sets unit_amount`);
    assert.ok(!/price_data\s*:/.test(src), `${f} builds an inline price`);
  }
});
