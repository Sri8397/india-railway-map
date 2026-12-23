<script>
  import { onMount, untrack } from "svelte";
  import Combobox from "../components/Combobox.svelte";
  import Panel from "../components/explorer/Panel.svelte";
  import { createAtlas } from "../lib/map/controller.js";
  import { lineColors } from "../lib/map/style.js";
  import { search } from "../lib/api.js";
  import { route, navigate } from "../lib/router.svelte.js";
  import { journey, selectedOption } from "../lib/journey.svelte.js";
  import {
    explorer, currentView, openView, openStation, openTrain, goBack, closePanel, showAllLayers, toggleGroup,
  } from "../lib/explorer.svelte.js";
  import { ZONES } from "../lib/format.js";
  import { theme, toggleTheme } from "../lib/theme.svelte.js";

  let { active } = $props();

  let container, hoverPill, shortcuts, panel = $state(), searchInput = $state(), zoneSelect;
  let atlas = $state.raw(null);
  let query = $state("");
  let mapReady = $state(false);
  let layersOpen = $state(false);
  const view = $derived(currentView());

  const SECTIONS = [
    ["Train services", [["vb", "Vande Bharat"], ["premium", "Rajdhani / Shatabdi"], ["superfast", "Superfast"], ["express", "Express / Mail"], ["passenger", "Passenger / MEMU"]]],
    ["Track", [["base", "Broad gauge"], ["freight", "Freight corridor"], ["suburban", "Suburban / metro"], ["narrow", "Narrow / mountain"], ["construction", "Proposed / building"], ["bypass", "Sidings / bypass"]]],
  ];
  const swatches = $derived(lineColors({ dark: theme.dark, fullColor: explorer.fullColor }));
  const SHORTCUTS = [
    ["/", "Search"], ["p", "Plan a journey"], ["z", "Choose a zone"], ["a", "All trains"], 
    ["t", "Day or night"], ["r", "Reset the map"],
    ["g", "Focus the map"], ["i", "Focus the side panel"], ["↑ ↓ or j k", "Move through a list"], ["Backspace", "Back"],
    ["c", "Clear the train route"], ["Esc", "Close"], ["?", "This help"],
  ];

  onMount(() => {
    const created = createAtlas({
      container,
      hoverPill,
      onStation: openStation,
    });
    atlas = created;
    created.whenReady(() => (mapReady = true));
  });

  $effect(() => {
    const layers = { theme: theme.dark ? "dark" : "classic", fullColor: explorer.fullColor, groups: { ...explorer.groups } };
    atlas?.setLayers(layers);
  });

  $effect(() => {
    const zone = explorer.zone;
    untrack(() => atlas?.setZone(zone));
  });

  $effect(() => {
    const train = $state.snapshot(explorer.train);
    untrack(() => atlas?.setTrain(train));
  });

  $effect(() => {
    const isJourney = view?.type === "journey";
    const option = isJourney && journey.results ? $state.snapshot(selectedOption()) : null;
    untrack(() => {
      if (isJourney) explorer.train = null;
      atlas?.showJourney(option);
    });
  });

  // Links such as /map?train=12951 open straight into that view.
  $effect(() => {
    if (!active || !atlas || !route.search) return;
    const params = new URLSearchParams(route.search);
    untrack(() => {
      if (params.get("station")) openStation(params.get("station"));
      else if (params.get("train")) openTrain(params.get("train"));
      else if (params.get("zone")) chooseZone(params.get("zone"));
      else if (params.get("trains")) openView("all");
      else if (params.get("journey")) openView("journey");
      navigate("/map", { replace: true });
    });
  });

  async function loadSearch(q) {
    const { stations, trains } = await search(q);
    return [
      { label: "Stations", items: stations.map((s) => ({ key: s.code, code: s.code, main: s.name, sub: s.zone || s.state, data: { station: s.code } })) },
      { label: "Trains", items: trains.map((t) => ({ key: t.number, code: t.number, main: t.name, sub: `${t.from_code} → ${t.to_code}`, data: { train: t.number } })) },
    ];
  }

  function pickResult({ data }) {
    query = "";
    if (data.station) openStation(data.station);
    else openTrain(data.train);
  }

  function chooseZone(zone) {
    explorer.zone = zone;
    if (zone === "ALL") closePanel();
    else openView("zone", zone);
  }

  function clearRoute() {
    explorer.train = null;
    if (view?.type === "journey") closePanel();
  }

  function reset() {
    explorer.train = null;
    explorer.zone = "ALL";
    closePanel();
    atlas.reset();
  }

  function onkeydown(e) {
    if (!active || !atlas || e.metaKey || e.ctrlKey || e.defaultPrevented || shortcuts.open) return;
    const editable = e.target.closest?.("input, textarea, select");
    if (e.key === "Escape") {
      if (editable) e.target.blur();
      else closePanel();
      return;
    }
    if (editable) return;
    if (e.key === "Backspace" || (e.altKey && e.key === "ArrowLeft") || e.key === "[") {
      if (explorer.views.length > 1) {
        e.preventDefault();
        goBack();
      }
      return;
    }
    if (e.altKey) return;
    const actions = {
      "?": () => shortcuts.showModal(),
      "/": () => searchInput.focus(),
      p: () => navigate("/"),
      z: () => zoneSelect.focus(),
      a: () => openView("all"),
      t: toggleTheme,
      r: reset,
      g: () => atlas.map.getCanvas().focus(),
      i: () => panel?.focus(),
      c: clearRoute,
    };
    if (actions[e.key]) {
      e.preventDefault();
      actions[e.key]();
    }
  }
</script>

<svelte:window {onkeydown} />

<main id={active ? "main" : undefined} class="explorer" class:away={!active} class:has-panel={view} class:dark={theme.dark} inert={!active}>
  <div class="map-canvas" bind:this={container}></div>
  {#if !mapReady}<p class="map-loading" role="status">Drawing the map…</p>{/if}

  <div class="explorer-left">
    <div class="tools">
      <Combobox id="map-search" label="Search stations and trains" placeholder="Search a station or train   /" bind:value={query} bind:input={searchInput} load={loadSearch} onpick={pickResult} />
      <div class="tools-row">
        <select aria-label="Railway zone" bind:this={zoneSelect} value={explorer.zone} onchange={(e) => chooseZone(e.currentTarget.value)}>
          <option value="ALL">All 17 zones</option>
          {#each ZONES as [code, name]}<option value={code}>{code} · {name}</option>{/each}
        </select>
        <button class="btn btn-sm btn-line" type="button" onclick={reset}>Reset</button>
        <button class="btn btn-sm btn-line" type="button" onclick={() => shortcuts.showModal()} aria-label="Keyboard shortcuts">?</button>
      </div>
    </div>
  </div>

  <div class="explorer-bottom">
    <div class="hover-pill hidden" bind:this={hoverPill}></div>
    <div class="layers">
      <div class="layers-head">
        <button class="text-btn" type="button" aria-expanded={layersOpen} onclick={() => (layersOpen = !layersOpen)}>{layersOpen ? "Hide layers" : "Layers"}</button>
        {#if Object.values(explorer.groups).includes(false)}<button class="text-btn" type="button" onclick={showAllLayers}>Show all</button>{/if}
      </div>
      {#if layersOpen}
        {#each SECTIONS as [title, items]}
          <p class="layers-title">{title}</p>
          <div class="layer-chips">
            {#each items as [key, text]}
              <button type="button" style="--swatch:{swatches[key]}" aria-pressed={explorer.groups[key]} onclick={() => toggleGroup(key)}><i></i>{text}</button>
            {/each}
          </div>
        {/each}
        <label class="tick"><input type="checkbox" bind:checked={explorer.fullColor} /> Colour every line type</label>
      {/if}
    </div>
  </div>

  {#if view && atlas}
    {#key view}<Panel {view} {atlas} bind:element={panel} />{/key}
  {/if}

  <dialog class="shortcuts" bind:this={shortcuts} onclick={(e) => e.target === shortcuts && shortcuts.close()}>
    <div>
      <header><h2>Keyboard shortcuts</h2><button class="close" type="button" onclick={() => shortcuts.close()} aria-label="Close">×</button></header>
      <dl>{#each SHORTCUTS as [key, text]}<div><dt><kbd>{key}</kbd></dt><dd>{text}</dd></div>{/each}</dl>
    </div>
  </dialog>
</main>
