<script>
  import { untrack } from "svelte";
  import Combobox from "./Combobox.svelte";
  import { search } from "../lib/api.js";
  import { journey, journeyUrl } from "../lib/journey.svelte.js";
  import { navigate } from "../lib/router.svelte.js";

  let { compact = false, onsearch } = $props();

  const name = (s) => (s ? `${s.name} (${s.code})` : "");
  const initial = untrack(() => ({ from: journey.from, to: journey.to, date: journey.date, direct: journey.directOnly }));
  let from = $state.raw(initial.from);
  let to = $state.raw(initial.to);
  let fromText = $state(name(initial.from));
  let toText = $state(name(initial.to));
  let date = $state(initial.date);
  let directOnly = $state(initial.direct);
  let error = $state("");
  let busy = $state(false);
  let fromInput = $state();

  const load = async (q) => {
    const { stations } = await search(q);
    return [{ items: stations.slice(0, 8).map((s) => ({ key: s.code, code: s.code, main: s.name, sub: s.zone || s.state || "", data: s })) }];
  };

  async function resolve(station, text) {
    if (station) return station;
    const raw = text.trim();
    if (!raw) return null;
    const query = /\(([A-Za-z0-9]{2,8})\)\s*$/.exec(raw)?.[1] ?? raw;
    const { stations } = await search(query);
    return stations.find((s) => String(s.code).toUpperCase() === query.toUpperCase()) ?? stations[0] ?? null;
  }

  function swap() {
    [from, to] = [to, from];
    [fromText, toText] = [toText, fromText];
    error = "";
  }

  async function submit(e) {
    e?.preventDefault();
    error = "";
    busy = true;
    try {
      const [a, b] = await Promise.all([resolve(from, fromText), resolve(to, toText)]);
      if (!a || !b) error = "Pick both stations from the suggestions.";
      else if (a.code === b.code) error = "Those are the same station. Pick a different destination.";
      else {
        const url = journeyUrl({ from: a.code, to: b.code, date, directOnly });
        navigate(url);
        onsearch?.();
      }
    } catch (err) {
      error = err.message;
    }
    busy = false;
  }
</script>

<form class="finder" class:compact onsubmit={submit}>
  <div class="finder-grid">
    <div class="field">
      <label for="from">From</label>
      <Combobox id="from" placeholder="City, station or code" bind:value={fromText} bind:input={fromInput} {load}
        onedit={() => (from = null)} onpick={(i) => ((from = i.data), (fromText = name(i.data)))} onsubmit={submit} />
    </div>
    <button class="swap" type="button" onclick={swap} aria-label="Swap origin and destination" title="Swap">⇄</button>
    <div class="field">
      <label for="to">To</label>
      <Combobox id="to" placeholder="City, station or code" bind:value={toText} {load}
        onedit={() => (to = null)} onpick={(i) => ((to = i.data), (toText = name(i.data)))} onsubmit={submit} />
    </div>
    <div class="field">
      <div class="field-head">
        <label for="date">Travel date <span>(optional)</span></label>
        {#if date}<button class="text-btn" type="button" onclick={() => (date = "")}>Any day</button>{/if}
      </div>
      <input id="date" type="date" bind:value={date} />
    </div>
    <button class="btn btn-go" type="submit" disabled={busy}>{busy ? "Searching…" : "Find trains"}</button>
  </div>
  <label class="tick"><input type="checkbox" bind:checked={directOnly} /> Direct trains only</label>
  {#if error}<p class="form-error" role="alert">{error}</p>{/if}
</form>
