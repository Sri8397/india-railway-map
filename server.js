const http = require("http");
const fs = require("fs");
const path = require("path");
const url = require("url");
const { execFile } = require("child_process");
const { createAi, AiError } = require("./lib/ai");
const { JourneyEngine } = require("./lib/journey");
const { createVisits } = require("./lib/visits");
const { pack, unpack, PackedLines } = require("./lib/packed-lines");
const { pageInfo, withPageInfo, sitemap, robots } = require("./lib/page-info");
const { dueTrains, startTimetableUpdater } = require("./lib/timetable-updater");

// Private settings, such as the AI token, may be kept in a .env file.
if (fs.existsSync(path.join(__dirname, ".env"))) process.loadEnvFile(path.join(__dirname, ".env"));

const PORT = Number(process.env.PORT) || 3456;
// A hosted copy needs HOST=0.0.0.0; on its own the server is for this computer only.
const HOST = process.env.HOST || "127.0.0.1";
// The public address, for search engines and link previews. Render sets its own.
const SITE_URL = (process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || `http://${HOST}:${PORT}`).replace(/\/+$/, "");
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DIST_DIR = path.join(ROOT, "dist");
// Everything the running server saves. A hosted copy points SAVED_DIR at its
// permanent disk; scripts/scrape_trains.py reads the same setting.
const SAVED_DIR = path.resolve(ROOT, process.env.SAVED_DIR || "saved");
fs.mkdirSync(SAVED_DIR, { recursive: true });

// Load pre-processed station & train search datasets into memory
const stations = JSON.parse(
  fs.readFileSync(path.join(ROOT, "server_data", "stations.json"), "utf8")
);
const allTrains = JSON.parse(
  fs.readFileSync(path.join(ROOT, "server_data", "trains.json"), "utf8")
);
for (const t of allTrains) {
  t.path = pack(t.coords);
  delete t.coords;
}
// Slip coaches are parts of a parent train, not separate services.
const trains = allTrains.filter((t) => !/slip/i.test(String(t.number || "")));
if (trains.length !== allTrains.length) {
  console.log(`Hiding ${allTrains.length - trains.length} slip-coach records`);
}
const schedulesPath = path.join(ROOT, "server_data", "schedules.json");
const schedulesByTrain = fs.existsSync(schedulesPath)
  ? JSON.parse(fs.readFileSync(schedulesPath, "utf8"))
  : {};
const osmSegmentsPath = path.join(ROOT, "server_data", "osm_segments.json");
const osmSegments = new PackedLines(
  fs.existsSync(osmSegmentsPath) ? JSON.parse(fs.readFileSync(osmSegmentsPath, "utf8")) : {}
);

// Lazily built journey-planning engine.  It is rebuilt after a background
// station scrape adds new timetable data to the in-memory schedule map.
let journeyEngine = null;
let journeyCache = new Map();
let trainDaysMtime = 0;

function getJourneyEngine() {
  // The running-day scraper updates raw_data/train_days.json incrementally.
  // Pick up new data without requiring a server restart.
  try {
    const cachePath = path.join(ROOT, "raw_data", "train_days.json");
    if (fs.existsSync(cachePath)) {
      const mtime = fs.statSync(cachePath).mtimeMs;
      if (mtime !== trainDaysMtime) {
        attachTrainDays();
        journeyEngine = null;
        journeyCache = new Map();
      }
    }
  } catch (_) {}

  if (!journeyEngine) {
    journeyEngine = new JourneyEngine({
      trains,
      schedules: schedulesByTrain,
      stations,
    });
    journeyCache = new Map();
  }
  return journeyEngine;
}

function fmtCoord4(pt) {
  return `${Number(pt[0]).toFixed(4)},${Number(pt[1]).toFixed(4)}`;
}

/**
 * Parse a timetable clock value such as "03:05", "03:05:00" or "03:05+1".
 * The optional "+N" suffix means the time belongs to N days after the train's
 * first day; overnight services use it instead of (or alongside) a day column.
 */
function parseScheduleClock(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?(?:\+(\d+))?/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const dayOffset = Number(match[3] || 0);
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(dayOffset)) return null;
  if (h < 0 || h > 47 || m < 0 || m > 59) return null;
  return {
    clock: h * 60 + m,
    dayOffset,
    text: `${String(h % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
  };
}

/**
 * Total scheduled run time for a train. Most rows already carry a reliable
 * duration in trains.json, but a handful of overnight services encode the
 * arrival day as "+1"/"+2" and their stored duration was computed without it.
 */
function effectiveTrainDurationMins(train) {
  const stored = (Number(train.duration_h) || 0) * 60 + (Number(train.duration_m) || 0);
  const dep = parseScheduleClock(train.departure);
  const arr = parseScheduleClock(train.arrival);
  if (dep && arr && (dep.dayOffset || arr.dayOffset)) {
    let mins = arr.clock + arr.dayOffset * 1440 - (dep.clock + dep.dayOffset * 1440);
    if (mins <= 0) mins += 1440;
    if (mins > 0 && mins <= 7 * 24 * 60) return mins;
  }
  return stored;
}

function trainDurationInfo(train) {
  const mins = effectiveTrainDurationMins(train);
  return {
    mins,
    h: Math.floor(mins / 60),
    m: mins % 60,
  };
}

function expandTrainCoords(train) {
  const raw = unpack(train.path);
  if (raw.length < 2) return raw;
  if (!osmSegments.size) return raw;
  const isVb = train.type === "VB" || train.type === "VBS";

  const out = [];
  for (let i = 0; i < raw.length - 1; i++) {
    const a = raw[i];
    const b = raw[i + 1];
    const ax = Number(a[0].toFixed(4));
    const ay = Number(a[1].toFixed(4));
    const bx = Number(b[0].toFixed(4));
    const by = Number(b[1].toFixed(4));
    if (ax === bx && ay === by) continue;

    if (isVb && Math.hypot(bx - ax, by - ay) < 0.008) {
      const prev = out[out.length - 1];
      if (!prev || prev[0] !== ax || prev[1] !== ay) out.push([ax, ay]);
      out.push([bx, by]);
      continue;
    }

    const forward = ax < bx || (ax === bx && ay <= by);
    const p0 = forward ? [ax, ay] : [bx, by];
    const p1 = forward ? [bx, by] : [ax, ay];
    const key = `${fmtCoord4(p0)}|${fmtCoord4(p1)}`;
    const seg = osmSegments.get(key);

    if (seg && seg.length >= 2) {
      const pts = forward ? seg : seg.slice().reverse();
      for (let j = 0; j < pts.length; j++) {
        const pt = pts[j];
        const prev = out[out.length - 1];
        if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
          out.push(pt);
        }
      }
    } else {
      const prev = out[out.length - 1];
      if (!prev || prev[0] !== ax || prev[1] !== ay) out.push([ax, ay]);
      out.push([bx, by]);
    }
  }
  return out.length >= 2 ? out : raw;
}


// Find the station dataset entries that lie on (or very close to) a train's
// route polyline. Used when the timetable has no usable intermediate stations.
function matchStationsAlongRoute(coords, maxDistDeg = 0.025, limit = 800) {
  const found = new Map();
  for (let i = 0; i < coords.length; i++) {
    const lon = Number(coords[i][0]);
    const lat = Number(coords[i][1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const gx = Math.round(lon * 20);
    const gy = Math.round(lat * 20);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = stationGrid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const station of bucket) {
          const d = Math.hypot(station.lon - lon, station.lat - lat);
          if (d > maxDistDeg) continue;
          const prev = found.get(station.code);
          if (!prev || d < prev.dist) {
            found.set(station.code, { station, idx: i, dist: d });
          }
        }
      }
    }
    if (found.size >= limit) break;
  }
  return Array.from(found.values()).sort((a, b) => a.idx - b.idx).slice(0, limit);
}

// Merge route-matched stations into a (possibly sparse) timetable so the train
// details panel always lists the intermediate stations the train runs through.
function enrichStopsWithRouteStations(
  scheduleStops,
  routeCoords,
  { promoteUntimed = true, routeStationsAsPassing = false, maxDistDeg = 0.025 } = {}
) {
  const enriched = scheduleStops.map((st, i) => {
    const stCopy = { ...st };
    // A timetable without usable times only gives us a route sequence: treat
    // its untimed station rows as inferred stops so they stay visible instead
    // of being hidden away as "passing" stations.
    const isEndpoint = i === 0 || i === scheduleStops.length - 1;
    if (
      promoteUntimed &&
      !isEndpoint &&
      stCopy.has_station &&
      stCopy.lon != null &&
      stCopy.lat != null &&
      !stCopy.arrival &&
      !stCopy.departure
    ) {
      stCopy.is_stop = true;
      stCopy.inferred = true;
    }
    return stCopy;
  });
  const hasCoord = (st) => st.lon != null && st.lat != null;

  // Approximate every timetable stop's position along the route, walking
  // forward so stops keep their timetable order even when the line doubles back.
  const routeIdx = new Array(enriched.length).fill(null);
  let cursor = 0;
  for (let i = 0; i < enriched.length; i++) {
    const st = enriched[i];
    if (!hasCoord(st)) continue;
    let bestIdx = cursor;
    let bestD = Infinity;
    for (let j = cursor; j < routeCoords.length; j++) {
      const dx = routeCoords[j][0] - st.lon;
      const dy = routeCoords[j][1] - st.lat;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        bestIdx = j;
      }
    }
    if (Number.isFinite(bestD)) {
      cursor = bestIdx;
      routeIdx[i] = bestIdx;
    }
  }

  // Interpolate positions for stops without coordinates between their timed
  // neighbours, and pin the first/last stops to the ends of the route.
  if (routeIdx.length) {
    // The timetable itself is in travel order, so anchor its endpoints to the
    // start/end of the polyline and interpolate everything in between.
    routeIdx[0] = -1;
    routeIdx[routeIdx.length - 1] = routeCoords.length;
  }
  let prevPos = 0;
  let prevIdx = -1;
  for (let i = 0; i < enriched.length; i++) {
    if (routeIdx[i] != null) {
      prevPos = i;
      prevIdx = routeIdx[i];
      continue;
    }
    let nextPos = enriched.length - 1;
    let nextIdx = routeCoords.length;
    for (let j = i + 1; j < enriched.length; j++) {
      if (routeIdx[j] != null) {
        nextPos = j;
        nextIdx = routeIdx[j];
        break;
      }
    }
    const span = Math.max(1, nextPos - prevPos);
    routeIdx[i] = prevIdx + ((nextIdx - prevIdx) * (i - prevPos)) / span;
  }

  const existing = new Set(enriched.map((st) => String(st.code).toUpperCase()));
  const merged = enriched.map((st, i) => ({ stop: st, idx: routeIdx[i], inferred: false }));

  // Skip duplicate/co-located station records (e.g. CSMT and CSTM) and stops
  // that are already in the timetable, so a fallback group never repeats a
  // station the panel already lists.
  const placedCoords = enriched
    .filter((st) => st.lon != null && st.lat != null)
    .map((st) => [st.lon, st.lat]);
  const dedupeDistSq = 0.0008 * 0.0008;

  for (const hit of matchStationsAlongRoute(routeCoords, maxDistDeg)) {
    const code = String(hit.station.code).toUpperCase();
    if (existing.has(code)) continue;
    const lon = hit.station.lon;
    const lat = hit.station.lat;
    const tooClose = placedCoords.some(
      ([plon, plat]) => (plon - lon) ** 2 + (plat - lat) ** 2 < dedupeDistSq
    );
    if (tooClose) continue;
    existing.add(code);
    placedCoords.push([lon, lat]);
    merged.push({
      idx: hit.idx + 0.5,
      inferred: true,
      stop: {
        code: hit.station.code,
        name: hit.station.name,
        zone: hit.station.zone || "",
        lon,
        lat,
        arrival: null,
        departure: null,
        day: null,
        is_stop: !routeStationsAsPassing,
        halt_mins: 0,
        has_station: true,
        inferred: true,
      },
    });
  }

  merged.sort((a, b) => a.idx - b.idx || Number(a.inferred) - Number(b.inferred));
  return merged.map((entry) => entry.stop);
}

function computeHaltMins(arr, dep) {
  const arrival = parseScheduleClock(arr);
  const departure = parseScheduleClock(dep);
  if (!arrival || !departure) return 0;
  if (arrival.clock === departure.clock && arrival.dayOffset === departure.dayOffset) return 0;
  let diff = departure.clock - arrival.clock + (departure.dayOffset - arrival.dayOffset) * 1440;
  if (diff < 0) diff += 1440;
  return diff;
}

const stationByCode = new Map();
for (const s of stations) {
  if (s.code) stationByCode.set(s.code.toUpperCase(), s);
}

const trainByNumber = new Map();
for (const t of trains) {
  if (t.number) trainByNumber.set(t.number.toUpperCase(), t);
}

// Index trains passing near each station (within ~0.02 deg) in addition to origin/dest
const trainsByStation = new Map();
for (const s of stations) {
  trainsByStation.set(s.code, new Set(s.train_numbers || []));
}

// Pre-build a spatial bucket index (0.05 deg grid) for fast passing-train lookup
const stationGrid = new Map();
for (const s of stations) {
  const gx = Math.round(s.lon * 20);
  const gy = Math.round(s.lat * 20);
  const key = `${gx},${gy}`;
  if (!stationGrid.has(key)) stationGrid.set(key, []);
  stationGrid.get(key).push(s);
}

for (const t of trains) {
  for (const [lon, lat] of unpack(t.path)) {
    const gx = Math.round(lon * 20);
    const gy = Math.round(lat * 20);
    const bucket = stationGrid.get(`${gx},${gy}`);
    if (!bucket) continue;
    for (const s of bucket) {
      if (Math.abs(s.lon - lon) < 0.02 && Math.abs(s.lat - lat) < 0.02) {
        trainsByStation.get(s.code).add(t.number);
      }
    }
  }
}

for (const [tnum, entries] of Object.entries(schedulesByTrain)) {
  for (const entry of entries) {
    const scode = entry[0];
    if (trainsByStation.has(scode)) {
      trainsByStation.get(scode).add(tnum);
    }
  }
}

// Station code -> train number -> timetable row at that station. Built lazily
// because schedules can be extended at runtime by background scrapes.
let scheduleStopIndex = null;
function getScheduleStopIndex() {
  if (scheduleStopIndex) return scheduleStopIndex;
  const index = new Map();
  for (const [tnum, entries] of Object.entries(schedulesByTrain)) {
    for (const entry of entries) {
      const scode = String(entry[0] || "").toUpperCase();
      if (!scode) continue;
      let byTrain = index.get(scode);
      if (!byTrain) index.set(scode, (byTrain = new Map()));
      const prev = byTrain.get(tnum);
      // If a train has multiple rows for the same station, prefer the one
      // that marks an actual halt over a non-stopping pass row.
      if (!prev || (!prev[6] && entry[6])) byTrain.set(tnum, entry);
    }
  }
  scheduleStopIndex = index;
  return index;
}

const SCRAPE_TTL_SEC = 24 * 60 * 60;
const STATION_CACHE_PATH = path.join(SAVED_DIR, "station_scrape_cache.json");
const SCRAPED_TRAINS_PATH = path.join(SAVED_DIR, "scraped_trains.json");
const inFlightStationScrapes = new Set();
const inFlightTrainScrapes = new Set();
const trainScrapeQueue = [];
let trainScrapeActive = false;
const scrapedTrainTimes = new Map();
const scrapedTrainDays = new Map();
const TRAIN_SCRAPE_TTL_SEC = 24 * 60 * 60;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`Could not read ${path.basename(file)}: ${err.message}`);
    return {};
  }
}

function isStationFresh24h(code) {
  const cache = readJson(STATION_CACHE_PATH);
  const lastTs = cache[code] || 0;
  const nowSec = Math.floor(Date.now() / 1000);
  return nowSec - lastTs < SCRAPE_TTL_SEC;
}

/**
 * ConfirmTkt numbers the day of a stop by its departure, ours by its arrival:
 * they differ when a train halts over midnight.
 */
function scheduleTimes(st) {
  const arr = st.arr || "";
  const dep = st.dep || "";
  const overMidnight = arr && dep && dep < arr;
  return overMidnight ? [arr, `${dep}+1`, Math.max(1, (st.day || 1) - 1)] : [arr, dep, st.day || 1];
}

/** Takes scraped timetables, keyed by train number, into use. */
function mergeScrapedIntoMemory(records) {
  let merged = 0;

  for (const [num, sc] of Object.entries(records)) {
    if (/slip/i.test(num)) continue;
    if (!sc || !Array.isArray(sc.stops) || sc.stops.length < 2) continue;
    const key = num.toUpperCase();
    if (sc.scraped_at_ts) scrapedTrainTimes.set(key, Number(sc.scraped_at_ts) || 0);
    if (sc.days) scrapedTrainDays.set(key, sc.days);
    const existing = trainByNumber.get(key);
    const coords = [];
    for (const st of sc.stops) {
      const sObj = stationByCode.get((st.code || "").toUpperCase());
      if (sObj) {
        const pt = [sObj.lon, sObj.lat];
        const prev = coords[coords.length - 1];
        if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) coords.push(pt);
      }
    }

    const stationClose = (a, b) => {
      const sa = stationByCode.get(String(a || "").toUpperCase());
      const sb = stationByCode.get(String(b || "").toUpperCase());
      return Boolean(sa && sb && Math.hypot(sa.lon - sb.lon, sa.lat - sb.lat) < 0.05);
    };
    const sameFrom =
      existing &&
      (existing.from_code === sc.from_code || stationClose(existing.from_code, sc.from_code));
    const sameTo =
      existing &&
      (existing.to_code === sc.to_code || stationClose(existing.to_code, sc.to_code));
    const useExistingCoords =
      existing &&
      existing.type &&
      (existing.type === "VB" ||
        existing.type === "VBS" ||
        (sameFrom && sameTo && existing.path.length / 2 >= coords.length));

    const finalPath = useExistingCoords ? existing.path : pack(coords);
    if (finalPath.length < 4) continue;

    const fromSt = stationByCode.get((sc.from_code || "").toUpperCase());
    const rec = {
      number: num,
      name: existing && (existing.type === "VB" || existing.type === "VBS") ? existing.name : sc.name,
      type: existing && (existing.type === "VB" || existing.type === "VBS") ? existing.type : sc.type,
      zone: (existing && existing.zone) || (fromSt && fromSt.zone) || "",
      from_code: sc.from_code,
      from_name: sc.from_name,
      to_code: sc.to_code,
      to_name: sc.to_name,
      departure: sc.departure || "",
      arrival: sc.arrival || "",
      duration_h: sc.duration_h || 0,
      duration_m: sc.duration_m || 0,
      distance: sc.distance || 0,
      classes: (existing && existing.classes) || "",
      return_train: (existing && existing.return_train) || "",
      path: finalPath,
    };
    if (sc.days) rec.days = sc.days;

    if (existing) {
      Object.assign(existing, rec);
    } else {
      trains.push(rec);
      trainByNumber.set(key, rec);
    }

    // The bundled Vande Bharat times are only replaced by dated, newer ones.
    if (sc.scraped_at_ts || !(existing && (existing.type === "VB" || existing.type === "VBS"))) {
      schedulesByTrain[key] = sc.stops.map((st) => {
        const scode = (st.code || "").toUpperCase();
        const sObj = stationByCode.get(scode);
        return [
          scode,
          (sObj && sObj.name) || st.name || scode,
          (sObj && sObj.zone) || "",
          ...scheduleTimes(st),
          1,
        ];
      });
    }

    for (const st of sc.stops) {
      const scode = (st.code || "").toUpperCase();
      if (trainsByStation.has(scode)) {
        trainsByStation.get(scode).add(num);
      }
    }
    merged++;
  }
  if (merged > 0) {
    scheduleStopIndex = null;
    journeyEngine = null;
    journeyCache = new Map();
  }
  return merged;
}

// Merge any previously scraped trains cached on disk at startup
mergeScrapedIntoMemory(readJson(SCRAPED_TRAINS_PATH));

// Attach weekly running days where known (ConfirmTkt scrape + Vande Bharat source).
function attachTrainDays() {
  const byNumber = new Map();
  const normalise = (days) => {
    if (!Array.isArray(days) || !days.length) return null;
    const order = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const clean = order.filter((d) => days.map((x) => String(x).slice(0, 3)).includes(d));
    return clean.length ? clean : null;
  };

  try {
    const ivbPath = path.join(ROOT, "raw_data", "ivb", "timetables.json");
    if (fs.existsSync(ivbPath)) {
      const ivb = JSON.parse(fs.readFileSync(ivbPath, "utf8"));
      for (const [num, train] of Object.entries(ivb.trains || {})) {
        const days = normalise(train.days);
        if (days) byNumber.set(String(num).toUpperCase(), days);
      }
    }
  } catch (_) {}

  try {
    const cachePath = path.join(ROOT, "raw_data", "train_days.json");
    if (fs.existsSync(cachePath)) {
      const cache = JSON.parse(fs.readFileSync(cachePath, "utf8"));
      for (const [num, days] of Object.entries(cache)) {
        const clean = normalise(days);
        if (clean) byNumber.set(String(num).toUpperCase(), clean);
      }
    }
  } catch (_) {}

  // Days read along with a newer timetable win.
  for (const [num, days] of scrapedTrainDays) byNumber.set(num, days);

  try {
    const cachePath = path.join(ROOT, "raw_data", "train_days.json");
    trainDaysMtime = fs.existsSync(cachePath) ? fs.statSync(cachePath).mtimeMs : 0;
  } catch (_) {
    trainDaysMtime = 0;
  }

  let attached = 0;
  for (const t of trains) {
    const days = byNumber.get(String(t.number).toUpperCase());
    if (days) {
      t.days = days;
      attached += 1;
    }
  }
  console.log(`Running days loaded for ${attached} trains`);
}

attachTrainDays();

/** Runs the scraper in a process of its own and resolves to its JSON summary. */
function runScraper(args, timeout) {
  return new Promise((resolve, reject) => {
    execFile(
      "python3",
      [path.join(ROOT, "scripts", "scrape_trains.py"), ...args],
      { cwd: ROOT, timeout, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return reject(new Error(err.killed ? "took too long" : "the update script failed"));
        try {
          resolve(JSON.parse(stdout.trim()));
        } catch (_) {
          reject(new Error("the update script gave no result"));
        }
      }
    );
  });
}

function maybeStartBackgroundScrape(code) {
  if (!/^[A-Z0-9]{1,8}$/.test(code)) return false;
  if (inFlightStationScrapes.has(code) || isStationFresh24h(code)) return false;

  inFlightStationScrapes.add(code);
  runScraper(["--station", code, "--quiet"], 45000)
    .then((summary) => mergeScrapedIntoMemory(summary.records))
    .catch(() => {})
    .finally(() => inFlightStationScrapes.delete(code));
  return true;
}

function isTrainFresh24h(num) {
  const ts = scrapedTrainTimes.get(String(num).toUpperCase()) || 0;
  return Math.floor(Date.now() / 1000) - ts < TRAIN_SCRAPE_TTL_SEC;
}

function startNextTrainScrape() {
  if (trainScrapeActive) return;
  const key = trainScrapeQueue.shift();
  if (!key) return;
  trainScrapeActive = true;
  runScraper(["--trains", key, "--force", "--quiet"], 45000)
    .then((summary) => mergeScrapedIntoMemory(summary.records))
    .catch(() => {})
    .finally(() => {
      trainScrapeActive = false;
      inFlightTrainScrapes.delete(key);
      startNextTrainScrape();
    });
}

function maybeStartTrainScrape(num) {
  const key = String(num).toUpperCase();
  if (!/^[A-Z0-9-]{2,12}$/.test(key)) return false;
  if (inFlightTrainScrapes.has(key) || isTrainFresh24h(key)) return false;

  trainScrapeQueue.push(key);
  inFlightTrainScrapes.add(key);
  startNextTrainScrape();
  return true;
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".geojson": "application/geo+json; charset=utf-8",
  ".pmtiles": "application/octet-stream",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-cache",
  });
  res.end(body);
}

function sendText(req, res, type, text) {
  res.writeHead(200, {
    "Content-Type": `${type}; charset=utf-8`,
    "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-cache",
  });
  res.end(req.method === "HEAD" ? undefined : text);
}

/** The Brotli copy that `npm run build` made, if the browser takes it and it is up to date. */
function compressedCopy(req, filePath, stat) {
  if (!/\bbr\b/.test(req.headers["accept-encoding"] || "")) return null;
  const base = filePath.startsWith(PUBLIC_DIR + path.sep) ? PUBLIC_DIR : DIST_DIR;
  const copy = path.join(DIST_DIR, "compressed", `${path.relative(base, filePath)}.br`);
  try {
    const copyStat = fs.statSync(copy);
    return copyStat.mtimeMs >= stat.mtimeMs ? { path: copy, size: copyStat.size } : null;
  } catch (_) {
    return null;
  }
}

function serveFile(req, res, filePath) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not Found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const total = stat.size;
    const range = req.headers.range;

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        res.writeHead(416, { "Content-Range": `bytes */${total}` });
        res.end();
        return;
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
      if (start > end || start >= total) {
        res.writeHead(416, { "Content-Range": `bytes */${total}` });
        res.end();
        return;
      }

      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=3600",
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    const copy = compressedCopy(req, filePath, stat);
    // A weak tag: the plain file and its compressed copy hold the same thing.
    const etag = `W/"${total.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
    const headers = {
      ETag: etag,
      Vary: "Accept-Encoding",
      "Accept-Ranges": "bytes",
      "Content-Type": contentType,
      "Cache-Control":
        path.dirname(filePath) === path.join(DIST_DIR, "assets")
          ? "public, max-age=31536000, immutable" // the name changes with the contents
          : path.basename(filePath) === "rail_patches.geojson"
          ? "no-cache"
          : ext === ".pmtiles" || ext === ".geojson"
          ? "public, max-age=3600"
          : "no-cache",
    };
    if ((req.headers["if-none-match"] || "").split(/,\s*/).includes(etag)) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    if (copy) headers["Content-Encoding"] = "br";
    res.writeHead(200, { ...headers, "Content-Length": copy ? copy.size : total });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(copy ? copy.path : filePath).pipe(res);
  });
}

// Unique visitors are counted as browsers: a cookie marks one already counted,
// so only the total is stored, nothing about who visited.
const visits = createVisits({
  url: process.env.TURSO_DATABASE_URL,
  token: process.env.TURSO_AUTH_TOKEN,
  file: path.join(SAVED_DIR, "visits.json"),
});

async function countVisit(req, res) {
  try {
    const counted = (req.headers.cookie || "").split(/;\s*/).includes(`${visits.cookie}=1`);
    const visitors = req.method === "POST" && !counted ? await visits.add() : await visits.read();
    // Renewed on every visit, so a returning browser stays counted once.
    if (req.method === "POST") {
      res.setHeader("Set-Cookie", `${visits.cookie}=1; Max-Age=34560000; Path=/; SameSite=Lax; HttpOnly`);
    }
    sendJson(res, 200, { visitors });
  } catch (err) {
    console.error("Visitor count failed:", err.message);
    sendJson(res, 503, { error: "The visitor count is not available." });
  }
}

/** Every station along a train's route, with times where it stops, and the route line. */
function trainStops(train) {
  const scheduled = schedulesByTrain[String(train.number).toUpperCase()];
  const routeCoords = expandTrainCoords(train);
  let stops = [];
  if (Array.isArray(scheduled) && scheduled.length > 0) {
    stops = scheduled.map(([code, sname, szone, arr, dep, day, isStop]) => {
      const st = stationByCode.get(code);
      const arrInfo = parseScheduleClock(arr);
      const depInfo = parseScheduleClock(dep);
      const baseDay = Math.max(1, Number(day) || 1);
      const arrivalDay = arrInfo
        ? baseDay + arrInfo.dayOffset
        : depInfo
        ? baseDay + depInfo.dayOffset
        : null;
      const departureDay = depInfo ? baseDay + depInfo.dayOffset : arrivalDay;
      return {
        code,
        name: st ? st.name : sname || code,
        zone: st ? st.zone : szone || "",
        lon: st ? st.lon : null,
        lat: st ? st.lat : null,
        arrival: arrInfo ? arrInfo.text : null,
        departure: depInfo ? depInfo.text : null,
        day: arrivalDay != null ? arrivalDay : departureDay,
        arrivalDay,
        departureDay,
        is_stop: Boolean(isStop),
        halt_mins: isStop ? computeHaltMins(arr, dep) : 0,
        has_station: Boolean(st),
      };
    });
  }

  // Fallback: the timetable is missing, has no usable times, or lists only
  // its commercial stops without any intermediate/pass-through stations.
  // Match the stations that actually sit along the route so the details panel
  // still lists what the train runs through.
  const timedUsableStops = stops.filter(
    (st) =>
      st.is_stop &&
      st.lon != null &&
      st.lat != null &&
      (st.arrival || st.departure)
  ).length;
  const passingStops = stops.filter((st) => !st.is_stop).length;
  if (stops.length < 2 || timedUsableStops < 2) {
    stops = enrichStopsWithRouteStations(stops, routeCoords, {
      promoteUntimed: true,
      routeStationsAsPassing: false,
    });
  } else if (passingStops === 0) {
    stops = enrichStopsWithRouteStations(stops, routeCoords, {
      promoteUntimed: false,
      routeStationsAsPassing: true,
      maxDistDeg: 0.008,
    });
  }
  return { stops, routeCoords };
}

/** The best 8 stations for a name or code typed in lower case. */
function searchStations(q) {
  const matchedStations = [];
  for (const s of stations) {
    const code = s.code.toLowerCase();
    const name = s.name.toLowerCase();
    if (code === q || code.startsWith(q) || name.includes(q)) {
      const score =
        (code === q ? 1000 : code.startsWith(q) ? 500 : name.startsWith(q) ? 300 : 100) +
        (5 - s.tier) * 40 +
        Math.min(s.od, 100);
      matchedStations.push({ ...s, _score: score });
    }
  }
  matchedStations.sort((a, b) => b._score - a._score);
  return matchedStations.slice(0, 8);
}

function buildStationPayload(code) {
  const station = stationByCode.get(code);
  if (!station) return null;

  const trainNums = Array.from(trainsByStation.get(code) || []);
  const stopIndex = getScheduleStopIndex().get(code) || new Map();
  const stationTrains = trainNums
    .map((n) => trainByNumber.get(n.toUpperCase()))
    .filter(Boolean)
    .map((t) => {
      const isOrig = t.from_code.toUpperCase() === code;
      const isDest = t.to_code.toUpperCase() === code;
      const stopRow = stopIndex.get(String(t.number).toUpperCase());
      // Only list trains that actually halt here (or start/end here). Trains
      // whose route merely runs past the station are not station services.
      const haltsHere = isOrig || isDest || Boolean(stopRow && stopRow[6]);
      if (!haltsHere) return null;
      const role = isOrig && isDest ? "origin" : isOrig ? "origin" : isDest ? "destination" : "passing";
      const duration = trainDurationInfo(t);
      return {
        number: t.number,
        name: t.name,
        type: t.type,
        zone: t.zone,
        from_code: t.from_code,
        from_name: t.from_name,
        to_code: t.to_code,
        to_name: t.to_name,
        departure: t.departure,
        arrival: t.arrival,
        duration_h: duration.h,
        duration_m: duration.m,
        duration_mins: duration.mins,
        distance: t.distance,
        classes: t.classes,
        return_train: t.return_train,
        role,
        is_endpoint: isOrig || isDest,
      };
    })
    .filter(Boolean)
    .sort((a, b) => Number(b.is_endpoint) - Number(a.is_endpoint) || b.distance - a.distance);

  return {
    station,
    train_count: stationTrains.length,
    trains: stationTrains,
  };
}

const ai = createAi({
  account: process.env.CLOUDFLARE_ACCOUNT_ID,
  token: process.env.CLOUDFLARE_API_TOKEN,
  model: process.env.CLOUDFLARE_MODEL || undefined,
  searchStations,
  planTrips: ({ from, to, date, directOnly }) =>
    getJourneyEngine().plan({ from, to, date, departMin: 0, windowMins: 24 * 60, directOnly }),
  trainInfo: (number) => {
    const train = trainByNumber.get(number);
    return train ? { train, stops: trainStops(train).stops } : null;
  },
  stationInfo: buildStationPayload,
});

/** Reads a small JSON body. */
async function readBody(req, limit = 16 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new AiError(413, "That is too long.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) || {};
  } catch {
    throw new AiError(400, "That request could not be read.");
  }
}

async function handleAi(req, res, pathname) {
  try {
    if (pathname === "/api/ai") return sendJson(res, 200, { enabled: ai.enabled });
    if (req.method !== "POST") throw new AiError(405, "Send this as a POST request.");
    // A page on another site cannot send JSON here without asking first, so it cannot use up the limit.
    if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) throw new AiError(415, "Send JSON.");
    const body = await readBody(req);
    // Behind a host such as Render, every visitor arrives from the host's own address. Render's
    // network, Cloudflare, sets the first header itself; visitors can write the second one. The
    // limit for the whole site holds either way.
    const address = req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || req.socket.remoteAddress;
    const visitor = String(address || "").split(",")[0].trim();
    if (pathname === "/api/ai/search") return sendJson(res, 200, await ai.search(body.text, visitor));
    if (pathname === "/api/ai/chat") return sendJson(res, 200, await ai.chat(body.messages, visitor));
    throw new AiError(404, "Unknown API endpoint");
  } catch (err) {
    if (!(err instanceof AiError)) console.error(err);
    if (res.headersSent || res.destroyed) return res.destroy();
    sendJson(res, err instanceof AiError ? err.status : 500, {
      error: err instanceof AiError ? err.message : "Something went wrong. Please try again.",
    });
  }
}

function handleApi(req, res, parsedUrl) {
  const pathname = parsedUrl.pathname;

  if (pathname === "/api/visits") return countVisit(req, res);
  if (pathname === "/api/ai" || pathname.startsWith("/api/ai/")) return handleAi(req, res, pathname);

  if (pathname === "/api/journey") {
    const q = parsedUrl.query || {};
    const from = String(q.from || "").trim().toUpperCase();
    const to = String(q.to || "").trim().toUpperCase();
    const departMatch = /^(\d{1,2}):(\d{2})/.exec(String(q.depart || ""));
    let departMin = 0;
    if (departMatch) {
      const h = Number(departMatch[1]);
      const m = Number(departMatch[2]);
      if (h >= 0 && h <= 47 && m >= 0 && m <= 59) {
        departMin = (h % 24) * 60 + m;
      }
    }
    const today = (() => {
      const d = new Date();
      const pad = (n) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    })();
    // "any" searches all seven weekdays.
    const date = q.date === "any" ? null : /^\d{4}-\d{2}-\d{2}$/.test(String(q.date || "")) ? String(q.date) : today;
    const windowMins = Number(q.window) || 24 * 60;
    const directOnly = q.direct === "1" || q.direct === "true";
    const cacheKey = `${from}|${to}|${date}|${departMin}|${windowMins}|${directOnly ? 1 : 0}`;

    if (journeyCache.has(cacheKey)) {
      const cached = journeyCache.get(cacheKey);
      if (cached.ok) return sendJson(res, 200, cached.payload);
    }

    const result = getJourneyEngine().plan({
      from,
      to,
      date,
      departMin,
      windowMins,
      directOnly,
    });

    if (result.error) {
      return sendJson(res, result.code || 400, { error: result.error });
    }

    for (const { train } of result.options.flatMap((o) => o.legs)) {
      train.checkedAt = scrapedTrainTimes.get(String(train.number).toUpperCase()) || null;
    }
    result.date = date;
    result.generatedAt = new Date().toISOString();

    journeyCache.set(cacheKey, { ok: true, payload: result });
    if (journeyCache.size > 80) {
      const oldest = journeyCache.keys().next().value;
      journeyCache.delete(oldest);
    }
    return sendJson(res, 200, result);
  }

  if (pathname === "/api/search") {
    const q = (parsedUrl.query.q || "").trim().toLowerCase();
    if (!q) {
      return sendJson(res, 200, { stations: [], trains: [] });
    }

    const matchedTrains = [];
    for (const t of trains) {
      const num = t.number.toLowerCase();
      const name = t.name.toLowerCase();
      if (
        num.startsWith(q) ||
        name.includes(q) ||
        t.from_code.toLowerCase() === q ||
        t.to_code.toLowerCase() === q
      ) {
        const score =
          (num === q ? 1000 : num.startsWith(q) ? 600 : name.startsWith(q) ? 300 : 100) +
          (t.distance || 0) * 0.05;
        matchedTrains.push({
          number: t.number,
          name: t.name,
          type: t.type,
          zone: t.zone,
          from_code: t.from_code,
          from_name: t.from_name,
          to_code: t.to_code,
          to_name: t.to_name,
          distance: t.distance,
          _score: score,
        });
      }
    }
    matchedTrains.sort((a, b) => b._score - a._score);

    return sendJson(res, 200, {
      stations: searchStations(q),
      trains: matchedTrains.slice(0, 8),
    });
  }

  if (pathname.startsWith("/api/station/")) {
    const code = decodeURIComponent(pathname.slice("/api/station/".length)).toUpperCase();
    if (!stationByCode.has(code)) return sendJson(res, 404, { error: "Station not found" });

    if (!parsedUrl.query.poll) {
      maybeStartBackgroundScrape(code);
    }

    const payload = buildStationPayload(code);
    return sendJson(res, 200, {
      ...payload,
      refreshing: inFlightStationScrapes.has(code),
    });
  }

  if (pathname.startsWith("/api/train/")) {
    const num = decodeURIComponent(pathname.slice("/api/train/".length)).toUpperCase();
    const train = trainByNumber.get(num);
    if (!train) return sendJson(res, 404, { error: "Train not found" });

    if (!parsedUrl.query.poll) {
      maybeStartTrainScrape(num);
    }

    const { stops, routeCoords } = trainStops(train);
    const duration = trainDurationInfo(train);
    return sendJson(res, 200, {
      refreshing: inFlightTrainScrapes.has(num),
      train: {
        number: train.number,
        name: train.name,
        type: train.type,
        zone: train.zone,
        from_code: train.from_code,
        from_name: train.from_name,
        to_code: train.to_code,
        to_name: train.to_name,
        departure: train.departure,
        arrival: train.arrival,
        duration_h: duration.h,
        duration_m: duration.m,
        duration_mins: duration.mins,
        distance: train.distance,
        classes: train.classes,
        return_train: train.return_train,
        days: train.days || null,
        checkedAt: scrapedTrainTimes.get(num) || null,
      },
      stops,
      geojson: {
        type: "Feature",
        properties: { number: train.number, name: train.name },
        geometry: { type: "LineString", coordinates: routeCoords },
      },
    });
  }

  if (pathname === "/api/trains") {
    const compact = trains.map((t) => {
      const duration = trainDurationInfo(t);
      return {
        number: t.number,
        name: t.name,
        type: t.type,
        zone: t.zone,
        from_code: t.from_code,
        from_name: t.from_name,
        to_code: t.to_code,
        to_name: t.to_name,
        departure: t.departure,
        arrival: t.arrival,
        duration_h: duration.h,
        duration_m: duration.m,
        duration_mins: duration.mins,
        distance: t.distance,
        classes: t.classes,
      };
    });
    return sendJson(res, 200, { total: compact.length, trains: compact });
  }

  if (pathname.startsWith("/api/zone/")) {
    const zone = decodeURIComponent(pathname.slice("/api/zone/".length)).toUpperCase();
    const zoneStations = stations
      .filter((s) => s.zone.toUpperCase() === zone)
      .slice()
      .sort((a, b) => b.od - a.od || b.pass - a.pass || a.tier - b.tier);
    const zoneTrains = trains
      .filter((t) => t.zone.toUpperCase() === zone)
      .map((t) => {
        const duration = trainDurationInfo(t);
        return {
          number: t.number,
          name: t.name,
          type: t.type,
          zone: t.zone,
          from_code: t.from_code,
          from_name: t.from_name,
          to_code: t.to_code,
          to_name: t.to_name,
          departure: t.departure,
          arrival: t.arrival,
          duration_h: duration.h,
          duration_m: duration.m,
          duration_mins: duration.mins,
          distance: t.distance,
          classes: t.classes,
        };
      });
    return sendJson(res, 200, {
      zone,
      station_count: zoneStations.length,
      train_count: zoneTrains.length,
      stations: zoneStations,
      trains: zoneTrains,
    });
  }

  sendJson(res, 404, { error: "Unknown API endpoint" });
}

function handleRequest(req, res) {
  const parsedUrl = url.parse(req.url, true);
  const pathname = decodeURIComponent(parsedUrl.pathname || "/");
  if (pathname.includes("\0")) throw new URIError("null byte in address");

  if (pathname.startsWith("/api/")) {
    return handleApi(req, res, parsedUrl);
  }

  // Map data lives in public/data; everything else is the built app in dist/.
  const baseDir = pathname.startsWith("/data/") ? PUBLIC_DIR : DIST_DIR;
  if (["/", "/journey", "/map", "/enquiry"].includes(pathname)) {
    const html = fs.readFileSync(path.join(DIST_DIR, "index.html"), "utf8");
    return sendText(req, res, "text/html", withPageInfo(html, pageInfo(pathname, parsedUrl.query, stationByCode), SITE_URL));
  }
  if (pathname === "/sitemap.xml") return sendText(req, res, "application/xml", sitemap(SITE_URL));
  if (pathname === "/robots.txt") return sendText(req, res, "text/plain", robots(SITE_URL));
  const target = path.normalize(path.join(baseDir, pathname));
  if (!target.startsWith(baseDir + path.sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  return serveFile(req, res, target);
}

const server = http.createServer((req, res) => {
  // One bad request must not stop the server for everybody else.
  try {
    handleRequest(req, res);
  } catch (err) {
    const badAddress = err instanceof URIError;
    if (!badAddress) console.error(err);
    if (res.headersSent) return res.destroy();
    res.writeHead(badAddress ? 400 : 500, { "Content-Type": "text/plain" });
    res.end(badAddress ? "Bad Request" : "Internal Server Error");
  }
});

// Build the trip search now, so that the first visitor does not wait for it.
getJourneyEngine();

server.listen(PORT, HOST, () => {
  console.log(
    `India Railway Map running at http://${HOST}:${PORT} (${stations.length} stations, ${trains.length} trains loaded)`
  );
  // TIMETABLE_UPDATES=off keeps a second server or a test off the network.
  if (process.env.TIMETABLE_UPDATES !== "off") startUpdater();
});

function startUpdater() {
  const checksPath = path.join(SAVED_DIR, "train_checks.json");
  const failures = readJson(checksPath);
  const busy = (code) => {
    const station = stationByCode.get(String(code || "").toUpperCase());
    return station ? (station.od || 0) + (station.pass || 0) : 0;
  };
  startTimetableUpdater({
    due: () =>
      dueTrains(trains, scrapedTrainTimes, failures, (t) => busy(t.from_code) + busy(t.to_code), Date.now() / 1000),
    runBatch: (numbers) => runScraper(["--batch", ...numbers], 20 * 60 * 1000),
    apply: ({ records, failed }) => {
      Object.assign(failures, failed);
      // Rebuild now, so that the next search does not wait for it.
      if (mergeScrapedIntoMemory(records)) getJourneyEngine();
    },
  });
}
