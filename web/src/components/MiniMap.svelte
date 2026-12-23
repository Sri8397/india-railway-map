<script>
  import * as maplibregl from "maplibre-gl";
  import { journeyGeometry } from "../lib/map/controller.js";
  import { theme } from "../lib/theme.svelte.js";
  import { legColors } from "../lib/format.js";

  let { option } = $props();
  let map = $state.raw(null);

  function setup(node) {
    const empty = { type: "FeatureCollection", features: [] };
    const m = new maplibregl.Map({
      container: node,
      center: [79.5, 22.3],
      zoom: 3.2,
      attributionControl: false,
      interactive: false,
      style: {
        version: 8,
        sources: {
          states: { type: "geojson", data: "/data/india_states.geojson" },
          route: { type: "geojson", data: empty },
          ends: { type: "geojson", data: empty },
        },
        layers: [
          { id: "bg", type: "background", paint: { "background-color": "#dbe4ec" } },
          { id: "states", type: "fill", source: "states", paint: { "fill-color": "#faf9f6" } },
          { id: "borders", type: "line", source: "states", paint: { "line-color": "#cfcdc6", "line-width": 0.7 } },
          { id: "glow", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#fff", "line-width": 7 } },
          { id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": legColors(false)[0], "line-width": 3.5 } },
          { id: "ends", type: "circle", source: "ends", paint: { "circle-radius": 5, "circle-color": ["get", "color"], "circle-stroke-color": ["get", "stroke"], "circle-stroke-width": 2 } },
        ],
      },
    });
    m.on("load", () => (map = m));
    return { destroy: () => ((map = null), m.remove()) };
  }

  $effect(() => {
    const dark = theme.dark;
    map?.setPaintProperty("bg", "background-color", dark ? "#0a0a0a" : "#dbe4ec");
    map?.setPaintProperty("states", "fill-color", dark ? "#1a1a1a" : "#faf9f6");
    map?.setPaintProperty("borders", "line-color", dark ? "#383838" : "#cfcdc6");
    map?.setPaintProperty("glow", "line-color", dark ? "#000" : "#fff");
    const [first, second, third] = legColors(dark);
    map?.setPaintProperty("route", "line-color", ["match", ["get", "leg"], 1, second, 2, third, first]);
  });

  $effect(() => {
    const target = map;
    const current = option;
    if (!target || !current) return;
    let stale = false;
    journeyGeometry(current).then((geo) => {
      if (stale) return;
      target.getSource("route").setData(geo.lines);
      target.getSource("ends").setData({ type: "FeatureCollection", features: [...geo.ends.features, ...geo.changes.features] });
      if (geo.bounds) target.fitBounds(geo.bounds, { padding: 28, maxZoom: 5.5, duration: 450 });
    });
    return () => (stale = true);
  });
</script>

<div class="minimap" use:setup></div>
