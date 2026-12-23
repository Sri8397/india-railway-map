<script>
  import { theme, toggleTheme } from "../lib/theme.svelte.js";
</script>

<!-- A little stretch of line: the engine runs from day to night and back. -->
<button class="theme-switch" type="button" role="switch" aria-checked={theme.dark} aria-label="Dark mode" title={theme.dark ? "Switch to day" : "Switch to night"} onclick={toggleTheme}>
  <svg viewBox="0 0 84 36" aria-hidden="true">
    <rect class="sky" x="1.5" y="1.5" width="81" height="33" rx="16.5" />

    <g class="sun">
      <circle cx="63" cy="14" r="6" fill="#ffc813" stroke="#141a46" stroke-width="1.5" />
    </g>
    <g class="moon">
      <path d="M22 7a8 8 0 1 0 6 13 7 7 0 0 1-6-13Z" fill="#f4f1d8" />
      <path d="M10 9h2m-1-1v2M34 8h2m-1-1v2M9 20h2m-1-1v2" stroke="#fff" stroke-width="1" stroke-linecap="round" />
    </g>

    <!-- sleepers and rail -->
    <path class="sleeper" d="M13 30v3m7-3v3m7-3v3m7-3v3m7-3v3m7-3v3m7-3v3m7-3v3m7-3v3m7-3v3" stroke-width="2.5" />
    <path class="rail" d="M8 29.5h68" stroke-width="2" stroke-linecap="round" />

    <g class="engine">
      <path class="beam" d="M33 21 52 15v13Z" fill="#ffe9a3" />
      <!-- cab, boiler, chimney -->
      <path class="body" d="M8 26V11h13v6h9a3 3 0 0 1 3 3v6Z" />
      <path class="body" d="M25 17v-5h4v5Z" />
      <rect x="11" y="14" width="7" height="5" rx="1" fill="#ffc813" />
      <path d="M8 23h25" stroke="#c92a20" stroke-width="2" />
      <circle class="wheel" cx="13" cy="26.5" r="3.5" />
      <circle class="wheel" cx="22" cy="26.5" r="3.5" />
      <circle class="wheel" cx="30" cy="27" r="2.8" />
    </g>
  </svg>
</button>

<style>
  .theme-switch { flex: none; width: 84px; height: 36px; padding: 0; background: none; border: 0; border-radius: 18px; }
  svg { display: block; width: 100%; height: 100%; overflow: hidden; }
  .sky { fill: #dff1fb; stroke: #141a46; stroke-width: 3; transition: fill 0.45s; }
  .sleeper, .rail { stroke: #141a46; transition: stroke 0.45s; }
  .body { fill: #141a46; transition: fill 0.45s; }
  .wheel { fill: #141a46; stroke: #fff; stroke-width: 1.2; }
  .engine { transition: transform 0.6s cubic-bezier(0.45, 0, 0.2, 1); }
  .sun, .moon, .beam { transition: opacity 0.45s; }
  .moon, .beam { opacity: 0; }

  [aria-checked="true"] .sky { fill: #000; stroke: #404040; }
  [aria-checked="true"] :is(.sleeper, .rail) { stroke: #8a8a8a; }
  [aria-checked="true"] .body { fill: #6e6e6e; }
  [aria-checked="true"] .engine { transform: translateX(26px); }
  [aria-checked="true"] .sun { opacity: 0; }
  [aria-checked="true"] .moon { opacity: 1; }
  [aria-checked="true"] .beam { opacity: 0.75; }
</style>
