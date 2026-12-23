<script>
  import { changesLabel, daysLabel, duration, uncheckedTrains, legColors } from "../lib/format.js";
  import { theme } from "../lib/theme.svelte.js";
  import { journey, journeyUrl } from "../lib/journey.svelte.js";
  import { link } from "../lib/router.svelte.js";

  let { option, selected = false, fastest = false, onselect, onmap, ontrain, onstation } = $props();
  // Select opens this trip's own page, which reloads the same search.
  const bookUrl = $derived(
    journey.from && journey.to
      ? `${journeyUrl({ from: journey.from.code, to: journey.to.code, date: journey.date, directOnly: journey.directOnly })}&book=${encodeURIComponent(option.id)}`
      : "/"
  );
  const first = $derived(option.legs[0].board);
  const last = $derived(option.legs.at(-1).alight);
  const unchecked = $derived(uncheckedTrains(option));
  // Ends of the trip that use a station near the searched one.
  const nearby = $derived(
    [
      ["Departs", first, journey.results?.from.code],
      ["Arrives", last, journey.results?.to.code],
    ].filter(([, stop]) => stop.awayKm)
  );
</script>

<article class="ticket" class:selected>
  <button class="ticket-main" type="button" aria-expanded={selected} onclick={onselect}>
    <span class="ticket-end">
      <strong>{option.depart}{#if option.departDayOffset}<sup>+{option.departDayOffset}</sup>{/if}</strong>
      <span>{first.code}</span>
    </span>
    <span class="ticket-mid">
      <span class="ticket-duration">{duration(option.durationMins)}</span>
      <span class="ticket-line">{#each option.changes as _}<i></i>{/each}</span>
      <span class="ticket-changes">{changesLabel(option.transfers)}</span>
    </span>
    <span class="ticket-end right">
      <strong>{option.arrive}{#if option.arriveDayOffset}<sup>+{option.arriveDayOffset}</sup>{/if}</strong>
      <span>{last.code}</span>
    </span>
  </button>
  <div class="ticket-stub">
    {#if fastest}<span class="pill pill-board">Fastest</span>{/if}
    {#if option.days}<span class="pill">{daysLabel(option.days)}</span>{/if}
    {#each nearby as [verb, stop, searched]}
      <span class="pill">{verb} {stop.name} ({stop.code}) · {stop.awayKm} km from {searched}</span>
    {/each}
    {#if !selected}{#each option.legs as leg}<span class="pill">{leg.train.number} {option.legs.length === 1 ? leg.train.name : ""}</span>{/each}{/if}
    {#each option.changes as c}<span class="pill">Change at {c.code} · {duration(c.layoverMins)}</span>{/each}
    {#if unchecked.length}
      <span class="pill">{option.legs.length > 1 ? `${unchecked.map((t) => t.number).join(", ")}: times` : "Times"} not checked recently</span>
    {/if}
    <span class="stub-actions">
      {#if onmap}<button class="btn btn-sm btn-line stub-map" type="button" onclick={onmap}>Show on map</button>{/if}
      <a class="btn btn-sm btn-go" href={bookUrl} use:link>Select →</a>
    </span>
  </div>
  {#if selected}
    <ol class="legs">
      {#each option.legs as leg, i}
        <li style="--leg:{legColors(theme.dark)[i % 3]}">
          <p class="leg-title">{leg.train.number} · {leg.train.name}{#if leg.train.type} <span class="pill">{leg.train.type}</span>{/if}</p>
          <p>
            <b>{leg.board.code}</b> {leg.board.time}{#if leg.board.dayOffset}<sup>+{leg.board.dayOffset}</sup>{/if}
            → <b>{leg.alight.code}</b> {leg.alight.time}{#if leg.alight.dayOffset}<sup>+{leg.alight.dayOffset}</sup>{/if}
            · {duration(leg.durationMins)}
          </p>
          {#if ontrain}<button class="text-btn" type="button" onclick={() => ontrain(leg.train.number)}>Train details</button>{/if}
        </li>
        {#if option.changes[i]}
          {@const c = option.changes[i]}
          <li class="wait">
            Change at <b>{c.name} ({c.code})</b> · {duration(c.layoverMins)} wait
            {#if onstation}<button class="text-btn" type="button" onclick={() => onstation(c.code)}>Station</button>{/if}
          </li>
        {/if}
      {/each}
    </ol>
  {/if}
</article>
