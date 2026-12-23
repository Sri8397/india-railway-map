<script>
  import { visits } from "../lib/visits.svelte.js";

  // At least five flaps, like a station board; more once the count needs them.
  const digits = $derived(String(visits.total ?? 0).padStart(5, "0").split("").map(Number));

  let flaps = $state([]); // cur is falling into place over old; n counts flips
  let timer = null;
  const still = (d) => ({ cur: d, old: d, n: 0, last: false });

  $effect(() => {
    flaps = digits.map(still);
    return stop;
  });

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  // Every flap clacks round to its digit, settling one after another from the left.
  function roll() {
    if (timer || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const left = digits.map((_, i) => 9 + i * 3);
    flaps = digits.map((d, i) => still((((d - left[i]) % 10) + 10) % 10));
    timer = setInterval(() => {
      flaps.forEach((flap, i) => {
        if (!left[i]) return;
        left[i] -= 1;
        flap.old = flap.cur;
        flap.cur = (flap.cur + 1) % 10;
        flap.last = !left[i];
        flap.n += 1;
      });
      if (!left.some(Boolean)) stop();
    }, 100);
  }

  // The footer is far down the page, so wait until the board is on screen.
  function rollWhenSeen(node) {
    const seen = new IntersectionObserver(([entry]) => entry.isIntersecting && roll(), { threshold: 0.9 });
    seen.observe(node);
    return { destroy: () => seen.disconnect() };
  }
</script>

{#if visits.total}
  <div class="visitors">
    <span class="flaps" aria-hidden="true" use:rollWhenSeen onpointerenter={roll}>
      {#each flaps as flap, i (i)}
        <span class="flap">
          <span class="half top"><b>{flap.cur}</b></span>
          <span class="half bottom"><b>{flap.old}</b></span>
          {#if flap.n}
            {#key flap.n}
              <span class="half top fall" class:last={flap.last}><b>{flap.old}</b></span>
              <span class="half bottom rise" class:last={flap.last}><b>{flap.cur}</b></span>
            {/key}
          {/if}
        </span>
      {/each}
    </span>
    <!-- the flaps alone are on show; this says what they count to screen readers -->
    <span class="sr">{visits.total.toLocaleString("en-IN")} unique {visits.total === 1 ? "visitor" : "visitors"}</span>
  </div>
{/if}

<style>
  .visitors { display: flex; justify-content: flex-end; margin-top: 1.1rem; }
  .flaps { display: inline-flex; gap: 3px; padding: 4px; background: #222; border: 2px solid #ffffff2e; border-radius: 10px; }
  .flap { position: relative; width: 1.7rem; height: 2.35rem; perspective: 7rem; color: #141414; font-size: 1.55rem; font-weight: 800; font-stretch: 80%; font-variant-numeric: tabular-nums; }
  /* each half shows its own half of the digit, and hinges on the middle line */
  .half { position: absolute; left: 0; right: 0; height: 50%; overflow: hidden; backface-visibility: hidden; }
  .half b { position: absolute; left: 0; right: 0; height: 2.35rem; line-height: 2.35rem; text-align: center; font-weight: inherit; }
  .top { top: 0; border-radius: 5px 5px 0 0; background: #ffd23f; transform-origin: bottom; box-shadow: inset 0 -1px #1414148c; }
  .top b { top: 0; }
  .bottom { bottom: 0; border-radius: 0 0 5px 5px; background: #f2b705; transform-origin: top; box-shadow: inset 0 1px #1414148c; }
  .bottom b { bottom: 0; }
  .fall { animation: fall 48ms ease-in both; }
  .rise { animation: rise 48ms ease-out 48ms both; }
  /* the final flap lands slower, with a small bounce */
  .fall.last { animation-duration: 160ms; }
  .rise.last { animation: land 320ms ease-out 160ms both; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  @keyframes fall { to { transform: rotateX(-90deg); filter: brightness(0.6); } }
  @keyframes rise { from { transform: rotateX(90deg); filter: brightness(1.2); } }
  @keyframes land { 0% { transform: rotateX(90deg); } 55% { transform: rotateX(0); } 75% { transform: rotateX(24deg); } 100% { transform: rotateX(0); } }
</style>
