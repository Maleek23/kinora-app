import { test } from "node:test";
import assert from "node:assert/strict";
import { shareCanvasLayout } from "./shareexport";

test("share still is 9:16 with the picture above a footer", () => {
  const l = shareCanvasLayout();
  assert.equal(l.w, 1080);
  assert.equal(l.h, 1920);
  assert.equal(l.pictureH + l.footerH, l.h);
  assert.ok(l.footerH > 0 && l.qrSide > 0 && l.qrSide < l.footerH);
});

test("share layout scales with width and stays even", () => {
  const l = shareCanvasLayout(720);
  assert.equal(l.w % 2, 0);
  assert.equal(l.h, 1280);
  assert.equal(l.pictureH + l.footerH, l.h);
});
