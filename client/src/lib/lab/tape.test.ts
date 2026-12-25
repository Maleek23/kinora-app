import { test } from "node:test";
import assert from "node:assert/strict";
import { LOOKS, pickLook, DEFAULT_PARAMS } from "./pipeline";
import { decodeRecipe, encodeRecipe } from "./recipecode";
import { showsEffects, withLookEffects } from "./effectthumb";
import { textureState } from "./texture";
import { tapeCanWrite, tapeDate, tapeLines } from "./tape";

test("the recorder can write its text for every month and day", () => {
  for (let m = 1; m <= 12; m++) for (let d = 1; d <= 31; d++) {
    const s = tapeDate(`2026-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
    assert.ok(tapeCanWrite(s), s);
  }
  assert.ok(tapeCanWrite("PLAY >") && tapeCanWrite("SP"));
  assert.equal(tapeDate("2026-12-05"), "DEC.  5 2026");
});

test("a frame holds 480 lines, more when it is tall", () => {
  assert.equal(tapeLines(1920, 1080), 480);
  assert.ok(tapeLines(1080, 1920) > 600 && tapeLines(1080, 1920) <= 720);
});

test("VHS is a tape, and leaving it takes the tape off", () => {
  const vhs = { ...DEFAULT_PARAMS, ...pickLook(DEFAULT_PARAMS, "style-vhs") };
  assert.ok((vhs.tape ?? 0) > 0.5 && vhs.tapeText === "play" && showsEffects(vhs));
  const next = { ...vhs, ...pickLook(vhs, "film-p400") };
  assert.ok(!next.tape && !next.tapeText && !showsEffects(next));
  assert.equal(textureState(DEFAULT_PARAMS).tape, 0);
});

test("a recipe code carries the tape", () => {
  const r = decodeRecipe(encodeRecipe({ look: "film-p400", tape: 0.4, tapeText: "date" })).params;
  assert.ok(Math.abs((r.tape ?? 0) - 0.4) < 1e-6 && r.tapeText === "date");
});

test("every template and mood still names real looks", () => {
  for (const id of ["style-vhs", "style-hi8", "style-dv"]) assert.ok(LOOKS.some(l => l.id === id), id);
});

test("a preview that only names the look still shows its effects, unless they were turned off", () => {
  assert.ok(showsEffects(withLookEffects({ ...DEFAULT_PARAMS, look: "style-vhs" })));
  assert.ok(showsEffects(withLookEffects({ ...DEFAULT_PARAMS, look: "body-pocket-ccd" })));
  assert.ok(!showsEffects(withLookEffects({ ...DEFAULT_PARAMS, look: "style-vhs", tape: 0 })));
  assert.ok(!showsEffects(withLookEffects({ ...DEFAULT_PARAMS, look: "film-p400" })));
});
