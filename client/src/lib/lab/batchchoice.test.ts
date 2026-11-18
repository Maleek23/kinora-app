import { test } from "node:test";
import assert from "node:assert/strict";
import { choiceForTier } from "./batch";
import { DEFAULT_PHOTO_CHOICE } from "./photoexport";

test("several photos export on every plan at full size and 16-bit (nothing held back)", () => {
  const full = { ...DEFAULT_PHOTO_CHOICE, size: "original" as const, depth: 16 as const };
  for (const t of ["free", "plus", "pro", null] as const) assert.deepEqual(choiceForTier(full, t), full, String(t));
  assert.equal(choiceForTier({ ...full, size: "long1080" }, "free").size, "long1080"); // a smaller size you picked stays
});
