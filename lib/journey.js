"use strict";

/**
 * Journey planning engine for the Indian Railways Atlas.
 *
 * Each train lists the stations it halts at with arrival and departure times
 * and the weekdays it runs.  There is no fare data, so trips are ranked purely
 * by total journey time.
 *
 * A query then
 *   1. lists every direct train between the two stations and those near them,
 *   2. runs one connection scan (see connection-scan.js) between the searched
 *      stations and one that includes the nearby ones.  Each returns every trip
 *      with changes that is quicker than the direct trains and not beaten by
 *      another trip.
 * Running days are part of the search, so a trip is only ever built from
 * trains that run on the day.  Without a date, all seven weekdays are searched
 * and each trip reports the days it is possible.
 */

const { ConnectionScan, usableEnds } = require("./connection-scan");

const MIN_TRANSFER_MINS = 40;
const MAX_CHANGES = 2;
const MAX_TOTAL_MINS = 96 * 60;
const DEFAULT_WINDOW_MINS = 24 * 60;
const MAX_RESULTS = 120;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parseClockWithDay(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?(?:\+(\d+))?/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const dayOffset = Number(match[3] || 0);
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(dayOffset)) return null;
  if (h < 0 || h > 47 || m < 0 || m > 59) return null;
  return { clock: h * 60 + m, dayOffset };
}

function clockOf(absMins) {
  return ((Math.round(absMins) % 1440) + 1440) % 1440;
}

function formatClock(absMins) {
  const mins = clockOf(absMins);
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

function dayOffsetOf(absMins) {
  return Math.floor(absMins / 1440);
}

/**
 * Turn a raw timetable row list into a clean, strictly increasing halt list.
 * Rows without usable times are ignored.  Small backwards jumps caused by
 * timetable rounding are clamped; larger ones are treated as a day rollover.
 */
function normalizeHalts(rows) {
  const stops = [];
  let prevDep = null;

  for (const row of rows || []) {
    if (!row || !row[6]) continue;
    const code = String(row[0] || "").toUpperCase();
    if (!code) continue;

    const arrInfo = parseClockWithDay(row[3]);
    const depInfo = parseClockWithDay(row[4]);
    if (!arrInfo && !depInfo) continue;

    let day = Number(row[5]);
    if (!Number.isFinite(day) || day < 1) day = 1;
    const base = (day - 1) * 1440;
    let a = arrInfo ? base + arrInfo.clock + arrInfo.dayOffset * 1440 : null;
    let d = depInfo ? base + depInfo.clock + depInfo.dayOffset * 1440 : null;
    if (a == null) a = d;
    if (d == null) d = a;
    if (d < a) d = a;

    if (prevDep != null && a < prevDep) {
      const gap = prevDep - a;
      if (gap <= 90) {
        a = prevDep;
        d = Math.max(d, a);
      } else {
        let guard = 0;
        while (a < prevDep && guard < 3) {
          a += 1440;
          d += 1440;
          guard += 1;
        }
        if (a < prevDep) continue;
      }
    }

    // Drop duplicate consecutive halts (same station visited twice) so the
    // route sequence stays usable as a transfer graph.
    if (stops.length && stops[stops.length - 1].code === code) {
      stops[stops.length - 1].arr = Math.min(stops[stops.length - 1].arr, a);
      stops[stops.length - 1].dep = Math.max(stops[stops.length - 1].dep, d);
      prevDep = stops[stops.length - 1].dep;
      continue;
    }

    stops.push({ code, arr: a, dep: d });
    prevDep = d;
  }

  return stops;
}

// A search also covers well-served stations close to the searched one.
const NEARBY_KM = 25;
const NEARBY_MIN_TRAINS = 10;
const NEARBY_MAX = 8;

function distanceKm(a, b) {
  if (a?.lat == null || a?.lon == null || b?.lat == null || b?.lon == null) return Infinity;
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371;
}

class JourneyEngine {
  constructor({ trains, schedules, stations }) {
    this.trains = trains || [];
    this.stationByCode = new Map();
    for (const s of stations || []) {
      if (s && s.code) this.stationByCode.set(String(s.code).toUpperCase(), s);
    }

    this.routes = new Map();
    this.haltTrains = new Map();

    this._buildIndexes(schedules || {});
  }

  _buildIndexes(schedules) {
    const trainByNumber = new Map();
    this.stationIds = new Map(); // code -> integer id used by the scan
    this.routeList = [];
    for (const t of this.trains) {
      if (t && t.number) trainByNumber.set(String(t.number).toUpperCase(), t);
    }

    for (const [rawNum, rows] of Object.entries(schedules)) {
      const num = String(rawNum).toUpperCase();
      // Slip-coach timetable rows duplicate a parent service and would create
      // confusing "connections" between stations in the same city.
      if (num.includes("-SLIP")) continue;
      const stops = normalizeHalts(rows);
      if (stops.length < 2) continue;

      // A train that never leaves one station is not useful for journeys.
      const distinct = new Set(stops.map((s) => s.code));
      if (distinct.size < 2) continue;

      const meta = trainByNumber.get(num) || {};
      const route = {
        number: num,
        name: meta.name || `Train ${num}`,
        type: meta.type || "",
        zone: meta.zone || "",
        from_code: meta.from_code || stops[0].code,
        from_name: meta.from_name || this._stationName(stops[0].code),
        to_code: meta.to_code || stops[stops.length - 1].code,
        to_name: meta.to_name || this._stationName(stops[stops.length - 1].code),
        distance: meta.distance || 0,
        days: Array.isArray(meta.days) ? meta.days : null,
        stops,
        index: this.routeList.length,
      };
      // Bit w is set when the train leaves its origin on weekday w.  Trains
      // without published days count as daily.
      route.mask = DAY_NAMES.reduce((m, day, w) => (route.days?.includes(day) ? m | (1 << w) : m), 0) || 127;
      for (const stop of stops) {
        if (!this.stationIds.has(stop.code)) this.stationIds.set(stop.code, this.stationIds.size);
        stop.station = this.stationIds.get(stop.code);
      }
      this.routeList.push(route);

      this.routes.set(num, route);

      const seen = new Set();
      for (let i = 0; i < stops.length; i += 1) {
        const code = stops[i].code;
        if (seen.has(code)) continue;
        seen.add(code);
        if (!this.haltTrains.has(code)) this.haltTrains.set(code, []);
        this.haltTrains.get(code).push({ num, idx: i });
      }
    }

    this.scan = new ConnectionScan(this.routeList, this.stationIds.size);
  }

  _stationName(code) {
    const s = this.stationByCode.get(code);
    return s ? s.name : code;
  }

  _stopPayload(code, absMins) {
    const station = this.stationByCode.get(code);
    return {
      code,
      name: station ? station.name : code,
      zone: station ? station.zone || "" : "",
      lon: station ? station.lon : null,
      lat: station ? station.lat : null,
      time: formatClock(absMins),
      dayOffset: dayOffsetOf(absMins),
      abs: Math.round(absMins),
    };
  }

  /**
   * Turns scan legs into the trip sent to the browser.  Times are relative to
   * midnight of the departure day.
   */
  _makeItinerary(scanLegs, shift, startAbs) {
    const legs = scanLegs.map(({ train, board, exit, dep }) => {
      const route = this.routeList[train];
      const from = route.stops[board];
      const to = route.stops[exit];
      const departAbs = dep - shift;
      const arriveAbs = departAbs + to.arr - from.dep;
      return {
        train: {
          number: route.number,
          name: route.name,
          type: route.type,
          zone: route.zone,
          from_code: route.from_code,
          from_name: route.from_name,
          to_code: route.to_code,
          to_name: route.to_name,
          distance: route.distance,
          days: route.days || null,
        },
        board: this._stopPayload(from.code, departAbs),
        alight: this._stopPayload(to.code, arriveAbs),
        departAbs,
        arriveAbs,
        durationMins: arriveAbs - departAbs,
      };
    });

    const changes = legs.slice(1).map((leg, i) => {
      const { alight } = legs[i];
      return {
        code: alight.code,
        name: alight.name,
        lon: alight.lon,
        lat: alight.lat,
        arriveAbs: alight.abs,
        departAbs: leg.departAbs,
        arrive: alight.time,
        depart: leg.board.time,
        layoverMins: leg.departAbs - alight.abs,
      };
    });
    const { departAbs } = legs[0];
    const { arriveAbs } = legs[legs.length - 1];
    const waitMins = changes.reduce((sum, c) => sum + c.layoverMins, 0);
    const numbers = legs.map((l) => l.train.number).join(">");
    return {
      // The arrival is part of the id: when a train does not run daily, the same
      // trains can mean a different wait, and so a different trip, on other days.
      id: `${numbers}|${changes.map((c) => c.code).join(">")}|${formatClock(departAbs)}|${arriveAbs}`,
      transfers: changes.length,
      legs,
      departAbs,
      arriveAbs,
      depart: formatClock(departAbs),
      arrive: formatClock(arriveAbs),
      departDayOffset: dayOffsetOf(departAbs),
      arriveDayOffset: dayOffsetOf(arriveAbs),
      durationMins: arriveAbs - departAbs,
      travelMins: arriveAbs - departAbs - waitMins,
      waitMins,
      changes,
      startAbs,
    };
  }

  /** The stations a search for `code` covers: itself first, then nearest first. */
  _nearby(code) {
    const here = this.stationByCode.get(code);
    const found = [];
    for (const [other, halts] of this.haltTrains) {
      if (other === code || halts.length < NEARBY_MIN_TRAINS) continue;
      const km = distanceKm(here, this.stationByCode.get(other));
      if (km <= NEARBY_KM) found.push({ code: other, km, trains: halts.length });
    }
    const busiest = found.sort((a, b) => b.trains - a.trains).slice(0, NEARBY_MAX);
    return [code, ...busiest.sort((a, b) => a.km - b.km).map((s) => s.code)];
  }

  /** Every direct train, as single-leg trips in the same form as the scan's. */
  _directTrips({ starts, finishes, weekday, start, windowMins, windows }) {
    const trips = [];
    const end = start + windowMins * windows;
    const calling = new Set(starts.flatMap((station) => this.scan.trainsAt[station]));
    for (const train of calling) {
      const { stops, mask } = this.routeList[train];
      const { board, leave } = usableEnds(stops, starts, finishes);
      for (const b of board) {
        const exit = leave.find((i) => i > b);
        // A later stop to board for the same exit is the better start.
        if (exit == null || board.some((i) => i > b && i < exit)) continue;
        const ride = stops[exit].arr - stops[b].dep;
        if (ride <= 0 || ride > MAX_TOTAL_MINS) continue;
        const first = Math.ceil((start - stops[b].dep) / 1440);
        for (let service = first; service * 1440 + stops[b].dep < end; service += 1) {
          if (!((mask >> ((((weekday + service) % 7) + 7) % 7)) & 1)) continue;
          const dep = service * 1440 + stops[b].dep;
          const window = Math.floor((dep - start) / windowMins);
          trips.push({ window, dep, arr: dep + ride, legs: [{ train, board: b, exit, dep }] });
        }
      }
    }
    return trips;
  }

  /**
   * One entry per trip, with the weekdays it is possible when no date was
   * given.  Duplicate timetable records (one train under two numbers, with the
   * same route ends, days and times) are shown once.
   */
  _merge(trips, { start, windowMins }, anyDay) {
    const options = new Map();
    for (const trip of trips) {
      const shift = anyDay ? trip.window * windowMins : 0;
      const option = this._makeItinerary(trip.legs, shift, start);
      const key = `${option.legs.map((l) => l.train.number).join(">")}@${option.departAbs}-${option.arriveAbs}`;
      if (!options.has(key)) options.set(key, { ...option, weekdays: new Set() });
      const weekday = (trip.window + option.departDayOffset) % 7;
      options.get(key).weekdays.add(weekday);
    }

    const shown = new Map();
    for (const { weekdays, ...option } of options.values()) {
      const days = DAY_NAMES.filter((_, w) => weekdays.has(w));
      option.days = anyDay && days.length < 7 ? days : null;
      const shape = option.legs
        .map((l) => `${l.train.from_code}>${l.board.code}>${l.alight.code}>${l.train.to_code}@${l.departAbs}-${l.arriveAbs}`)
        .join("|");
      const key = `${shape}/${option.days}`;
      if (!shown.has(key)) shown.set(key, option);
    }
    return [...shown.values()];
  }

  _rank(options) {
    return options.sort((a, b) => {
      if (a.durationMins !== b.durationMins) return a.durationMins - b.durationMins;
      if (a.transfers !== b.transfers) return a.transfers - b.transfers;
      return a.departAbs - b.departAbs;
    });
  }

  plan({ from, to, date = null, departMin = 0, windowMins = DEFAULT_WINDOW_MINS, directOnly = false } = {}) {
    const fromCode = String(from || "").toUpperCase();
    const toCode = String(to || "").toUpperCase();
    if (!fromCode || !toCode) {
      return { error: "Both origin and destination are required.", code: 400 };
    }
    if (fromCode === toCode) {
      return { error: "Origin and destination are the same station.", code: 400 };
    }
    if (!this.haltTrains.has(fromCode)) {
      return { error: `No scheduled services found at ${fromCode}.`, code: 404 };
    }
    if (!this.haltTrains.has(toCode)) {
      return { error: `No scheduled services found at ${toCode}.`, code: 404 };
    }

    let dayOfWeek = null;
    if (date) {
      const parts = String(date).split("-").map(Number);
      if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
        dayOfWeek = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
      }
    }

    let startAbs = Number(departMin);
    if (!Number.isFinite(startAbs)) startAbs = 0;
    startAbs = Math.max(0, Math.min(1439, Math.round(startAbs)));

    let window = Number(windowMins);
    if (!Number.isFinite(window)) window = DEFAULT_WINDOW_MINS;
    window = Math.max(60, Math.min(48 * 60, Math.round(window)));

    // Trips may also use nearby stations.  Between stations this close,
    // "nearby" would mean the other end.
    const short =
      distanceKm(this.stationByCode.get(fromCode), this.stationByCode.get(toCode)) <= 2 * NEARBY_KM;
    const fromCodes = short ? [fromCode] : this._nearby(fromCode);
    const toCodes = short ? [toCode] : this._nearby(toCode);

    // Without a date, search each weekday as a day of its own.
    const anyDay = dayOfWeek == null;
    const windows = anyDay ? 7 : 1;
    if (anyDay) window = 1440;
    const times = { weekday: dayOfWeek ?? 0, start: startAbs, windowMins: window, windows };
    // No changing at the ends, nor next to the start: the train caught there is
    // already offered from that nearby station.
    const idsOf = (codes) => codes.map((code) => this.stationIds.get(code));
    const between = (startCodes, finishCodes) => {
      const noChange = new Uint8Array(this.stationIds.size);
      for (const id of idsOf([...fromCodes, ...finishCodes])) noChange[id] = 1;
      return { starts: idsOf(startCodes), finishes: idsOf(finishCodes), noChange, ...times };
    };
    const isExact = ({ legs }) => {
      const last = legs[legs.length - 1];
      return (
        this.routeList[legs[0].train].stops[legs[0].board].code === fromCode &&
        this.routeList[last.train].stops[last.exit].code === toCode
      );
    };
    // The quickest of `trips` in each window, or the overall maximum.
    const quickest = (trips) => {
      const mins = new Array(windows).fill(MAX_TOTAL_MINS);
      for (const t of trips) mins[t.window] = Math.min(mins[t.window], t.arr - t.dep);
      return mins;
    };

    // Direct trains first: they decide how quick a trip with changes must be.
    const wide = between(fromCodes, toCodes);
    const direct = this._directTrips(wide);
    const withChanges = (query, rivals) => {
      const found = this.scan.search({
        ...query, limits: quickest(rivals), maxChanges: MAX_CHANGES, transferMins: MIN_TRANSFER_MINS,
      });
      // A second change is only worth it when it beats the best single change.
      const best = quickest(found.filter((t) => t.legs.length === 2));
      return found.filter((t) => t.legs.length === 2 || t.arr - t.dep < best[t.window]);
    };
    const trips = [...direct];
    if (!directOnly) {
      // The searched stations matter most: a trip between them only has to beat
      // the direct trains between them, even if a direct train to a nearby
      // station is quicker.  Trips through nearby stations have to beat them all.
      trips.push(...withChanges(between([fromCode], [toCode]), direct.filter(isExact)));
      if (fromCodes.length + toCodes.length > 2) {
        trips.push(...withChanges(wide, direct).filter((t) => !isExact(t)));
      }
    }

    const results = this._rank(this._merge(trips, times, anyDay)).slice(0, MAX_RESULTS);

    // How far each end of a trip is from the station that was searched.
    const away = (stop, code) =>
      stop.code === code
        ? 0
        : Math.max(1, Math.round(distanceKm(this.stationByCode.get(code), stop)));
    for (const { legs } of results) {
      legs[0].board.awayKm = away(legs[0].board, fromCode);
      legs[legs.length - 1].alight.awayKm = away(legs[legs.length - 1].alight, toCode);
    }

    const fastest = results.length ? results[0] : null;

    return {
      from: this._stationPayload(fromCode),
      to: this._stationPayload(toCode),
      nearby: { from: fromCodes.slice(1), to: toCodes.slice(1) },
      date,
      dayOfWeek,
      departMin: startAbs,
      departTime: formatClock(startAbs),
      windowMins: window,
      minTransferMins: MIN_TRANSFER_MINS,
      directOnly,
      counts: {
        direct: results.filter((o) => o.transfers === 0).length,
        oneChange: results.filter((o) => o.transfers === 1).length,
        twoChange: results.filter((o) => o.transfers === 2).length,
        total: results.length,
      },
      fastest: fastest
        ? {
            id: fastest.id,
            durationMins: fastest.durationMins,
            transfers: fastest.transfers,
            depart: fastest.depart,
            arrive: fastest.arrive,
            departDayOffset: fastest.departDayOffset,
            arriveDayOffset: fastest.arriveDayOffset,
          }
        : null,
      options: results,
    };
  }

  _stationPayload(code) {
    const s = this.stationByCode.get(code);
    return {
      code,
      name: s ? s.name : code,
      zone: s ? s.zone || "" : "",
      state: s ? s.state || "" : "",
      lon: s ? s.lon : null,
      lat: s ? s.lat : null,
      tier: s ? s.tier : null,
    };
  }
}

module.exports = { JourneyEngine };
