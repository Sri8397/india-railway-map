<script>
  import { ai, readTrip } from "../lib/ai.svelte.js";
  import { journeyUrl } from "../lib/journey.svelte.js";
  import { navigate } from "../lib/router.svelte.js";

  let text = $state("");
  let busy = $state(false);
  let error = $state("");
  let input = $state();

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    error = "";
    if (!text.trim()) {
      error = "Write your trip first, for example: Pune to Nagpur on Friday.";
      input.focus();
      return;
    }
    busy = true;
    try {
      const trip = await readTrip(text);
      // Someone who has already moved to another page stays there.
      if (input?.isConnected) navigate(journeyUrl(trip));
    } catch (err) {
      error = err.message;
    }
    busy = false;
  }
</script>

{#if ai.enabled}
  <form class="say" onsubmit={submit}>
    <label for="say">Or say it your way <span>in English, हिन्दी or Hinglish</span></label>
    <div class="say-row">
      <input id="say" type="text" maxlength="300" autocomplete="off" enterkeyhint="search"
        placeholder="Delhi to Lucknow tomorrow, direct only" aria-describedby={error ? "say-error" : undefined}
        bind:value={text} bind:this={input} />
      <button class="btn btn-line" type="submit" disabled={busy}>{busy ? "Reading…" : "Search"}</button>
    </div>
    {#if error}<p class="form-error" id="say-error" role="alert">{error}</p>{/if}
  </form>
{/if}
