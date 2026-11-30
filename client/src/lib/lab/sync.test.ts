/**
 * Account sync rules: what a change looks like on the wire, how it is batched,
 * and when a pulled row is allowed to replace a local one.
 *
 *   npm run test:client
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PARAMS } from "./pipeline";
import type { SavedLook } from "./gallery";
import {
  batchChanges, cursorKey, isOwnEcho, lookChange, prefsWin, shouldApplyRemote,
  type LookMeta, type LookSyncChange,
} from "./sync";

const look = (over: Partial<SavedLook> = {}): SavedLook => ({
  id: "look-a",
  name: "A",
  category: "Film",
  created: 1_700_000_000_000,
  params: { ...DEFAULT_PARAMS, exposure: 0.3 },
  custom: null,
  origin: "develop",
  ...over,
});

const meta = (over: Partial<LookMeta> = {}): LookMeta => ({
  localId: "look-a",
  name: "A",
  category: "Film",
  origin: "develop",
  thumb: null,
  refThumbs: null,
  contentHash: "hash-a",
  version: 1,
  clientUpdatedAt: 1_700_000_000_001,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_002,
  deletedAt: null,
  ...over,
});

test("a live look travels as a .kinora file with its device clock", () => {
  const change = lookChange(look());
  assert.equal(change.localId, "look-a");
  assert.equal(change.deletedAt, undefined);
  assert.equal(change.clientUpdatedAt, 1_700_000_000_000);
  assert.ok(change.file);
  const file = JSON.parse(change.file);
  assert.equal(file.format, "kinora-look");
  assert.equal(file.name, "A");
  assert.equal(file.settings.exposure, 0.3);
});

test("a tombstone travels without the file again", () => {
  const at = 1_700_000_000_003;
  const change = lookChange(look({ deletedAt: at, clientUpdatedAt: at }));
  assert.equal(change.file, undefined);
  assert.equal(change.deletedAt, at);
  assert.equal(change.clientUpdatedAt, at);
});

test("changes batch at ten rows and under the request size", () => {
  const many: LookSyncChange[] = Array.from({ length: 25 }, (_, i) => ({
    localId: `l${i}`, clientUpdatedAt: i, file: "x",
  }));
  assert.deepEqual(batchChanges(many).map((b) => b.length), [10, 10, 5]);

  const big: LookSyncChange[] = Array.from({ length: 3 }, (_, i) => ({
    localId: `b${i}`, clientUpdatedAt: i, file: "x".repeat(100),
  }));
  assert.deepEqual(batchChanges(big, 10, 150).map((b) => b.length), [1, 1, 1]);
});

test("the server's echo of our own edit is recognised", () => {
  const local = look({ dirty: true, clientUpdatedAt: 10 });
  assert.equal(isOwnEcho(local, meta({ clientUpdatedAt: 10 })), true);
  assert.equal(isOwnEcho({ ...local, dirty: false }, meta({ clientUpdatedAt: 10 })), false);
  assert.equal(isOwnEcho(local, meta({ clientUpdatedAt: 11 })), false);
  assert.equal(isOwnEcho({ ...local, deletedAt: 10 }, meta({ clientUpdatedAt: 10, deletedAt: 10 })), true);
  assert.equal(isOwnEcho({ ...local, deletedAt: 10 }, meta({ clientUpdatedAt: 10 })), false);
});

test("a newer local edit is not overwritten by an older pull", () => {
  assert.equal(shouldApplyRemote(null, meta()), true);

  const dirty = look({ dirty: true, clientUpdatedAt: 20 });
  assert.equal(shouldApplyRemote(dirty, meta({ clientUpdatedAt: 19 })), false);
  assert.equal(shouldApplyRemote(dirty, meta({ clientUpdatedAt: 21 })), true);

  const clean = look({ dirty: false, serverUpdatedAt: 30, remoteHash: "hash-a" });
  assert.equal(shouldApplyRemote(clean, meta({ updatedAt: 30, contentHash: "hash-a" })), false);
  assert.equal(shouldApplyRemote(clean, meta({ updatedAt: 31, contentHash: "hash-a" })), true);
  assert.equal(shouldApplyRemote(clean, meta({ updatedAt: 30, contentHash: "hash-b" })), true);
  assert.equal(shouldApplyRemote({ ...clean, deletedAt: 1 }, meta({ updatedAt: 30, contentHash: "hash-a" })), true);
});

test("preferences only come from the account when they are newer", () => {
  const empty = { hidden: [], favs: [], categories: [] };
  assert.equal(prefsWin(empty, { ...empty, updatedAt: 5 }), true);
  assert.equal(prefsWin({ ...empty, updatedAt: 5 }, { ...empty, updatedAt: 5 }), false);
  assert.equal(prefsWin({ ...empty, updatedAt: 6 }, { ...empty, updatedAt: 5 }), false);
  assert.equal(prefsWin({ ...empty, updatedAt: 6 }, null), false);
});

test("the cursor is stored per account", () => {
  assert.equal(cursorKey(42), "kinora.looks.cursor.42");
});
