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
