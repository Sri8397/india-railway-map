<script>
  import { onMount } from "svelte";
  import TrainList from "./TrainList.svelte";
  import { getJson } from "../../lib/api.js";
  import { explorer, openStation } from "../../lib/explorer.svelte.js";
  import { ZONES, plural } from "../../lib/format.js";

  let { view, restore } = $props();
  let data = $state.raw(null);
  let error = $state("");
  const isZone = $derived(view.type === "zone");

  view.ui.tab ??= "trains";
  view.ui.stationQuery ??= "";
  view.ui.stationSort ??= "traffic";
  view.ui.stationLimit ??= 100;

  onMount(async () => {
    try {
      data = await getJson(view.type === "zone" ? `/api/zone/${encodeURIComponent(view.id)}` : "/api/trains");
      restore();
    } catch (e) {
      error = e.message;
    }
  });

  const stations = $derived.by(() => {
    const q = view.ui.stationQuery.trim().toLowerCase();
    const list = (data?.stations ?? []).filter((s) => !q || `${s.name} ${s.code} ${s.state}`.toLowerCase().includes(q));
    if (view.ui.stationSort === "name") return list.sort((a, b) => a.name.localeCompare(b.name));
    if (view.ui.stationSort === "state") return list.sort((a, b) => (a.state || "").localeCompare(b.state || "") || a.name.localeCompare(b.name));
    return list.sort((a, b) => b.od - a.od || b.pass - a.pass || a.tier - b.tier);
  });
</script>

<h2>{isZone ? `${ZONES.find(([c]) => c === view.id)?.[1] ?? view.id} Railway` : "All trains"}</h2>
<p class="sub">
  {#if data}
    {isZone ? `${plural(data.train_count, "train")} · ${plural(data.station_count, "station")}` : `${plural(data.total, "train")} across India. Pick one to draw its route.`}
  {/if}
</p>

{#if !data}
  <p class="empty" role="status">{error || "Loading trains…"}</p>
{:else}
  {#if isZone}
    <div class="chips">
      <label class="choice"><input type="radio" value="trains" bind:group={view.ui.tab} /><span>Trains</span></label>
      <label class="choice"><input type="radio" value="stations" bind:group={view.ui.tab} /><span>Stations</span></label>
      <button class="text-btn" type="button" onclick={() => ((explorer.zone = "ALL"), (explorer.views = []))}>Show all zones</button>
    </div>
  {/if}
  {#if isZone && view.ui.tab === "stations"}
    <div class="controls">
      <input class="filter-input" type="text" placeholder="Filter by name, code or state" aria-label="Filter stations" bind:value={view.ui.stationQuery} oninput={() => (view.ui.stationLimit = 100)} />
      <select aria-label="Sort stations" bind:value={view.ui.stationSort}>
        <option value="traffic">Busiest first</option>
        <option value="name">Name (A–Z)</option>
        <option value="state">State (A–Z)</option>
      </select>
      <p class="summary">{Math.min(stations.length, view.ui.stationLimit)} of {stations.length} stations</p>
    </div>
    {#each stations.slice(0, view.ui.stationLimit) as s (s.code)}
      <button class="row" type="button" data-row onclick={() => openStation(s.code)}>
        <span class="row-top"><span class="code">{s.code}</span><span class="row-name">{s.name}</span></span>
        <span class="row-sub">{s.state || "India"} · {s.od} start or end · {s.pass} pass</span>
      </button>
    {/each}
    {#if stations.length > view.ui.stationLimit}
      <button class="btn btn-line more" type="button" data-row onclick={() => (view.ui.stationLimit += 100)}>Show more ({stations.length - view.ui.stationLimit} left)</button>
    {/if}
  {:else}
    <TrainList trains={data.trains || []} ui={view.ui} />
  {/if}
{/if}
