<script>
  import { onMount } from "svelte";
  import { watch } from "../../lib/api.js";
  import { explorer, openStation, openTrain } from "../../lib/explorer.svelte.js";
  import { boundsOf } from "../../lib/map/controller.js";
  import { WEEK, clockMins, duration, splitTime } from "../../lib/format.js";

  let { view, atlas, restore } = $props();
  let data = $state.raw(null);
  let error = $state("");

  view.ui.query ??= "";
  view.ui.order ??= "route";
  view.ui.open ??= [];
  view.ui.openAll ??= false;

  onMount(() => {
    let first = true;
    return watch(`/api/train/${encodeURIComponent(view.id)}`, (d) => {
      data = d;
      explorer.train = { number: d.train.number, name: d.train.name, geojson: d.geojson, stops: d.stops || [], visible: true };
      if (!first) return;
      first = false;
      atlas.fit(boundsOf(d.geojson.geometry.coordinates), { maxZoom: 9 });
      restore();
    }, (e) => (error = e.message));
  });

  const train = $derived(data?.train);
  const stops = $derived.by(() => {
    let seq = 0;
    return (data?.stops ?? []).map((s, idx) => ({ ...s, idx, seq: s.is_stop !== false ? ++seq : null }));
  });
  const timed = $derived(stops.filter((s) => s.seq && !s.inferred && (s.arrival || s.departure)));

  const averageLeg = $derived.by(() => {
    const legs = [];
    const day = (s, kind) => Number((kind === "departure" ? s.departureDay : s.arrivalDay) ?? s.day) || 1;
    for (let i = 0; i + 1 < timed.length; i++) {
      const [a, b] = [timed[i], timed[i + 1]];
      const dep = clockMins(a.departure || a.arrival);
      const arr = clockMins(b.arrival || b.departure);
      if (dep === 99999 || arr === 99999) continue;
      let mins = arr - dep + (day(b, b.arrival ? "arrival" : "departure") - day(a, a.departure ? "departure" : "arrival")) * 1440;
      if (mins < 0) mins += 1440;
      if (mins > 0) legs.push(mins);
    }
    return legs.length ? legs.reduce((a, b) => a + b, 0) / legs.length : null;
  });

  const runDays = $derived(new Set((train?.days ?? []).map((d) => String(d).slice(0, 3))));
  const offDays = $derived(WEEK.filter((d) => !runDays.has(d)));

  // Non-stopping stations between two halts collapse into one row.
  const rows = $derived.by(() => {
    const q = view.ui.query.trim().toLowerCase();
    let list = view.ui.order === "reverse" ? stops.toReversed() : stops.slice();
    if (view.ui.order === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    if (q) return list.filter((s) => `${s.name} ${s.code} ${s.zone}`.toLowerCase().includes(q)).map((stop) => ({ stop }));
    const out = [];
    let group = [];
    const flush = () => {
      if (group.length) out.push({ id: `seg-${Math.min(group[0].idx, group.at(-1).idx)}`, group });
      group = [];
    };
    if (view.ui.order === "name") {
      for (const s of list) (s.seq ? out.push({ stop: s }) : group.push(s));
    } else {
      for (const s of list) {
        if (!s.seq) group.push(s);
        else {
          flush();
          out.push({ stop: s });
        }
      }
    }
    flush();
    return out;
  });
  const segmentIds = $derived(rows.filter((r) => r.group).map((r) => r.id));
  const allOpen = $derived(view.ui.openAll || (segmentIds.length > 0 && segmentIds.every((id) => view.ui.open.includes(id))));
  const isOpen = (id) => view.ui.openAll || view.ui.open.includes(id);

  function toggleSegment(id) {
    const current = view.ui.openAll ? segmentIds : [...view.ui.open];
    view.ui.openAll = false;
    view.ui.open = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
  }

  const badge = (s) => {
    if (!s.seq) return "Passes";
    if (s.inferred) return "Inferred";
    if (s.idx === 0) return "Origin";
    if (s.idx === stops.length - 1) return "Terminus";
    return s.halt_mins > 0 ? `${s.halt_mins}m halt` : "";
  };
  const timing = (s) => {
    if (s.inferred) return "Intermediate station, no timetable";
    if (!s.seq) return s.arrival || s.departure ? `Passes ${s.arrival || s.departure}` : "Non-stop pass";
    return [s.arrival && `Arr ${s.arrival}`, s.departure && `Dep ${s.departure}`].filter(Boolean).join(" · ") || "Scheduled stop";
  };

</script>

{#snippet stopRow(s)}
  <svelte:element
    this={s.has_station === false ? "div" : "button"}
    class="stop"
    class:passing={!s.seq}
    data-row={s.has_station === false ? undefined : ""}
    type={s.has_station === false ? undefined : "button"}
    role={s.has_station === false ? undefined : "button"}
    onclick={s.has_station === false ? undefined : () => openStation(s.code)}
  >
    <span class="row-top">
      <span class="row-name">{s.name}</span>
      {#if badge(s)}<span class="pill" class:pill-board={s.idx === 0 || s.idx === stops.length - 1}>{badge(s)}</span>{/if}
      <span class="code">{s.code}</span>
    </span>
    <span class="row-sub">{timing(s)}{s.day ? ` · Day ${s.day}` : ""} · {s.zone || "IR"}</span>
  </svelte:element>
{/snippet}

{#if train}
  {@const dep = splitTime(train.departure)}
  {@const arr = splitTime(train.arrival)}
  <h2><span class="code">{train.number}</span> {train.name}</h2>
  <p class="sub">{train.from_name} ({train.from_code}) → {train.to_name} ({train.to_code}){data.refreshing ? " · Updating timetable…" : ""}</p>

  <div class="actions">
    <button class="btn btn-sm btn-line" type="button" aria-pressed={explorer.train?.visible ?? false}
      onclick={() => explorer.train && (explorer.train.visible = !explorer.train.visible)}>
      {explorer.train?.visible ? "Hide route" : "Show route"}
    </button>
    {#if train.return_train}<button class="btn btn-sm btn-line" type="button" onclick={() => openTrain(train.return_train)}>Return: {train.return_train}</button>{/if}
  </div>

  <dl class="facts">
    <div><dt>Departs</dt><dd>{dep.time}{#if dep.day}<sup>+{dep.day}</sup>{/if}</dd></div>
    <div><dt>Arrives</dt><dd>{arr.time}{#if arr.day}<sup>+{arr.day}</sup>{/if}</dd></div>
    <div><dt>Run time</dt><dd>{train.duration_h}h {String(train.duration_m || 0).padStart(2, "0")}m</dd></div>
    <div><dt>Distance</dt><dd>{train.distance} km</dd></div>
    <div><dt>Stops</dt><dd>{timed.length || "—"}</dd></div>
    <div><dt>Avg between stops</dt><dd>{averageLeg != null ? duration(averageLeg) : "—"}</dd></div>
    <div><dt>Type / zone</dt><dd>{train.type || "Exp"} · {train.zone || "IR"}</dd></div>
    {#if train.classes}<div class="wide"><dt>Classes</dt><dd>{train.classes}</dd></div>{/if}
  </dl>

  {#if runDays.size}
    <div class="week">
      <p>{offDays.length ? `Runs ${runDays.size} days · no ${offDays.join(", ")}` : "Runs daily"}</p>
      <ul aria-label="Days of operation">
        {#each WEEK as d}<li class:on={runDays.has(d)} title="{d}: {runDays.has(d) ? 'runs' : 'no service'}">{d}</li>{/each}
      </ul>
      <p class="note">Day 1 is the departure day from {train.from_name || train.from_code}.</p>
    </div>
  {/if}

  <div class="controls">
    <div class="controls-row">
      <input class="filter-input" type="text" placeholder="Filter stops" aria-label="Filter stops" bind:value={view.ui.query} />
      <select aria-label="Stop order" bind:value={view.ui.order}>
        <option value="route">Route order</option>
        <option value="reverse">Reverse order</option>
        <option value="name">Name (A–Z)</option>
      </select>
    </div>
    <p class="summary">
      <span>{timed.length} stops · {stops.filter((s) => !s.seq).length} passing</span>
      {#if segmentIds.length}<button class="text-btn" type="button" onclick={() => ((view.ui.openAll = !allOpen), (view.ui.open = []))}>{allOpen ? "Collapse passing" : "Expand passing"}</button>{/if}
    </p>
  </div>

  <div class="line">
    {#each rows as r (r.id ?? r.stop.idx)}
      {#if r.stop}
        {@render stopRow(r.stop)}
      {:else}
        <button class="passing-toggle" type="button" data-row aria-expanded={isOpen(r.id)} onclick={() => toggleSegment(r.id)}>
          <span>{isOpen(r.id) ? "▾" : "▸"} {r.group.length} passing {r.group.length === 1 ? "station" : "stations"}</span>
          <span class="row-sub">{isOpen(r.id) ? "Hide" : r.group.slice(0, 3).map((s) => s.code).join(", ") + (r.group.length > 3 ? ` +${r.group.length - 3}` : "")}</span>
        </button>
        {#if isOpen(r.id)}{#each r.group as s (s.idx)}{@render stopRow(s)}{/each}{/if}
      {/if}
    {:else}
      <p class="empty">No stations match “{view.ui.query}”.</p>
    {/each}
  </div>
{:else}
  <p class="empty" role="status">{error || "Loading train…"}</p>
{/if}
