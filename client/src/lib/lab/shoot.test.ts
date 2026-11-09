/**
 * ラボ時間 (lab time): when a roll comes back, where it is, and the countdown.
 *
 *   npm run test:client
 */
process.env.TZ = "Asia/Tokyo";
import { test } from "node:test";
import assert from "node:assert/strict";
import { developNow, finishLabRoll, labCountdown, labReadyAt, labReadyLabel, rollHidden, rollStage, type LabRoll } from "./shoot";

const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const roll = (labTime: LabRoll["labTime"], extra: Partial<LabRoll> = {}): LabRoll =>
  ({ id: "r1", name: "Test roll", look: "kinora-k1", size: 24, count: 24, labTime, started: at(2026, 4, 1, 9), ...extra });

test("now: ready the moment it's finished", () => {
  const t = at(2026, 4, 1, 15, 30);
  assert.equal(labReadyAt("now", t), t);
  assert.equal(labReadyAt(undefined, t), t);
});

test("1 hour: exactly an hour later", () => {
  const t = at(2026, 4, 1, 23, 40);
  assert.equal(labReadyAt("1h", t), t + 3600_000);
});

test("overnight: 7:00 the next morning, local time", () => {
  assert.equal(labReadyAt("overnight", at(2026, 4, 1, 21, 15)), at(2026, 4, 2, 7));
  assert.equal(labReadyAt("overnight", at(2026, 4, 1, 7, 0)), at(2026, 4, 2, 7)); // at 7:00 sharp it's tomorrow's
  assert.equal(labReadyAt("overnight", at(2026, 4, 1, 12)), at(2026, 4, 2, 7));
  // finished after midnight: this morning's 7:00 is the next one
  assert.equal(labReadyAt("overnight", at(2026, 4, 2, 1, 30)), at(2026, 4, 2, 7));
  // month and year ends
  assert.equal(labReadyAt("overnight", at(2026, 4, 30, 22)), at(2026, 5, 1, 7));
  assert.equal(labReadyAt("overnight", at(2026, 12, 31, 23)), at(2027, 1, 1, 7));
});

test("overnight keeps 7:00 across a daylight-saving change", () => {
  process.env.TZ = "America/New_York";
  try {
    // clocks go forward at 2:00 on 8 March 2026: the night is an hour shorter
    const t = at(2026, 3, 7, 22);
    const ready = labReadyAt("overnight", t);
    assert.equal(new Date(ready).getHours(), 7);
    assert.equal(new Date(ready).getDate(), 8);
    assert.equal(ready - t, 8 * 3600_000);
  } finally { process.env.TZ = "Asia/Tokyo"; }
});

test("stages: shooting, at the lab, developed", () => {
  const start = at(2026, 4, 1, 10);
  assert.equal(rollStage(undefined, start), "developed"); // rolls from before lab time
  assert.equal(rollStage(roll("now"), start), "developed");
  assert.equal(rollStage(roll("1h", { count: 5 }), start), "shooting");
  const done = finishLabRoll(roll("1h"), start);
  assert.equal(done.readyAt, start + 3600_000);
  assert.equal(rollStage(done, start + 59 * 60_000), "lab");
  assert.equal(rollHidden(done, start + 59 * 60_000), true);
  assert.equal(rollStage(done, start + 3600_000), "developed");
  assert.equal(rollHidden(done, start + 3600_000), false);
});

test("develop now: the escape hatch ends the wait at once, for free", () => {
  const t = at(2026, 4, 1, 22);
  const waiting = finishLabRoll(roll("overnight"), t);
  assert.equal(rollStage(waiting, t + 60_000), "lab");
  const early = developNow(waiting, t + 60_000);
  assert.equal(early.developedEarly, true);
  assert.equal(rollStage(early, t + 60_000), "developed");
  assert.equal(early.finishedAt, t);
});

test("countdown and ready labels", () => {
  const now = at(2026, 4, 1, 22);
  assert.equal(labCountdown(now + 42 * 60_000, now), "42 min");
  assert.equal(labCountdown(now + 65 * 60_000, now), "1 h 05 min");
  assert.equal(labCountdown(now + 120 * 60_000, now), "2 h");
  assert.equal(labCountdown(now + 20_000, now), "under a minute");
  assert.equal(labCountdown(now - 1, now), "ready");
  assert.match(labReadyLabel(at(2026, 4, 2, 7), now), /^tomorrow at /);
  assert.match(labReadyLabel(now + 3600_000, at(2026, 4, 1, 10)), /^today at /);
});
