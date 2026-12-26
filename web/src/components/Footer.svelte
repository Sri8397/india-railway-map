<script>
  import { link } from "../lib/router.svelte.js";
  import { ai } from "../lib/ai.svelte.js";
  import VisitorBoard from "./VisitorBoard.svelte";
</script>

<footer class="foot">
  <div class="sleepers" aria-hidden="true"></div>
  <div class="wrap foot-cols">
    <div>
      <p class="foot-brand">RailScanner</p>
      <p>An atlas and journey planner for Indian Railways. Scheduled times only; no fares or booking yet.</p>
    </div>
    <div>
      <h2>Explore</h2>
      <a href="/" use:link>Plan a journey</a>
      <a href="/map" use:link>Network map</a>
      <a href="/map?trains=all" use:link>All trains</a>
      {#if ai.enabled}<a href="/enquiry" use:link>Enquiry</a>{/if}
    </div>
    <div>
      <h2>Data</h2>
      <p>Tracks © OpenStreetMap contributors, via HDX. Stations and schedules from DataMeet Railways.</p>
      <VisitorBoard />
    </div>
  </div>
</footer>
