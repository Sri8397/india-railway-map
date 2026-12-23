<script>
  import { onMount } from "svelte";
  import TrainList from "./TrainList.svelte";
  import { watch } from "../../lib/api.js";

  let { view, atlas, restore } = $props();
  let data = $state.raw(null);
  let error = $state("");

  onMount(() => {
    let first = true;
    return watch(`/api/station/${encodeURIComponent(view.id)}`, (d) => {
      data = d;
      if (!first) return;
      first = false;
      atlas.flyTo(d.station.lon, d.station.lat);
      restore();
    }, (e) => (error = e.message));
  });
</script>

{#if data}
  {@const s = data.station}
  <h2>{s.name} <span class="code">{s.code}</span></h2>
  <p class="sub">{s.address || s.state || "Indian Railways"}</p>
  <dl class="facts">
    <div><dt>Zone</dt><dd>{s.zone || "N/A"}</dd></div>
    <div><dt>State</dt><dd>{s.state || "N/A"}</dd></div>
    <div><dt>Trains</dt><dd>{data.train_count}</dd></div>
    <div><dt>Location</dt><dd>{s.lat.toFixed(2)}, {s.lon.toFixed(2)}</dd></div>
  </dl>
  <TrainList trains={data.trains || []} ui={view.ui} roles defaultSort="distance_desc" />
{:else}
  <p class="empty" role="status">{error || "Loading station…"}</p>
{/if}
