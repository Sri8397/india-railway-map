<script>
  import { untrack, tick } from "svelte";
  import SearchForm from "../components/SearchForm.svelte";
  import JourneyCard from "../components/JourneyCard.svelte";
  import MiniMap from "../components/MiniMap.svelte";
  import Booking from "./Booking.svelte";
  import { journey, loadJourney, journeyUrl, visibleOptions, allowedOptions, usesNearby, selectedOption, fastestOf } from "../lib/journey.svelte.js";
  import { route, navigate, link } from "../lib/router.svelte.js";
  import { formatDate, shiftDate, localDateString, plural } from "../lib/format.js";

  $effect(() => {
    const query = route.search;
    untrack(() => loadJourney(query));
  });

  let editing = $state(false);
  let filtersOpen = $state(false); // phones only: wider screens always show them
  let headHeight = $state(0); // the side columns stick below the pinned header
  const list = $derived(visibleOptions());
  const selected = $derived(selectedOption(list));
  const fastest = $derived(fastestOf(list));
  const all = $derived(allowedOptions());
  const nearbyCount = $derived((journey.results?.options ?? []).filter(usesNearby).length);
  const stops = $derived([
    ["all", "All", all.length],
    ["direct", "Direct", all.filter((o) => !o.transfers).length],
    ["one", "1 change", all.filter((o) => o.transfers === 1).length],
    ["two", "2+ changes", all.filter((o) => o.transfers >= 2).length],
  ]);
  const filtersOn = $derived(
    [journey.filter !== "all", journey.timeWindow !== "all", journey.sort !== "fastest", !journey.nearby].filter(Boolean).length
  );
  const windows = [["all", "Any time"], ["morning", "Morning"], ["afternoon", "Afternoon"], ["evening", "Evening"], ["night", "Night"]];
  const codes = $derived(new URLSearchParams(route.search));

  const setDate = (date) =>
    navigate(journeyUrl({ from: codes.get("from"), to: codes.get("to"), date, directOnly: codes.get("direct") === "1" }));

  function showOnMap(option) {
    journey.selectedId = option.id;
    navigate("/map?journey=1");
  }

  async function edit() {
    editing = !editing;
    if (editing) {
      window.scrollTo(0, 0); // the open form is not pinned, so go to where it is
      await tick();
      document.getElementById("from")?.focus();
    }
  }
</script>

{#if codes.get("book")}
  <Booking />
{:else}
<main id="main" class="results" style:--head-h="{headHeight}px">
  <section class="results-head" class:pinned={!editing && codes.get("from") && codes.get("to")} bind:clientHeight={headHeight}>
    <div class="wrap">
      {#if !codes.get("from") || !codes.get("to")}
        <h1>Where are you going?</h1>
        <SearchForm />
      {:else}
        <div class="results-title">
          <div>
            <h1>{journey.from?.name ?? codes.get("from")} <span aria-label="to">→</span> {journey.to?.name ?? codes.get("to")}</h1>
            <p class="results-codes">{codes.get("from")} → {codes.get("to")}{codes.get("direct") === "1" ? " · direct only" : ""}</p>
          </div>
          <div class="results-tools">
            {#if journey.date}
              <div class="datestep">
                <button type="button" aria-label="Previous date" onclick={() => setDate(shiftDate(journey.date, -1))}>‹</button>
                <span>{formatDate(journey.date)}<i class="wide">, {journey.date.slice(0, 4)}</i></span>
                <button type="button" aria-label="Next date" onclick={() => setDate(shiftDate(journey.date, 1))}>›</button>
              </div>
              <button class="btn btn-sm btn-line" type="button" onclick={() => setDate("")}>Any day</button>
            {:else}
              <button class="btn btn-sm btn-line" type="button" onclick={() => setDate(localDateString())}>Any day · check today</button>
            {/if}
            <button class="btn btn-sm btn-line" type="button" aria-expanded={editing} onclick={edit}><span>Change <i class="wide">search</i></span></button>
          </div>
        </div>
        {#if editing && journey.from}<SearchForm compact onsearch={() => (editing = false)} />{/if}
      {/if}
    </div>
  </section>

  {#if journey.loading}
    <div class="wrap state" role="status"><div class="loader" aria-hidden="true"></div><p>Checking every connection…</p></div>
  {:else if journey.error}
    <div class="wrap state" role="alert">
      <h2>We couldn’t search that trip</h2>
      <p>{journey.error}</p>
      <a class="btn btn-go" href="/" use:link>Start a new search</a>
    </div>
  {:else if journey.results}
    <div class="wrap results-grid">
      <div class="filter-bar">
        <p class="count" role="status">{plural(list.length, "journey")}</p>
        <button class="btn btn-sm btn-line" type="button" aria-expanded={filtersOpen} aria-controls="filters" onclick={() => (filtersOpen = !filtersOpen)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
          Filter{#if filtersOn}<em aria-label="{filtersOn} on">{filtersOn}</em>{/if}
        </button>
      </div>
      <aside id="filters" class={["filters", filtersOpen && "open"]} aria-label="Filters">
        <fieldset>
          <legend>Changes</legend>
          {#each stops as [key, label, count]}
            <label class="choice"><input type="radio" name="stops" value={key} bind:group={journey.filter} /><span>{label} <em>{count}</em></span></label>
          {/each}
        </fieldset>
        <fieldset>
          <legend>Departure</legend>
          {#each windows as [key, label]}
            <label class="choice"><input type="radio" name="window" value={key} bind:group={journey.timeWindow} /><span>{label}</span></label>
          {/each}
        </fieldset>
        <div class="field">
          <label for="sort">Sort by</label>
          <select id="sort" bind:value={journey.sort}>
            <option value="fastest">Fastest first</option>
            <option value="earliest">Earliest departure</option>
            <option value="fewest">Fewest changes</option>
          </select>
        </div>
        {#if nearbyCount}
          <label class="tick"><input type="checkbox" bind:checked={journey.nearby} /> Nearby stations ({nearbyCount})</label>
        {/if}
        <button class="btn btn-sm btn-go filters-done" type="button" onclick={() => (filtersOpen = false)}>Show {plural(list.length, "journey")}</button>
      </aside>

      <section class="ticket-list" aria-live="polite">
        <p class="count">{plural(list.length, "journey")}</p>
        {#if !journey.date}<p class="notice">Showing the whole week. Trips that aren’t possible every day show the days they leave your station.</p>{/if}
        {#each list as option (option.id)}
          <JourneyCard {option} selected={option.id === selected?.id} fastest={option.id === fastest?.id}
            onselect={() => (journey.selectedId = option.id)} onmap={() => showOnMap(option)} />
        {:else}
          <div class="state">
            <h2>No journeys match</h2>
            <p>{all.length ? "Try another change filter or departure time." : journey.date ? "Nothing runs for this trip on that date. Try another day." : "We found no route between these stations."}</p>
          </div>
        {/each}
      </section>

      <aside class="preview">
        {#if selected}
          <h2>Route preview</h2>
          <MiniMap option={selected} />
          <button class="btn btn-go" type="button" onclick={() => showOnMap(selected)}>Open on the big map</button>
        {/if}
        <p class="note">Scheduled times only, no fares yet. Select opens the trip’s ticket page. Changes allow at least 40 minutes.{journey.nearby ? " Stations within 25 km are included." : ""}</p>
      </aside>
    </div>
  {/if}
</main>
{/if}
