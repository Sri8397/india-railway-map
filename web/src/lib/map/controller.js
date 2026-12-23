import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { Protocol } from "pmtiles";
import { mapStyle, themePaint } from "./style.js";
import { duration } from "../format.js";
import { trainData } from "../api.js";

maplibregl.setWorkerUrl(workerUrl);
maplibregl.addProtocol("pmtiles", new Protocol().tile);

const INDIA_CENTER = [79.5, 22.3];
const INDIA_ZOOM = 4.35;
const empty = { type: "FeatureCollection", features: [] };
const collection = (features) => ({ type: "FeatureCollection", features });
const point = (lon, lat, properties) => ({ type: "Feature", properties, geometry: { type: "Point", coordinates: [lon, lat] } });

const GROUP_LAYERS = {
  vb: ["corridor-vb-casing", "corridor-vb"],
  premium: ["corridor-premium-casing", "corridor-premium"],
  superfast: ["corridor-superfast"],
  express: ["corridor-express"],
  passenger: ["corridor-passenger"],
  base: ["station-link-fallback", "osm-rail-casing", "osm-rail-line", "osm-rail-patch-casing", "osm-rail-patch-line", "trunk-rail-casing", "trunk-rail-line"],
  freight: ["special-freight-casing", "special-freight"],
  suburban: ["special-suburban"],
  narrow: ["special-narrow"],
  construction: ["special-construction-casing", "special-construction"],
  bypass: ["special-bypass"],
};

const STATION_LAYERS = ["selected-stops-dots", "stations-major-outer", "stations-major-inner", "stations-tier3", "stations-tier4", "stations-labels"];
const NETWORK_LAYERS = Object.values(GROUP_LAYERS).flat();
const FADE = 0.25; // how much of the network stays visible behind a chosen route

/** Scales a line-opacity value: a number, or a zoom interpolation of numbers. */
const scaleOpacity = (value = 1, by) =>
  Array.isArray(value) ? value.map((v, i) => (i > 3 && i % 2 === 0 ? v * by : v)) : value * by;

const KIND_LABELS = {
  construction: "Under construction, proposed or gauge conversion",
  freight: "Dedicated freight line",
  narrow: "Narrow or metre gauge (mountain railway)",
  suburban: "Suburban or metro line",
  bypass: "Siding, bypass or yard",
};
const TIER_LABELS = {
  vb: "Vande Bharat",
  premium: "Rajdhani / Shatabdi / Duronto",
  superfast: "Superfast / Sampark Kranti",
  express: "Express / Mail",
  passenger: "Passenger / MEMU",
};

function trimToLeg(coords, board, alight) {
  const nearest = (station, start) => {
    let best = start;
    let bestDist = Infinity;
    for (let i = start; i < coords.length; i++) {
      const d = (coords[i][0] - station.lon) ** 2 + (coords[i][1] - station.lat) ** 2;
      if (d < bestDist) [best, bestDist] = [i, d];
    }
    return best;
  };
  const a = nearest(board, 0);
  const b = nearest(alight, a);
  return b > a ? coords.slice(a, b + 1) : coords;
}

/** Route lines and endpoint dots for one journey option. */
export async function journeyGeometry(option) {
  const data = await Promise.all(option.legs.map((leg) => trainData(leg.train.number)));
  const lines = [];
  const all = [];
  option.legs.forEach((leg, i) => {
    const full = data[i]?.geojson?.geometry?.coordinates;
    let coords = full?.length ? trimToLeg(full, leg.board, leg.alight) : [];
    if (!coords.length && leg.board.lon != null && leg.alight.lon != null) {
      coords = [[leg.board.lon, leg.board.lat], [leg.alight.lon, leg.alight.lat]];
    }
    if (coords.length < 2) return;
    lines.push({
      type: "Feature",
      properties: { leg: i % 3, label: `${leg.train.number} · ${leg.board.code} → ${leg.alight.code}` },
      geometry: { type: "LineString", coordinates: coords },
    });
    for (const c of coords) all.push(c);
  });
  const first = option.legs[0].board;
  const last = option.legs.at(-1).alight;
  const ends = [[first, "#ffffff"], [last, "#141a46"]]
    .filter(([s]) => s.lon != null)
    .map(([s, color]) => point(s.lon, s.lat, { code: s.code, color, stroke: color === "#ffffff" ? "#141a46" : "#ffffff" }));
  const changes = (option.changes || [])
    .filter((c) => c.lon != null)
    .map((c) => point(c.lon, c.lat, { code: c.code, label: `${c.code} · ${duration(c.layoverMins)}`, color: "#ffc813", stroke: "#141a46" }));
  return { lines: collection(lines), ends: collection(ends), changes: collection(changes), bounds: boundsOf(all) };
}

export function boundsOf(coords) {
  if (coords.length < 2) return null;
  return coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
}

/**
 * The atlas: owns the MapLibre map. Svelte decides what to show and calls
 * in here.
 */
export function createAtlas({ container, hoverPill, onStation }) {
  const map = new maplibregl.Map({
    container,
    center: INDIA_CENTER,
    zoom: INDIA_ZOOM,
    minZoom: 3.5,
    maxZoom: 16,
    maxPitch: 72,
    maxBounds: [[30, -10], [132, 52]],
    attributionControl: false,
    style: structuredClone(mapStyle),
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

  let loaded = false;
  const queue = [];
  const whenReady = (fn) => (loaded ? fn() : queue.push(fn));
  let journeyToken = 0;
  const setData = (id, data) => map.getSource(id)?.setData(data);

  const hover = (text) => {
    hoverPill.textContent = text;
    hoverPill.classList.toggle("hidden", !text);
  };
  const pointer = (layer) => {
    map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
  };

  map.on("load", () => {
    loaded = true;
    for (const id of ["journey-transfer-halo", "journey-transfer-dot", "journey-transfer-labels", "journey-endpoint-halo", "journey-endpoint-dot"]) map.moveLayer(id);
    for (const id of [...STATION_LAYERS, "journey-leg-line", "journey-transfer-dot", "journey-endpoint-dot"]) pointer(id);

    map.on("click", (e) => {
      const layers = [...STATION_LAYERS, "journey-transfer-dot", "journey-endpoint-dot"].filter((id) => map.getLayer(id));
      const hit = map.queryRenderedFeatures(e.point, { layers }).find((f) => f.properties?.code);
      if (hit) onStation(hit.properties.code);
    });

    for (const kind of Object.keys(KIND_LABELS)) {
      map.on("mousemove", `special-${kind}`, (e) => {
        const p = e.features?.[0]?.properties;
        if (p) hover(p.name ? `${p.name} · ${KIND_LABELS[kind]}` : KIND_LABELS[kind]);
      });
      map.on("mouseleave", `special-${kind}`, () => hover(""));
    }
    for (const tier of Object.keys(TIER_LABELS)) {
      map.on("mousemove", `corridor-${tier}`, (e) => {
        const p = e.features?.[0]?.properties;
        if (p) hover(`Highest service here: ${TIER_LABELS[tier]}${p.count ? ` · ${p.count} trains` : ""}`);
      });
      map.on("mouseleave", `corridor-${tier}`, () => hover(""));
    }
    map.on("mousemove", "journey-leg-line", (e) => hover(e.features?.[0]?.properties?.label || ""));
    map.on("mouseleave", "journey-leg-line", () => hover(""));

    queue.splice(0).forEach((fn) => fn());
  });

  function setLayers({ groups, theme, fullColor }) {
    whenReady(() => {
      for (const [group, ids] of Object.entries(GROUP_LAYERS)) {
        const visible = groups[group];
        for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
      }
      for (const [id, prop, value] of themePaint({ dark: theme === "dark", fullColor })) map.setPaintProperty(id, prop, value);
    });
  }

  // The network steps back while a train or journey is drawn on top of it.
  const drawn = { train: false, journey: false };
  function setDrawn(what, on) {
    drawn[what] = on;
    const by = drawn.train || drawn.journey ? FADE : 1;
    for (const id of NETWORK_LAYERS) {
      const base = mapStyle.layers.find((l) => l.id === id).paint["line-opacity"];
      map.setPaintProperty(id, "line-opacity", scaleOpacity(base, by));
    }
  }

  function setZone(zone) {
    whenReady(() => {
      const only = (base) => (zone === "ALL" ? base : ["all", base, ["==", ["get", "zone"], zone]]);
      for (const id of STATION_LAYERS.slice(1)) {
        map.setFilter(id, only(mapStyle.layers.find((l) => l.id === id).filter));
      }
    });
  }

  function setTrain(train) {
    whenReady(() => {
      const show = train?.visible;
      setDrawn("train", !!show);
      setData("selected-route", show ? collection([train.geojson]) : empty);
      setData("selected-stops", show
        ? collection(train.stops.filter((s) => s.is_stop !== false && s.lon != null).map((s) => point(s.lon, s.lat, { code: s.code, name: s.name })))
        : empty);
    });
  }

  // Room to leave around the toolbar and the side panel or bottom sheet (see app.css).
  function cameraPadding() {
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    if (window.innerWidth <= 576) return { top: 80, bottom: Math.round(h * 0.62) + 10, left: 24, right: 24 };
    const edge = h < 500 ? 24 : 60;
    if (w > 896) return { top: edge, bottom: edge, left: 360, right: 500 };
    // The toolbar covers the top of the narrow strip left beside the panel.
    const tools = map.getContainer().parentElement.querySelector(".tools");
    const top = Math.round(Math.min((tools?.offsetHeight ?? 0) + 16, h * 0.5));
    return { top, bottom: edge, left: 24, right: Math.round(Math.min(357, w * 0.52)) + 24 };
  }

  // Camera moves wait for the first load: moving earlier can leave the map blank.
  function fit(bounds, { maxZoom = 8.5 } = {}) {
    if (!bounds) return;
    if (!loaded) return queue.push(() => fit(bounds, { maxZoom }));
    map.fitBounds(bounds, {
      padding: cameraPadding(),
      maxZoom,
      duration: 900,
    });
  }

  async function showJourney(option, { fitMap = true } = {}) {
    const token = ++journeyToken;
    const geo = option ? await journeyGeometry(option) : null;
    if (token !== journeyToken) return;
    whenReady(() => {
      if (token !== journeyToken) return;
      setDrawn("journey", !!geo?.lines.features.length);
      setData("journey-legs", geo?.lines ?? empty);
      setData("journey-transfers", geo?.changes ?? empty);
      setData("journey-endpoints", geo?.ends ?? empty);
      if (fitMap && geo) fit(geo.bounds);
    });
  }

  return {
    map,
    whenReady,
    setLayers,
    setZone,
    setTrain,
    showJourney,
    fit,
    flyTo: (lon, lat) => whenReady(() => map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 7.8), speed: 1.35 })),
    reset: () => map.flyTo({ center: INDIA_CENTER, zoom: INDIA_ZOOM, pitch: 0, bearing: 0, speed: 1.4 }),
  };
}
