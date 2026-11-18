import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTrips, epoch, km, type TripPhoto } from "./build";
import { CITIES } from "./cities";

const at = (d: string, h: number, m = 0) => `${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`;
let n = 0;
const ph = (d: string, h: number, m: number, lat: number, lng: number, tz?: string): TripPhoto => ({ id: `p${++n}`, at: at(d, h, m), tz, lat, lng });

// 20 everyday photos at home in London
const home = Array.from({ length: 20 }, (_, i) => ph(`2026-09-${String(1 + i).padStart(2, "0")}`, 12, 0, 51.5072 + i * 0.001, -0.1276));
// A Kyoto and Osaka trip: two days, then home
const kyoto = [
  ph("2026-10-12", 9, 0, 35.0116, 135.7681, "+09:00"), ph("2026-10-12", 9, 20, 35.0118, 135.7683, "+09:00"),
  ph("2026-10-12", 14, 0, 34.9671, 135.7727, "+09:00"), ph("2026-10-12", 14, 10, 34.9672, 135.7728, "+09:00"),
  ph("2026-10-13", 10, 0, 34.6937, 135.5023, "+09:00"), ph("2026-10-13", 10, 30, 34.6939, 135.5025, "+09:00"),
];
// A second, separate trip a month later in Lisbon
const lisbon = [ph("2026-11-14", 11, 0, 38.7223, -9.1393, "+00:00"), ph("2026-11-14", 11, 5, 38.7224, -9.1394, "+00:00"), ph("2026-11-15", 18, 0, 38.7225, -9.1395, "+00:00")];

test("trips leave out home and split on long gaps, newest first", () => {
  const trips = buildTrips([...home, ...kyoto, ...lisbon], CITIES);
  assert.equal(trips.length, 2);
  assert.equal(trips[0].ids.length, 3);
  assert.equal(trips[1].ids.length, 6);
  assert.equal(trips[1].start, "2026-10-12");
  assert.equal(trips[1].end, "2026-10-13");
});

test("days follow the camera's wall clock and places cluster by distance and time", () => {
  const [t] = buildTrips([...home, ...kyoto], CITIES);
  assert.deepEqual(t.days.map((d) => d.day), ["2026-10-12", "2026-10-13"]);
  assert.equal(t.places.length, 3);
  assert.deepEqual(t.places.map((p) => p.ids.length), [2, 2, 2]);
  assert.equal(t.places[0].name, "Kyoto");
  assert.equal(t.places[2].name, "Osaka");
  assert.equal(t.sub, "Japan");
  assert.match(t.title, /Kyoto/);
});

test("photos without a clear home still make trips; too few photos make none", () => {
  assert.equal(buildTrips(kyoto, CITIES).length, 1);
  assert.equal(buildTrips(kyoto.slice(0, 2), CITIES).length, 0);
});

test("time zones: offsets order photos by real time", () => {
  assert.equal(epoch({ at: "2026-10-12T09:00:00", tz: "+09:00" }), Date.UTC(2026, 9, 12, 0, 0, 0));
  assert.equal(epoch({ at: "2026-10-12T09:00:00", tz: "-05:00" }), Date.UTC(2026, 9, 12, 14, 0, 0));
  assert.ok(Math.abs(km({ lat: 35.0116, lng: 135.7681 }, { lat: 34.6937, lng: 135.5023 }) - 42.7) < 2);
});

test("photos with no location become a trip from their time zone, and a named place maps it", async () => {
  const { buildZoneTrips, homeOffsets, placeTrip, fmtOffset } = await import("./build");
  const tokyo = ["2026-10-19T21:43:17", "2026-10-19T21:43:20", "2026-10-19T21:43:38", "2026-10-20T14:10:00", "2026-10-20T15:02:00", "2026-10-24T20:01:00", "2026-10-24T20:05:00"]
    .map((at, i) => ({ id: `t${i}`, at, tz: "+09:00" }));
  const home = [{ id: "h1", at: "2026-04-26T01:53:03", tz: "-06:00" }, { id: "h2", at: "2026-04-26T01:53:10", tz: "-06:00" }, { id: "h3", at: "2026-06-18T19:02:46", tz: "-05:00" }];
  const lone = [{ id: "x1", at: "2025-11-26T11:55:05", tz: "+03:00" }];
  const trips = buildZoneTrips([...home, ...tokyo, ...lone], ["-06:00", "-05:00"]);
  assert.equal(trips.length, 1, "home photos and a single away photo are not trips");
  const t = trips[0];
  assert.equal(t.zone, "+09:00"); assert.equal(t.start, "2026-10-19"); assert.equal(t.end, "2026-10-24");
  assert.equal(t.ids.length, 7); assert.equal(t.days.length, 3); assert.equal(t.places.length, 0);
  assert.match(t.title, /UTC\+9/); assert.match(t.sub, /Japan/);
  const placed = placeTrip(t, { n: "Tokyo", c: "Japan", lat: 35.68, lng: 139.69 });
  assert.equal(placed.title, "Tokyo"); assert.equal(placed.places.length, 3); assert.equal(placed.places[0].lat, 35.68);
  assert.equal(fmtOffset(-360), "-06:00"); assert.equal(fmtOffset(330), "+05:30");
  assert.ok(homeOffsets().every((o) => /^[+-]\d{2}:\d{2}$/.test(o)));
});

test("photos with no zone join a trip shot on the same camera a few days later", async () => {
  const { buildZoneTrips } = await import("./build");
  const zoned = ["2026-10-19T21:43:17", "2026-10-19T21:43:20", "2026-10-19T21:43:38"].map((at, i) => ({ id: `z${i}`, at, tz: "+09:00", cam: "AC004" }));
  const loose = ["2026-10-20T14:10:00", "2026-10-20T15:02:00", "2026-10-24T20:01:00", "2026-10-24T20:05:00"].map((at, i) => ({ id: `l${i}`, at, cam: "AC004" }));
  const otherCam = [{ id: "o1", at: "2026-10-21T10:00:00", cam: "Canon EOS R50" }];
  const muchLater = [{ id: "m1", at: "2026-11-15T10:00:00", cam: "AC004" }];
  const [t] = buildZoneTrips([...zoned, ...loose, ...otherCam, ...muchLater], ["-06:00", "-05:00"]);
  assert.equal(t.ids.length, 7); assert.equal(t.start, "2026-10-19"); assert.equal(t.end, "2026-10-24");
  assert.ok(!t.ids.includes("o1") && !t.ids.includes("m1"));
});
