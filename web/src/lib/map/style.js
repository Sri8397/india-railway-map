import { legColors } from "../format.js";

// Rail line colours. "calm" is the default: one blue-grey family where darker
// and thicker means faster trains. "full" gives every line type its own colour.
const CALM = {
  vb: "#34407f", premium: "#5f6ba3", superfast: "#8792b5", express: "#a6afc8", passenger: "#bcc3d5",
  base: "#c3c9d8", freight: "#747e9f", suburban: "#8f9bb8", narrow: "#8792b5", construction: "#a6afc8", bypass: "#b4bac9",
};
const CALM_DARK = {
  vb: "#f5f5f5", premium: "#d0d0d0", superfast: "#ababab", express: "#8f8f8f", passenger: "#787878",
  base: "#6c6c6c", freight: "#bdbdbd", suburban: "#9c9c9c", narrow: "#ababab", construction: "#8f8f8f", bypass: "#787878",
};
const FULL = {
  vb: "#f97316", premium: "#e11d48", superfast: "#16a34a", express: "#0284c7", passenger: "#65a30d",
  base: "#7eb480", freight: "#d97706", suburban: "#0891b2", narrow: "#9333ea", construction: "#dc2626", bypass: "#64748b",
};
export const lineColors = ({ dark, fullColor }) =>
  fullColor ? (dark ? { ...FULL, base: "#4ade80" } : FULL) : dark ? CALM_DARK : CALM;

const legPaint = (dark) => {
  const [first, second, third] = legColors(dark);
  return ["match", ["get", "leg"], 1, second, 2, third, first];
};

/** Every theme-dependent paint value, as [layer, property, value]. */
export function themePaint({ dark = false, fullColor = false } = {}) {
  const line = lineColors({ dark, fullColor });
  const casing = dark ? "#0a0a0a" : "#ffffff";
  const station = dark ? "#b4b4b4" : "#141a46";
  const out = [
    ["background", "background-color", dark ? "#0a0a0a" : "#dbe4ec"],
    ["neighbors-fill", "fill-color", dark ? "#121212" : "#ecebe6"],
    ["neighbors-border", "line-color", dark ? "#242424" : "#d6d4cd"],
    ["india-states-fill", "fill-color", dark ? "#1a1a1a" : "#faf9f6"],
    ["india-states-border", "line-color", dark ? "#383838" : "#cfcdc6"],
    ["stations-labels", "text-color", dark ? "#ededed" : "#141a46"],
    ["stations-labels", "text-halo-color", dark ? "rgba(10,10,10,.93)" : "rgba(255,255,255,.93)"],
    ["stations-major-inner", "circle-color", station],
    ["journey-leg-line", "line-color", legPaint(dark)],
    ["journey-leg-glow", "line-color", dark ? "#000000" : "#ffffff"],
    ["selected-route-line", "line-color", legColors(dark)[0]],
    ["selected-route-glow", "line-color", dark ? "#000000" : "#ffffff"],
    ["selected-stops-dots", "circle-stroke-color", legColors(dark)[0]],
  ];
  for (const id of ["stations-tier4", "stations-tier3", "stations-major-outer"]) out.push([id, "circle-stroke-color", station]);
  for (const id of CASINGS) out.push([id, "line-color", casing]);
  for (const id of ["station-link-fallback", "osm-rail-line", "osm-rail-patch-line", "trunk-rail-line"]) out.push([id, "line-color", line.base]);
  for (const tier of ["vb", "premium", "superfast", "express", "passenger"]) out.push([`corridor-${tier}`, "line-color", line[tier]]);
  for (const kind of ["freight", "suburban", "narrow", "construction", "bypass"]) out.push([`special-${kind}`, "line-color", line[kind]]);
  return out;
}

const CASINGS = ["osm-rail-casing", "osm-rail-patch-casing", "trunk-rail-casing", "corridor-vb-casing", "corridor-premium-casing", "special-freight-casing", "special-construction-casing"];

// MapLibre sources and layers for the atlas. Colours set by themePaint are
// filled in at the end of this file.
export const mapStyle = {
    version: 8,
    glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
    sources: {
      neighbors: {
        type: "geojson",
        data: "/data/neighbors.geojson",
      },
      "india-states": {
        type: "geojson",
        data: "/data/india_states.geojson",
      },
      "station-links": {
        type: "geojson",
        data: "/data/station_links.geojson",
      },
      "trunk-network": {
        type: "geojson",
        data: "/data/trunk_network.geojson",
      },
      "route-corridors": {
        type: "geojson",
        data: "/data/route_corridors.geojson?v=2",
      },
      "special-lines": {
        type: "geojson",
        data: "/data/special_lines.geojson",
      },
      "osm-railways": {
        type: "vector",
        url: `pmtiles://${location.origin}/data/railways.pmtiles`,
      },
      "rail-patches": {
        type: "geojson",
        data: "/data/rail_patches.geojson?v=5",
      },
      stations: {
        type: "geojson",
        data: "/data/stations.geojson",
      },
      "selected-route": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
      "selected-stops": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
      "journey-legs": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
      "journey-transfers": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
      "journey-endpoints": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: {
        },
      },
      {
        id: "neighbors-fill",
        type: "fill",
        source: "neighbors",
        paint: {
          "fill-opacity": 1,
        },
      },
      {
        id: "neighbors-border",
        type: "line",
        source: "neighbors",
        paint: {
          "line-width": 1,
        },
      },
      {
        id: "india-states-fill",
        type: "fill",
        source: "india-states",
        paint: {
          "fill-opacity": 0.94,
        },
      },
      {
        id: "india-states-border",
        type: "line",
        source: "india-states",
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.75, 8, 1.3],
        },
      },
      {
        id: "station-link-fallback",
        type: "line",
        source: "station-links",
        minzoom: 5.5,
        layout: {
          "line-cap": "butt",
          "line-join": "round",
        },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 5.5, 0.7, 10, 1.3, 14, 1.6],
          "line-opacity": 0.55,
          "line-dasharray": [1.6, 1.5],
        },
      },
      {
        id: "trunk-rail-casing",
        type: "line",
        source: "trunk-network",
        maxzoom: 6.5,
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 3.5, 1.6, 6, 2.4],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 5.2, 0.55, 6.5, 0],
        },
      },
      {
        id: "trunk-rail-line",
        type: "line",
        source: "trunk-network",
        maxzoom: 6.5,
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 3.5, 0.9, 6, 1.5],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 5.2, 0.7, 6.5, 0],
        },
      },
      {
        id: "osm-rail-casing",
        type: "line",
        source: "osm-railways",
        "source-layer": "railways",
        filter: ["==", ["get", "railway"], "rail"],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.7, 8, 2.6, 13, 4.4],
          "line-opacity": 0.65,
        },
      },
      {
        id: "osm-rail-line",
        type: "line",
        source: "osm-railways",
        "source-layer": "railways",
        filter: ["==", ["get", "railway"], "rail"],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.9, 8, 1.6, 13, 2.4],
          "line-opacity": 0.85,
        },
      },
      // Manually patched stretches missing from the base OSM extract, drawn with
      // the same styling as the Broad Gauge track layers.
      {
        id: "osm-rail-patch-casing",
        type: "line",
        source: "rail-patches",
        filter: ["==", ["get", "railway"], "rail"],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.7, 8, 2.6, 13, 4.4],
          "line-opacity": 0.65,
        },
      },
      {
        id: "osm-rail-patch-line",
        type: "line",
        source: "rail-patches",
        filter: ["==", ["get", "railway"], "rail"],
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.9, 8, 1.6, 13, 2.4],
          "line-opacity": 0.85,
        },
      },
      // Categorized Passenger & Service Corridors
      {
        id: "corridor-passenger",
        maxzoom: 5.6,
        type: "line",
        source: "route-corridors",
        filter: ["==", ["get", "tier"], "passenger"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.15, 8, 2.0, 12, 2.8],
          "line-opacity": 0.85,
        },
      },
      {
        id: "corridor-express",
        maxzoom: 5.6,
        type: "line",
        source: "route-corridors",
        filter: ["==", ["get", "tier"], "express"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.4, 8, 2.3, 12, 3.2],
          "line-opacity": 0.9,
        },
      },
      {
        id: "corridor-superfast",
        maxzoom: 5.6,
        type: "line",
        source: "route-corridors",
        filter: ["==", ["get", "tier"], "superfast"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.75, 8, 2.7, 12, 3.6],
          "line-opacity": 0.95,
        },
      },
      {
        id: "corridor-premium-casing",
        maxzoom: 5.6,
        type: "line",
        source: "route-corridors",
        filter: ["==", ["get", "tier"], "premium"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 3.6, 8, 5.0, 12, 6.4],
          "line-opacity": 0.85,
        },
      },
      {
        id: "corridor-premium",
        maxzoom: 5.6,
        type: "line",
        source: "route-corridors",
        filter: ["==", ["get", "tier"], "premium"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 2.2, 8, 3.3, 12, 4.4],
        },
      },
      {
        id: "corridor-vb-casing",
        maxzoom: 5.6,
        type: "line",
        source: "route-corridors",
        filter: ["==", ["get", "tier"], "vb"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 3.8, 8, 5.2, 12, 6.6],
          "line-opacity": 0.9,
        },
      },
      {
        id: "corridor-vb",
        maxzoom: 5.6,
        type: "line",
        source: "route-corridors",
        filter: ["==", ["get", "tier"], "vb"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 2.3, 8, 3.5, 12, 4.6],
        },
      },
      // Special Infrastructure Lines (Bypass, Suburban, Narrow/Heritage, Freight, Proposed/Under-Construction)
      {
        id: "special-bypass",
        type: "line",
        source: "special-lines",
        filter: ["==", ["get", "kind"], "bypass"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.2, 8, 2.0, 12, 2.8],
          "line-dasharray": [2, 1.5],
        },
      },
      {
        id: "special-suburban",
        type: "line",
        source: "special-lines",
        filter: ["==", ["get", "kind"], "suburban"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.8, 8, 2.8, 12, 3.8],
        },
      },
      {
        id: "special-narrow",
        type: "line",
        source: "special-lines",
        filter: ["==", ["get", "kind"], "narrow"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 2.0, 8, 3.0, 12, 4.0],
          "line-dasharray": [2, 1.5],
        },
      },
      {
        id: "special-freight-casing",
        type: "line",
        source: "special-lines",
        filter: ["==", ["get", "kind"], "freight"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 3.2, 8, 4.5, 12, 5.6],
          "line-opacity": 0.85,
        },
      },
      {
        id: "special-freight",
        type: "line",
        source: "special-lines",
        filter: ["==", ["get", "kind"], "freight"],
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.9, 8, 2.8, 12, 3.8],
          "line-dasharray": [4, 2],
        },
      },
      {
        id: "special-construction-casing",
        type: "line",
        source: "special-lines",
        filter: ["==", ["get", "kind"], "construction"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 3.2, 8, 4.5, 12, 5.6],
          "line-opacity": 0.85,
        },
      },
      {
        id: "special-construction",
        type: "line",
        source: "special-lines",
        filter: ["==", ["get", "kind"], "construction"],
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.9, 8, 2.8, 12, 3.8],
          "line-dasharray": [3, 2],
        },
      },
      {
        id: "selected-route-glow",
        type: "line",
        source: "selected-route",
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#ffffff",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 7, 10, 10],
          "line-opacity": 0.85,
        },
      },
      {
        id: "selected-route-line",
        type: "line",
        source: "selected-route",
        layout: {
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#2438c9",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 3.8, 10, 5.5],
        },
      },
      {
        id: "selected-stops-dots",
        type: "circle",
        source: "selected-stops",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 3.5, 9, 5.5],
          "circle-color": "#ffffff",
          "circle-stroke-color": "#2438c9",
          "circle-stroke-width": 2,
        },
      },
      {
        id: "journey-leg-glow",
        type: "line",
        source: "journey-legs",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 9, 10, 13],
          "line-opacity": 0.9,
        },
      },
      {
        id: "journey-leg-line",
        type: "line",
        source: "journey-legs",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 4.2, 10, 6.2],
        },
      },
      {
        id: "journey-transfer-halo",
        type: "circle",
        source: "journey-transfers",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 7, 10, 10],
          "circle-color": "#ffffff",
          "circle-opacity": 0.92,
        },
      },
      {
        id: "journey-transfer-dot",
        type: "circle",
        source: "journey-transfers",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 4.5, 10, 6.5],
          "circle-color": "#ffc813",
          "circle-stroke-color": "#141a46",
          "circle-stroke-width": 1.6,
        },
      },
      {
        id: "journey-transfer-labels",
        type: "symbol",
        source: "journey-transfers",
        minzoom: 6.2,
        layout: {
          "text-field": ["get", "label"],
          "text-font": ["Open Sans Semibold"],
          "text-size": 10,
          "text-anchor": "top",
          "text-offset": [0, 1.1],
          "text-allow-overlap": false,
          "text-padding": 2,
        },
        paint: {
          "text-color": "#141a46",
          "text-halo-color": "rgba(255, 255, 255, 0.95)",
          "text-halo-width": 1.8,
        },
      },
      {
        id: "journey-endpoint-halo",
        type: "circle",
        source: "journey-endpoints",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 8, 10, 11],
          "circle-color": "#ffffff",
          "circle-opacity": 0.95,
        },
      },
      {
        id: "journey-endpoint-dot",
        type: "circle",
        source: "journey-endpoints",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 5.5, 10, 7.5],
          "circle-color": ["get", "color"],
          "circle-stroke-color": ["get", "stroke"],
          "circle-stroke-width": 1.8,
        },
      },
      {
        id: "stations-tier4",
        type: "circle",
        source: "stations",
        minzoom: 9.2,
        filter: ["==", ["get", "tier"], 4],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 9.2, 2.2, 13, 4],
          "circle-color": "#ffffff",
          "circle-stroke-width": 1.3,
        },
      },
      {
        id: "stations-tier3",
        type: "circle",
        source: "stations",
        minzoom: 7.4,
        filter: ["==", ["get", "tier"], 3],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 7.4, 2.8, 12, 4.8],
          "circle-color": "#ffffff",
          "circle-stroke-width": 1.6,
        },
      },
      {
        id: "stations-major-outer",
        type: "circle",
        source: "stations",
        filter: [
          "any",
          ["==", ["get", "tier"], 1],
          ["all", ["==", ["get", "tier"], 2], [">=", ["zoom"], 5.8]],
        ],
        paint: {
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4,
            ["case", ["==", ["get", "tier"], 1], 4.4, 3.2],
            9,
            ["case", ["==", ["get", "tier"], 1], 6.4, 5.0],
          ],
          "circle-color": "rgba(255, 255, 255, 0.9)",
          "circle-stroke-width": 1.6,
        },
      },
      {
        id: "stations-major-inner",
        type: "circle",
        source: "stations",
        filter: [
          "any",
          ["==", ["get", "tier"], 1],
          ["all", ["==", ["get", "tier"], 2], [">=", ["zoom"], 5.8]],
        ],
        paint: {
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4,
            ["case", ["==", ["get", "tier"], 1], 1.8, 1.3],
            9,
            ["case", ["==", ["get", "tier"], 1], 2.7, 2.1],
          ],
        },
      },
      {
        id: "stations-labels",
        type: "symbol",
        source: "stations",
        filter: [
          "any",
          ["==", ["get", "tier"], 1],
          ["all", ["==", ["get", "tier"], 2], [">=", ["zoom"], 6.0]],
          ["all", ["==", ["get", "tier"], 3], [">=", ["zoom"], 8.2]],
          ["all", ["==", ["get", "tier"], 4], [">=", ["zoom"], 10.2]],
        ],
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Open Sans Semibold"],
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4,
            ["case", ["==", ["get", "tier"], 1], 11, 9.5],
            9,
            ["case", ["==", ["get", "tier"], 1], 13, 11],
          ],
          "text-anchor": "left",
          "text-offset": [0.65, 0],
          "text-allow-overlap": false,
          "text-padding": 3,
        },
        paint: {
          "text-halo-width": 1.8,
        },
      },
    ],
  };

for (const [id, prop, value] of themePaint()) mapStyle.layers.find((l) => l.id === id).paint[prop] = value;
