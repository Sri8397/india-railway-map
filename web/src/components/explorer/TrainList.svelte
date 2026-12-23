<script>
  import { openTrain } from "../../lib/explorer.svelte.js";
  import { TRAIN_GROUPS, typeGroup, clockMins, splitTime } from "../../lib/format.js";

  let { trains, ui, roles = false, defaultSort = "duration_asc" } = $props();

  const SORTS = [
    ["duration_asc", "Fastest run", (a, b) => (a.duration_mins || 99999) - (b.duration_mins || 99999)],
    ["duration_desc", "Longest run", (a, b) => (b.duration_mins || 0) - (a.duration_mins || 0)],
    ["departure_asc", "Earliest departure", (a, b) => clockMins(a.departure) - clockMins(b.departure)],
    ["departure_desc", "Latest departure", (a, b) => clockMins(b.departure) - clockMins(a.departure)],
    ["arrival_asc", "Earliest arrival", (a, b) => clockMins(a.arrival) - clockMins(b.arrival)],
    ["arrival_desc", "Latest arrival", (a, b) => clockMins(b.arrival) - clockMins(a.arrival)],
    ["distance_desc", "Longest distance", (a, b) => (b.distance || 0) - (a.distance || 0)],
    ["distance_asc", "Shortest distance", (a, b) => (a.distance || 0) - (b.distance || 0)],
    ["number_asc", "Train number", (a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })],
    ["name_asc", "Train name", (a, b) => a.name.localeCompare(b.name)],
  ];
  const ROLE_LABELS = { origin: "Starts", destination: "Ends", passing: "Passes" };

  function reset() {
    Object.assign(ui, { query: "", role: "all", type: "all", sort: defaultSort, limit: 100 });
  }
  if (ui.sort === undefined) reset();

  const counts = $derived(Object.fromEntries(
    ["origin", "destination", "passing"].map((r) => [r, trains.filter((t) => t.role === r).length]),
  ));
  const list = $derived.by(() => {
    const q = ui.query.trim().toLowerCase();
    return trains
      .filter((t) =>
        (ui.role === "all" || t.role === ui.role) &&
        (ui.type === "all" || typeGroup(t.type) === ui.type) &&
        (!q || `${t.number} ${t.name} ${t.from_code} ${t.from_name} ${t.to_code} ${t.to_name} ${t.type} ${t.zone}`.toLowerCase().includes(q)))
      .sort(SORTS.find(([key]) => key === ui.sort)?.[2]);
  });
  const resetLimit = () => (ui.limit = 100);
</script>

<div class="controls">
  <input class="filter-input" type="text" placeholder="Filter by number, name or station" aria-label="Filter trains" bind:value={ui.query} oninput={resetLimit} />
  {#if roles}
    <div class="chips">
      {#each [["all", "All", trains.length], ["origin", "Starting", counts.origin], ["destination", "Ending", counts.destination], ["passing", "Passing", counts.passing]] as [key, text, n]}
        <label class="choice"><input type="radio" name="role" value={key} bind:group={ui.role} onchange={resetLimit} /><span>{text} <em>{n}</em></span></label>
      {/each}
    </div>
  {/if}
  <div class="controls-row">
    <select aria-label="Train type" bind:value={ui.type} onchange={resetLimit}>
      <option value="all">All train types</option>
      {#each TRAIN_GROUPS as [key, text]}<option value={key}>{text}</option>{/each}
    </select>
    <select aria-label="Sort trains" bind:value={ui.sort}>
      {#each SORTS as [key, text]}<option value={key}>{text}</option>{/each}
    </select>
  </div>
  <p class="summary"><span>{Math.min(list.length, ui.limit)} of {list.length} trains</span><button class="text-btn" type="button" onclick={reset}>Reset filters</button></p>
</div>

{#each list.slice(0, ui.limit) as t (t.number)}
  {@const dep = splitTime(t.departure)}
  {@const arr = splitTime(t.arrival)}
  <button class="row" type="button" data-row onclick={() => openTrain(t.number)}>
    <span class="row-top">
      <span class="code">{t.number}</span>
      <span class="row-name">{t.name}</span>
      {#if ROLE_LABELS[t.role]}<span class="pill">{ROLE_LABELS[t.role]}</span>{/if}
      <span class="pill" class:pill-board={t.type === "VB" || t.type === "VBS"}>{t.type || t.zone || "IR"}</span>
    </span>
    <span class="row-sub">{t.from_code} {dep.time}{#if dep.day}<sup>+{dep.day}</sup>{/if} → {t.to_code} {arr.time}{#if arr.day}<sup>+{arr.day}</sup>{/if}</span>
    <span class="row-sub">{t.duration_h || 0}h {String(t.duration_m || 0).padStart(2, "0")}m · {t.distance || 0} km{t.classes ? ` · ${t.classes}` : ""}</span>
  </button>
{:else}
  <p class="empty">No trains match these filters.</p>
{/each}
{#if list.length > ui.limit}
  <button class="btn btn-line more" type="button" data-row onclick={() => (ui.limit += 100)}>Show more ({list.length - ui.limit} left)</button>
{/if}
