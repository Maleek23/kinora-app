import { test } from "node:test";
import assert from "node:assert/strict";
import { canShareFile, shareCanvasLayout, shareFile, sharePictureRect } from "./shareexport";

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

test("the composed picture fits whole above the footer, never under it", () => {
  const l = shareCanvasLayout();
  const r = sharePictureRect(l.w, l.pictureH, 1080, 1920);
  assert.deepEqual(r, { x: 54, y: 0, w: 972, h: 1728 });
  assert.ok(r.y + r.h <= l.pictureH);
});

test("shareFile calls the share sheet synchronously and reports a share", async () => {
  const file = new File(["x"], "a_share.jpg", { type: "image/jpeg" });
  let called = false;
  const nav = { canShare: () => true, share: async (_d: { files: File[] }) => { called = true; } };
  const p = shareFile(file, nav);
  assert.equal(called, true); // no await before the call: the tap's activation is still live
  assert.equal(await p, "shared");
  assert.equal(canShareFile(file, nav), true);
  assert.equal(canShareFile(file, { share: nav.share }), false);
});

test("closing the share sheet is a cancellation, not a failure or a download", async () => {
  const file = new File(["x"], "a_share.jpg", { type: "image/jpeg" });
  const abort = { share: async (_d: { files: File[] }) => { throw new DOMException("closed", "AbortError"); } };
  assert.equal(await shareFile(file, abort), "cancelled");
  const blocked = { share: async (_d: { files: File[] }) => { throw new DOMException("nope", "NotAllowedError"); } };
  await assert.rejects(shareFile(file, blocked), /nope/);
});
