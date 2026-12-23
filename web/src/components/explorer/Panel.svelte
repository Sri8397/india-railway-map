<script>
  import { tick } from "svelte";
  import StationPanel from "./StationPanel.svelte";
  import TrainPanel from "./TrainPanel.svelte";
  import TrainsPanel from "./TrainsPanel.svelte";
  import JourneyPanel from "./JourneyPanel.svelte";
  import { explorer, goBack, closePanel } from "../../lib/explorer.svelte.js";

  let { view, atlas, element = $bindable() } = $props();
  let body;

  const BADGES = { station: "Station", train: "Train", zone: "Zone", all: "All India", journey: "Journey" };
  const label = (v) => (v.type === "station" || v.type === "train" ? v.id : v.type === "zone" ? `${v.id} zone` : v.type === "all" ? "All trains" : "Journeys");
  const previous = $derived(explorer.views.at(-2));

  async function restore() {
    await tick();
    if (body) body.scrollTop = view.scroll;
  }

  // Arrow keys (or j / k) walk the list rows.
  function onkeydown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const inField = e.target.matches("input, select");
    if (inField && !["ArrowDown", "Enter"].includes(e.key)) return;
    if (e.target.matches("select")) return;
    const rows = [...body.querySelectorAll("[data-row]")];
    const at = rows.indexOf(e.target);
    let next;
    if (e.key === "ArrowDown" || e.key === "j" || (inField && e.key === "Enter")) next = at + 1;
    else if (e.key === "ArrowUp" || e.key === "k") next = at - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = rows.length - 1;
    else return;
    if (!rows.length) return;
    e.preventDefault();
    rows[Math.max(0, Math.min(next, rows.length - 1))].focus();
  }
</script>

<aside class="panel" aria-label="Details" tabindex="-1" bind:this={element} {onkeydown}>
  <div class="panel-top">
    {#if previous}<button class="btn btn-sm btn-line" type="button" onclick={goBack} title="Back (Backspace)">← {label(previous)}</button>{/if}
    <span class="pill pill-board">{BADGES[view.type]}</span>
    <button class="close" type="button" onclick={closePanel} aria-label="Close panel" title="Close (Esc)">×</button>
  </div>
  <div class="panel-body" bind:this={body} onscroll={() => (view.scroll = body.scrollTop)}>
    {#if view.type === "station"}
      <StationPanel {view} {atlas} {restore} />
    {:else if view.type === "train"}
      <TrainPanel {view} {atlas} {restore} />
    {:else if view.type === "journey"}
      <JourneyPanel />
    {:else}
      <TrainsPanel {view} {restore} />
    {/if}
  </div>
</aside>
