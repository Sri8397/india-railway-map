"use strict";

// Checks the connection scan against a brute-force search that tries every
// possible trip on small random timetables.  Usage: node scripts/test_connection_scan.js [rounds] [seed]

const { ConnectionScan, paretoTrips } = require("../lib/connection-scan");

let seed = 20261223;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1));

function timetable(stations) {
  return Array.from({ length: pick(3, 14) }, () => {
    let time = pick(0, 1439);
    const stops = [];
    for (let i = pick(2, 6); i > 0; i -= 1) {
      let station = pick(0, stations - 1);
      if (stops.length && stops[stops.length - 1].station === station) station = (station + 1) % stations;
      const arr = time;
      const dep = arr + (random() < 0.3 ? 0 : pick(1, 90));
      stops.push({ station, arr, dep });
      time = dep + (random() < 0.05 ? 0 : pick(5, 900));
    }
    return { stops, mask: random() < 0.4 ? 127 : pick(1, 127) };
  });
}

function bruteForce(routes, q) {
  const trips = [];
  const longest = Math.max(...q.limits);
  const extend = (station, ready, legs) => {
    routes.forEach(({ stops, mask }, train) => {
      stops.forEach((stop, board) => {
        if (stop.station !== station || board === stops.length - 1) return;
        // Not when the train called at a better start earlier.
        const rank = q.starts.indexOf(station);
        if (!legs.length && stops.slice(0, board).some((s) => q.starts.indexOf(s.station) >= 0 && q.starts.indexOf(s.station) < rank)) return;
        for (let service = -8; service <= 24; service += 1) {
          const dep = service * 1440 + stop.dep;
          if (dep < ready || !((mask >> ((((q.weekday + service) % 7) + 7) % 7)) & 1)) continue;
          if (!legs.length && dep >= q.start + q.windowMins * q.windows) continue;
          const first = legs.length ? legs[0].dep : dep;
          const window = Math.floor((first - q.start) / q.windowMins);
          for (let exit = board + 1; exit < stops.length; exit += 1) {
            const arr = service * 1440 + stops[exit].arr;
            if (arr - first >= Math.min(longest, q.limits[window])) break;
            // Nor past a stop that is a better or equal start.
            const passed = stops.slice(board + 1, exit).some((s) => q.starts.indexOf(s.station) >= 0 && q.starts.indexOf(s.station) <= rank);
            if (!legs.length && passed) break;
            const next = [...legs, { train, board, exit, dep }];
            const goal = q.finishes.indexOf(stops[exit].station);
            const better = stops.slice(exit + 1).some((s) => q.finishes.indexOf(s.station) >= 0 && q.finishes.indexOf(s.station) < goal);
            if (goal >= 0 && !better) trips.push({ window, dep: first, arr, legs: next });
            if (next.length <= q.maxChanges && !q.noChange[stops[exit].station]) {
              extend(stops[exit].station, arr + q.transferMins, next);
            }
          }
        }
      });
    });
  };
  for (const s of q.starts) extend(s, q.start, []);
  return paretoTrips(trips);
}

const signature = (trips) =>
  [...new Set(trips.map((t) => `${t.window}:${t.dep}-${t.arr}/${t.legs.length}`))].sort().join(" ");

function valid(routes, q, trip) {
  return trip.legs.every(({ train, board, exit, dep }, i) => {
    const { stops, mask } = routes[train];
    const service = (dep - stops[board].dep) / 1440;
    const arr = dep + stops[exit].arr - stops[board].dep;
    const next = trip.legs[i + 1];
    if (!Number.isInteger(service) || !((mask >> ((((q.weekday + service) % 7) + 7) % 7)) & 1)) return false;
    if (!next) return arr === trip.arr && q.finishes.includes(stops[exit].station);
    return routes[next.train].stops[next.board].station === stops[exit].station && next.dep - arr >= q.transferMins;
  });
}

const rounds = Number(process.argv[2]) || 3000;
seed += Number(process.argv[3]) || 0;
let found = 0;
for (let round = 0; round < rounds; round += 1) {
  const stations = pick(4, 8);
  const routes = timetable(stations);
  const noChange = new Uint8Array(stations);
  const starts = [[0], [0, 2], [0, 2, 4 % stations]][pick(0, 2)].filter((s, i, all) => all.indexOf(s) === i);
  const finishes = random() < 0.5 ? [1] : [1, 3];
  for (const s of [...starts, ...finishes]) noChange[s] = 1;
  const windows = random() < 0.7 ? 1 : 3;
  const q = {
    starts, finishes, noChange,
    weekday: pick(0, 6), start: random() < 0.6 ? 0 : pick(1, 1439), windowMins: 1440, windows,
    limits: Array.from({ length: windows }, () => pick(600, 4000)),
    maxChanges: pick(0, 3), transferMins: 40,
  };
  const got = new ConnectionScan(routes, stations).search(q);
  const want = bruteForce(routes, q);
  found += want.length;
  if (signature(got) !== signature(want) || !got.every((t) => valid(routes, q, t))) {
    console.error(`Round ${round} differs\n scan  ${signature(got)}\n brute ${signature(want)}`);
    console.error(JSON.stringify({ routes, q }));
    process.exit(1);
  }
}
console.log(`${rounds} random timetables, ${found} best trips: scan and brute force agree.`);
