import { test } from "node:test";
import assert from "node:assert/strict";
import { choiceForTier } from "./batch";
import { DEFAULT_PHOTO_CHOICE } from "./photoexport";

test("several photos export on every plan, each held to the plan's own limits", () => {
  const full = { ...DEFAULT_PHOTO_CHOICE, size: "original" as const, depth: 16 as const };
  assert.deepEqual({ ...choiceForTier(full, "free") }, { ...full, size: "long2048", depth: 8 });
  assert.deepEqual({ ...choiceForTier(full, null) }, { ...full, size: "long2048", depth: 8 }); // signed out = Free
  assert.equal(choiceForTier({ ...full, size: "long1080" }, "free").size, "long1080");
  assert.deepEqual(choiceForTier(full, "plus"), full);
  assert.deepEqual(choiceForTier(full, "pro"), full);
});
