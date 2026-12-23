"use strict";

/**
 * Backward profile connection scan.
 *
 * The timetable is one flat list of connections (a train moving from one halt
 * to the next), sorted by clock time.  Reading it from the latest departure to
 * the earliest means that when a connection is reached, everything that can
 * happen after it is already known.  Each connection then has three choices:
 *
 *   get off      its next halt is the destination
 *   stay on      the train already has a best way to finish
 *   change       the next halt has a profile of later departures
 *
 * and the best of them extends the profile of the station it leaves from.
 *
 * A profile keeps only useful departures: an entry is added when it arrives
 * strictly earlier than every later departure, so a profile is a stack with
 * both departure and arrival times falling towards the top.  One pass returns
 * every trip not beaten on departure, arrival and number of changes at once.
 */

const DAY = 1440;
const NEVER = 0x3fffffff;

class ConnectionScan {
  /** `routes`: [{ stops: [{ station, arr, dep }], mask }], station = integer id,
   *  mask bit w = the train leaves its origin on weekday w (0 = Sunday). */
  constructor(routes, stationCount) {
    this.stationCount = stationCount;
    this.routes = routes;
    this.masks = Uint8Array.from(routes, (r) => r.mask);

    const order = [];
    routes.forEach(({ stops }, train) => {
      for (let i = 0; i + 1 < stops.length; i += 1) order.push([stops[i].dep % DAY, i, train]);
    });
    // Within one minute a train's own connections must stay in running order.
    order.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

    const n = order.length;
    this.size = n;
    this.clock = new Int16Array(n);
    this.stop = new Int16Array(n);
    this.train = new Int32Array(n);
    this.day = new Int8Array(n); // days since the train left its origin
    this.ride = new Int32Array(n);
    this.from = new Int32Array(n);
    this.to = new Int32Array(n);
    this.span = 0;
    this.trainsAt = Array.from({ length: stationCount }, () => []); // station -> trains
    routes.forEach(({ stops }, train) => {
      for (const station of new Set(stops.map((x) => x.station))) this.trainsAt[station].push(train);
    });
    order.forEach(([clock, i, train], c) => {
      const a = routes[train].stops[i];
      const b = routes[train].stops[i + 1];
      this.clock[c] = clock;
      this.stop[c] = i;
      this.train[c] = train;
      this.day[c] = Math.floor(a.dep / DAY);
      this.ride[c] = b.arr - a.dep;
      this.from[c] = a.station;
      this.to[c] = b.station;
      this.span = Math.max(this.span, this.day[c]);
    });

    this._entries(1 << 16);
  }

  _entries(capacity) {
    for (const name of ["eDep", "eArr", "eTrain", "eBoard", "eExit", "eNext", "eBelow"]) {
      const grown = new Int32Array(capacity);
      if (this[name]) grown.set(this[name]);
      this[name] = grown;
    }
    this.capacity = capacity;
  }

  /**
   * starts, finishes: stations where a trip may start or finish, best first.
   *   See usableEnds for which of them each train may use.
   * noChange[station]: 1 where changing trains is not allowed (both ends).
   * start, windowMins, windows: departures are wanted in `windows` consecutive
   *   windows; a trip only competes with trips in its own window.
   * limits[window]: a trip must take less than this many minutes.
   *
   * Returns [{ window, dep, arr, legs: [{ train, board, exit, dep }] }].
   */
  search({ starts, finishes, noChange, weekday, start, windowMins, windows, limits, maxChanges, transferMins }) {
    const levels = maxChanges + 1;
    const longest = Math.max(...limits);
    if (!(longest > 0)) return [];
    const end = start + windowMins * windows;
    const horizon = end + longest;
    const lastDay = Math.floor(horizon / DAY);
    const trains = this.masks.length;

    // Top of each station's profile, per number of changes left.
    const top = new Int32Array(this.stationCount * levels).fill(-1);
    const isStart = new Uint8Array(this.stationCount);
    for (const station of starts) isStart[station] = 1;
    const isFinish = new Uint8Array(this.stationCount);
    for (const station of finishes) isFinish[station] = 1;
    const ends = new Array(trains);
    // A train with several stops to board at gets a second set of labels, used
    // only for boarding there and forgotten at each such stop.  That way a
    // trip never rides past a better start than the one it began at.
    const second = new Int32Array(trains);
    let seconds = 0;
    for (const station of [...starts, ...finishes]) {
      for (const t of this.trainsAt[station]) {
        if (ends[t]) continue;
        ends[t] = usableEnds(this.routes[t].stops, starts, finishes);
        if (ends[t].board.length > 1) second[t] = trains + seconds++;
      }
    }

    // Best way to finish from each running train, per number of changes left.
    const rows = trains + seconds;
    const runs = (lastDay + this.span + 1) * rows;
    const tArr = new Int32Array(runs * levels).fill(NEVER);
    const tExit = new Int32Array(runs * levels);
    const tNext = new Int32Array(runs * levels);

    const { clock, stop, train, day, ride, from, to, masks } = this;
    let count = 0;

    for (let d = lastDay; d >= 0; d -= 1) {
      const base = d * DAY;
      for (let c = this.size - 1; c >= 0; c -= 1) {
        const dep = base + clock[c];
        if (dep >= horizon) continue;
        if (dep < start) break;
        const t = train[c];
        const service = d - day[c];
        if (!((masks[t] >> ((((weekday + service) % 7) + 7) % 7)) & 1)) continue;

        const arr = dep + ride[c];
        const u = from[c];
        const v = to[c];
        const canChange = !noChange[v];
        const finishing = isFinish[v] && ends[t].leave.includes(stop[c] + 1);
        const starting = isStart[u];
        const boarding = starting && dep < end && ends[t].board.includes(stop[c]);
        const window = starting ? Math.floor((dep - start) / windowMins) : 0;
        const limit = starting ? limits[window] : longest;
        const firstRow = (service + this.span) * rows;

        for (let row = t; ; row = second[t]) {
          const run = (firstRow + row) * levels;
          const useful = starting ? boarding && (row >= trains || !second[t]) : !noChange[u] && row < trains;
          for (let k = 0; k < levels; k += 1) {
            const slot = run + k;
            if (k === 0) {
              if (finishing && arr <= tArr[slot]) {
                tArr[slot] = arr;
                tExit[slot] = stop[c] + 1;
                tNext[slot] = -1;
              }
            } else {
              if (canChange) {
                let e = top[v * levels + k - 1];
                while (e >= 0 && this.eDep[e] < arr + transferMins) e = this.eBelow[e];
                if (e >= 0 && this.eArr[e] < tArr[slot]) {
                  tArr[slot] = this.eArr[e];
                  tExit[slot] = stop[c] + 1;
                  tNext[slot] = e;
                }
              }
              // Never use a change that gains nothing.
              if (tArr[slot - 1] <= tArr[slot]) {
                tArr[slot] = tArr[slot - 1];
                tExit[slot] = tExit[slot - 1];
                tNext[slot] = tNext[slot - 1];
              }
            }

            const best = tArr[slot];
            if (!useful || best - dep >= limit) continue;
            const at = u * levels + k;
            let below = top[at];
            // Trips in a later window are kept, but do not compete with this one.
            if (below >= 0 && !(starting && Math.floor((this.eDep[below] - start) / windowMins) !== window)) {
              if (this.eArr[below] <= best) continue;
              if (this.eDep[below] === dep) below = this.eBelow[below];
            }
            if (count === this.capacity) this._entries(this.capacity * 2);
            this.eDep[count] = dep;
            this.eArr[count] = best;
            this.eTrain[count] = t;
            this.eBoard[count] = stop[c];
            this.eExit[count] = tExit[slot];
            this.eNext[count] = tNext[slot];
            this.eBelow[count] = below;
            top[at] = count;
            count += 1;
          }
          if (row >= trains) {
            if (starting && ends[t].board.includes(stop[c])) tArr.fill(NEVER, run, run + levels);
            break;
          }
          if (!second[t]) break;
        }
      }
    }

    return this._collect(isStart, top, levels, start, windowMins);
  }

  /** Reads the finished profiles of the start stations, best trips only. */
  _collect(isStart, top, levels, start, windowMins) {
    const trips = [];
    for (let station = 0; station < this.stationCount; station += 1) {
      if (!isStart[station]) continue;
      for (let k = 0; k < levels; k += 1) {
        for (let e = top[station * levels + k]; e >= 0; e = this.eBelow[e]) {
          const legs = [];
          for (let x = e; x >= 0; x = this.eNext[x]) {
            legs.push({
              train: this.eTrain[x], board: this.eBoard[x], exit: this.eExit[x], dep: this.eDep[x],
            });
          }
          // A profile also repeats trips with fewer changes; count each once.
          if (legs.length !== k + 1) continue;
          const dep = this.eDep[e];
          trips.push({ window: Math.floor((dep - start) / windowMins), dep, arr: this.eArr[e], legs });
        }
      }
    }
    return paretoTrips(trips);
  }
}

/**
 * Where one train may start and finish trips, as stop indexes.  `starts` and
 * `finishes` list stations best first.  A stop is left out when the train
 * calls at a better start before it, or a better finish after it: that better
 * station can then be used with the same train.
 */
function usableEnds(stops, starts, finishes) {
  const board = [];
  const leave = [];
  let best = Infinity;
  stops.forEach(({ station }, i) => {
    const rank = starts.indexOf(station);
    if (rank >= 0 && rank <= best) board.push(i);
    if (rank >= 0) best = Math.min(best, rank);
  });
  best = Infinity;
  for (let i = stops.length - 1; i >= 0; i -= 1) {
    const rank = finishes.indexOf(stops[i].station);
    if (rank >= 0 && rank <= best) leave.unshift(i);
    if (rank >= 0) best = Math.min(best, rank);
  }
  return { board, leave };
}

/** Drops trips beaten by one that leaves no earlier, arrives no later and has
 *  no more changes, within the same window. */
function paretoTrips(trips) {
  trips.sort((a, b) =>
    b.window - a.window || a.legs.length - b.legs.length || b.dep - a.dep || a.arr - b.arr);
  const kept = [];
  for (const trip of trips) {
    const beaten = kept.some((o) =>
      o.window === trip.window && o.legs.length <= trip.legs.length && o.dep >= trip.dep && o.arr <= trip.arr);
    if (!beaten) kept.push(trip);
  }
  return kept;
}

module.exports = { ConnectionScan, paretoTrips, usableEnds };
