import { test } from "node:test";
import assert from "node:assert/strict";
import { countdown, developChoices, inviteUrl, personLabel, rollStatus } from "./rolls";

test("develop choices: tonight only when it's over an hour away; overnight, an hour, or the host", () => {
  const afternoon = new Date(2026, 10, 18, 15, 30);
  const a = developChoices(afternoon);
  assert.deepEqual(a.map((c) => c.id), ["tonight", "morning", "hour", "host"]);
  assert.equal(new Date(a[0].at!).getHours(), 22);
  const m = new Date(a[1].at!); assert.equal(m.getDate(), 19); assert.equal(m.getHours(), 9);
  assert.equal(a[2].at, afternoon.getTime() + 3600_000);
  assert.equal(a[3].at, null);

  const late = developChoices(new Date(2026, 10, 18, 21, 30));
  assert.deepEqual(late.map((c) => c.id), ["morning", "hour", "host"], "no 'tonight' at 9:30 pm");
  // Every timed choice is inside the server's window (5 minutes to 7 days ahead)
  for (const c of [...a, ...late]) if (c.at !== null) assert.ok(c.at - Date.parse("2026-11-18T23:59:59") < 7 * 86400000);
});

test("countdown and status lines", () => {
  assert.equal(countdown(30_000), "under a minute");
  assert.equal(countdown(45 * 60_000), "45m");
  assert.equal(countdown((3 * 60 + 12) * 60_000), "3h 12m");
  assert.equal(countdown((26 * 60) * 60_000), "1d 2h");
  const now = 1_000_000;
  assert.equal(rollStatus({ developed: true, when: null, exposed: 3, size: 24 }, now), "Developed");
  assert.equal(rollStatus({ developed: false, when: now + 3600_000, exposed: 3, size: 24 }, now), "Develops in 1h 0m");
  assert.equal(rollStatus({ developed: false, when: null, exposed: 3, size: 24 }, now), "Develops when the host says");
  assert.equal(rollStatus({ developed: false, when: null, exposed: 24, size: 24 }, now), "Full · waiting for the host to develop");
});

test("invite links and people's labels (never an email)", () => {
  assert.equal(inviteUrl("https://kinorafilm.com/", "abc234"), "https://kinorafilm.com/rolls/join/abc234");
  assert.equal(personLabel({ name: null, me: true }, 0), "You");
  assert.equal(personLabel({ name: "@ade", me: false }, 1), "@ade");
  assert.equal(personLabel({ name: null, me: false }, 2), "Friend 3");
});
