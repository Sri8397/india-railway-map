import { getJson, findStation } from "./api.js";
import { clockMins } from "./format.js";

export const journey = $state({
  from: null,
  to: null,
  date: "", // empty means any day
  directOnly: false,
  results: null,
  selectedId: null,
  filter: "all", // all | direct | one | two
  sort: "fastest", // fastest | earliest | fewest
  timeWindow: "all",
  nearby: true, // show trips that use a station close to the searched one
  loading: false,
  error: "",
});

export const journeyUrl = ({ from, to, date, directOnly }) =>
  `/journey?${new URLSearchParams({ from, to, ...(date ? { date } : {}), ...(directOnly ? { direct: "1" } : {}) })}`;

let requestId = 0;
let loadedKey = "";

/** Makes the next load ask the server again, even for the same search. */
export const forgetResults = () => (loadedKey = "");

/** Loads the journey described by a /journey query string. */
export async function loadJourney(query) {
  const params = new URLSearchParams(query);
  const fromCode = params.get("from");
  const toCode = params.get("to");
  const date = params.get("date") || "";
  const directOnly = params.get("direct") === "1";
  if (!fromCode || !toCode) return;

  const key = `${fromCode}|${toCode}|${date}|${directOnly}`;
  if (key === loadedKey && (journey.results || journey.loading)) return;
  const sameRoute = journey.from?.code === fromCode && journey.to?.code === toCode;
  loadedKey = key;
  const id = ++requestId;
  Object.assign(journey, { date, directOnly, loading: true, error: "", results: null });
  if (!sameRoute) Object.assign(journey, { filter: "all", sort: "fastest", timeWindow: "all", nearby: true, from: null, to: null });

  try {
    const [from, to] = await Promise.all([findStation(fromCode), findStation(toCode)]);
    if (id !== requestId) return;
    if (!from || !to) throw new Error("We could not find one of those stations.");
    Object.assign(journey, { from, to });
    const api = new URLSearchParams({ from: from.code, to: to.code, date: date || "any", window: "1440", direct: directOnly ? "1" : "0" });
    const data = await getJson(`/api/journey?${api}`);
    if (id !== requestId) return;
    journey.results = data;
    journey.selectedId = data.fastest?.id ?? data.options[0]?.id ?? null;
  } catch (err) {
    if (id !== requestId) return;
    journey.error = err.message;
    loadedKey = "";
  } finally {
    if (id === requestId) journey.loading = false;
  }
}

const WINDOWS = {
  morning: (h) => h >= 6 && h < 12,
  afternoon: (h) => h >= 12 && h < 17,
  evening: (h) => h >= 17 && h < 22,
  night: (h) => h >= 22 || h < 6,
};

export const usesNearby = (o) => Boolean(o.legs[0].board.awayKm || o.legs.at(-1).alight.awayKm);

/** Every trip the "Nearby stations" box allows, before the other filters. */
export const allowedOptions = () =>
  (journey.results?.options ?? []).filter((o) => journey.nearby || !usesNearby(o));

export function visibleOptions() {
  let list = allowedOptions();
  if (journey.filter === "direct") list = list.filter((o) => o.transfers === 0);
  else if (journey.filter === "one") list = list.filter((o) => o.transfers === 1);
  else if (journey.filter === "two") list = list.filter((o) => o.transfers >= 2);
  const inWindow = WINDOWS[journey.timeWindow];
  if (inWindow) list = list.filter((o) => inWindow(Math.floor(clockMins(o.depart) / 60)));
  const byDuration = (a, b) => a.durationMins - b.durationMins || a.transfers - b.transfers || a.departAbs - b.departAbs;
  if (journey.sort === "earliest") list.sort((a, b) => a.departAbs - b.departAbs || a.durationMins - b.durationMins);
  else if (journey.sort === "fewest") list.sort((a, b) => a.transfers - b.transfers || a.durationMins - b.durationMins);
  else list.sort(byDuration);
  return list;
}

export const fastestOf = (list) => list.reduce((best, o) => (!best || o.durationMins < best.durationMins ? o : best), null);

/**
 * The trip a Book link points to.  On another date the same trains can have a
 * different wait, so without an exact match take the same trains and departure.
 */
export function findTrip(id) {
  const options = journey.results?.options ?? [];
  const service = (value) => String(value).split("|").slice(0, 3).join("|");
  return options.find((o) => o.id === id) ?? options.find((o) => service(o.id) === service(id));
}

/** The selected journey, falling back to the first one the filters allow. */
export function selectedOption(list = visibleOptions()) {
  return list.find((o) => o.id === journey.selectedId) ?? list[0] ?? null;
}
