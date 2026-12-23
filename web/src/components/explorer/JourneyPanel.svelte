<script>
  import JourneyCard from "../JourneyCard.svelte";
  import { journey, loadJourney, journeyUrl, visibleOptions, selectedOption, fastestOf } from "../../lib/journey.svelte.js";
  import { openStation, openTrain } from "../../lib/explorer.svelte.js";
  import { navigate } from "../../lib/router.svelte.js";
  import { formatDate, shiftDate, localDateString, plural } from "../../lib/format.js";

  const list = $derived(visibleOptions());
  const selected = $derived(selectedOption(list));
  const fastest = $derived(fastestOf(list));
  const query = () => journeyUrl({ from: journey.from.code, to: journey.to.code, date: journey.date, directOnly: journey.directOnly });
  const setDate = (date) =>
    loadJourney(journeyUrl({ from: journey.from.code, to: journey.to.code, date, directOnly: journey.directOnly }).split("?")[1]);
</script>

{#if journey.from && journey.to}
  <h2>{journey.from.name} → {journey.to.name}</h2>
  {#if journey.date}
    <div class="datestep">
      <button type="button" aria-label="Previous date" onclick={() => setDate(shiftDate(journey.date, -1))}>‹</button>
      <span>{formatDate(journey.date, { year: true })}</span>
      <button type="button" aria-label="Next date" onclick={() => setDate(shiftDate(journey.date, 1))}>›</button>
    </div>
  {:else}
    <p class="sub">Any day. Trips that aren’t daily show their days. <button class="text-btn" type="button" onclick={() => setDate(localDateString())}>Check today</button></p>
  {/if}
  <div class="actions">
    <button class="btn btn-sm btn-go" type="button" onclick={() => navigate("/")}>New search</button>
    <button class="btn btn-sm btn-line" type="button" onclick={() => navigate(query())}>Full results</button>
  </div>
  {#if journey.loading}
    <p class="empty" role="status">Checking every connection…</p>
  {:else if journey.error}
    <p class="empty" role="alert">{journey.error}</p>
  {:else}
    <div class="controls">
      <div class="controls-row">
        <select aria-label="Filter by changes" bind:value={journey.filter}>
          <option value="all">All journeys</option>
          <option value="direct">Direct</option>
          <option value="one">1 change</option>
          <option value="two">2+ changes</option>
        </select>
        <select aria-label="Sort journeys" bind:value={journey.sort}>
          <option value="fastest">Fastest first</option>
          <option value="earliest">Earliest departure</option>
          <option value="fewest">Fewest changes</option>
        </select>
      </div>
      <p class="summary">{plural(list.length, "journey")}</p>
    </div>
    {#each list as option (option.id)}
      <JourneyCard {option} selected={option.id === selected?.id} fastest={option.id === fastest?.id}
        onselect={() => (journey.selectedId = option.id)} ontrain={openTrain} onstation={openStation} />
    {:else}
      <p class="empty">No journeys match. Try another filter or date.</p>
    {/each}
  {/if}
{:else}
  <p class="empty">{journey.loading ? "Checking every connection…" : "No journey searched yet."}</p>
{/if}
