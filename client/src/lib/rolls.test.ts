import { test } from "node:test";
import assert from "node:assert/strict";
import { countdown, developChoices, homeRollCards, inviteUrl, nextRollName, personLabel, rollStatus, type RollSummary } from "./rolls";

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

const roll = (o: Partial<RollSummary>): RollSummary => ({
  id: "r", name: "Roll", look: "kinora-k1", size: 24, exposed: 0, members: 2, developAt: null, developedAt: null,
  developed: false, when: null, host: false, createdAt: 0, myFrames: 0, unseen: false, ...o,
});

test("Home cards: unseen developed rolls first (newest), then rolls you haven't shot on (soonest), at most 3", () => {
  const now = 1_000_000_000;
  const cards = homeRollCards([
    roll({ id: "seen", developed: true, unseen: false, developedAt: now - 10 }),
    roll({ id: "old", name: "Old", developed: true, unseen: true, developedAt: now - 5000, exposed: 1, members: 1 }),
    roll({ id: "new", name: "Lagos", developed: true, unseen: true, developedAt: now - 100, exposed: 18, members: 4 }),
    roll({ id: "shot", developed: false, myFrames: 3, when: now + 1000 }),
    roll({ id: "full", developed: false, myFrames: 0, exposed: 24, when: now + 1000 }),
    roll({ id: "later", name: "Party", developed: false, myFrames: 0, exposed: 15, when: now + 5 * 3600_000 }),
    roll({ id: "soon", name: "Brunch", developed: false, myFrames: 0, exposed: 23, when: now + 30 * 60_000 }),
  ], now);
  assert.deepEqual(cards.map((c) => c.id), ["new", "old", "soon"]);
  assert.equal(cards[0].title, "Lagos developed");
  assert.equal(cards[0].sub, "18 frames by 4 people · See the roll");
  assert.equal(cards[1].sub, "1 frame by 1 person · See the roll");
  assert.equal(cards[2].title, "You haven't shot on Brunch yet");
  assert.equal(cards[2].sub, "1 frame left · develops in 30m");
  assert.deepEqual(cards[2].lcd, ["01", "LEFT"]);
  assert.equal(cards[0].href, "/rolls/new");

  const onlyNudge = homeRollCards([roll({ id: "x", name: "Host's", when: null, exposed: 4 })], now);
  assert.equal(onlyNudge[0].sub, "20 frames left · develops when the host says");
  assert.deepEqual(homeRollCards([], now), []);
});

test("roll-again invites come first on Home; next roll names count up", () => {
  const now = 1_000_000_000;
  const cards = homeRollCards([roll({ id: "dev", developed: true, unseen: true, developedAt: now - 1 })], now, 3, [
    { id: "inv", name: "Lagos weekend 2", look: "kinora-k1", size: 24, exposed: 3, members: 2, when: now + 2 * 3600_000, from: "Lagos weekend", by: "Ada", createdAt: now - 5 },
  ]);
  assert.deepEqual(cards.map((c) => c.kind), ["invite", "developed"]);
  assert.equal(cards[0].title, "Ada started Lagos weekend 2");
  assert.equal(cards[0].sub, "Same people as Lagos weekend · develops in 2h 0m · Join");
  assert.equal(cards[0].href, "/rolls?invite=inv");
  assert.equal(nextRollName("Ada's party"), "Ada's party 2");
  assert.equal(nextRollName("Roll 9"), "Roll 10");
});
