/**
 * The yearly free trial: 7 days by default, once per person, with an honest reminder.
 *
 *   npm run test:server
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { annualTrialDays, trialEligible } from "../features/commerce/trial";
import { trialEndingEmail } from "../features/email/transactional";

test("trial length: 7 days unless set; 0 turns it off; at most 30", () => {
  const was = process.env.STRIPE_ANNUAL_TRIAL_DAYS;
  try {
    delete process.env.STRIPE_ANNUAL_TRIAL_DAYS; assert.equal(annualTrialDays(), 7);
    process.env.STRIPE_ANNUAL_TRIAL_DAYS = "0"; assert.equal(annualTrialDays(), 0);
    process.env.STRIPE_ANNUAL_TRIAL_DAYS = "14"; assert.equal(annualTrialDays(), 14);
    process.env.STRIPE_ANNUAL_TRIAL_DAYS = "90"; assert.equal(annualTrialDays(), 30);
  } finally {
    if (was === undefined) delete process.env.STRIPE_ANNUAL_TRIAL_DAYS; else process.env.STRIPE_ANNUAL_TRIAL_DAYS = was;
  }
});

test("one trial per person", async () => {
  assert.equal(await trialEligible({ stripeSubscriptionId: "sub_1" }, null), false);
  assert.equal(await trialEligible({}, null), true);
  const fake = (n: number) => ({ subscriptions: { list: async () => ({ data: Array(n).fill({}) }) } }) as never;
  assert.equal(await trialEligible({ stripeCustomerId: "cus_1" }, fake(1)), false);
  assert.equal(await trialEligible({ stripeCustomerId: "cus_1" }, fake(0)), true);
  const broken = { subscriptions: { list: async () => { throw new Error("down"); } } } as never;
  assert.equal(await trialEligible({ stripeCustomerId: "cus_1" }, broken), false); // unsure = no second trial
});

test("the reminder says the date, the amount and how to cancel", () => {
  const m = trialEndingEmail({ plan: "Kinora Plus", endsAt: new Date("2026-11-27T12:00:00Z"), amount: "$39.99 a year", manageUrl: "https://example.test/upgrade" });
  assert.match(m.subject, /trial ends/);
  assert.match(m.text, /\$39\.99 a year/); assert.match(m.text, /Cancel before then/); assert.match(m.text, /example\.test\/upgrade/);
  assert.match(m.html, /Manage or cancel/);
});
