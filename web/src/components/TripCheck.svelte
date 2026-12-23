<script>
  import { watch } from "../lib/api.js";
  import { forgetResults, journey, journeyUrl } from "../lib/journey.svelte.js";
  import { link } from "../lib/router.svelte.js";
  import { legChanges } from "../lib/tripcheck.js";

  // Asks for the current timetable of just this trip's trains. The page is
  // usable meanwhile: this only adds a line, or a warning when a time changed.
  let { option, date } = $props();
  let trains = $state.raw({});
  let waited = $state(false);

  $effect(() => {
    const numbers = [...new Set(option.legs.map((l) => l.train.number))];
    let current = {};
    trains = current;
    waited = false;
    const set = (number, data) => (trains = current = { ...current, [number]: data });
    const stops = numbers.map((n) => watch(`/api/train/${encodeURIComponent(n)}`, (d) => set(n, d), () => set(n, { failed: true })));
    const timer = setTimeout(() => (waited = true), 25000);
    return () => {
      stops.forEach((stop) => stop());
      clearTimeout(timer);
    };
  });

  const DAY = 24 * 60 * 60;
  const known = $derived(option.legs.map((leg) => ({ leg, data: trains[leg.train.number] })));
  const pending = $derived(!waited && known.some(({ data }) => !data || data.refreshing));
  const changes = $derived(known.flatMap(({ leg, data }) => (data?.train && !data.refreshing ? legChanges(leg, data, date) : [])));
  const unconfirmed = $derived([
    ...new Set(
      known
        .filter(({ data }) => !data?.train || data.refreshing || Date.now() / 1000 - (data.train.checkedAt ?? 0) > DAY + 60)
        .map(({ leg }) => leg.train.number)
    ),
  ]);
  const searchUrl = $derived(
    journeyUrl({ from: journey.from.code, to: journey.to.code, date: journey.date, directOnly: journey.directOnly })
  );
</script>

<div class="trip-check" class:changed={changes.length} role="status">
  {#if changes.length}
    <b>The timetable has changed</b>
    <ul>{#each changes as change}<li>{change}</li>{/each}</ul>
    <a class="btn btn-sm btn-line" href={searchUrl} use:link onclick={forgetResults}>See updated trains</a>
  {:else if pending}
    Checking the latest times…
  {:else if unconfirmed.length}
    We couldn’t confirm the latest times for {unconfirmed.join(" and ")}. Check them with the seller before you pay.
  {:else}
    ✓ Times match the latest timetable.
  {/if}
</div>
