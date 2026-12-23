<script>
  import { route } from "./lib/router.svelte.js";
  import Header from "./components/Header.svelte";
  import Home from "./pages/Home.svelte";
  import Results from "./pages/Results.svelte";
  import MapExplorer from "./pages/MapExplorer.svelte";

  const onMap = $derived(route.path === "/map");
  // The map is built on first visit, then kept so it remembers where you were.
  let mapVisited = $state(false);
  $effect(() => {
    if (onMap) mapVisited = true;
    document.body.classList.toggle("on-map", onMap);
    if (!onMap) document.title = route.path === "/journey" ? "Trains · RailScanner" : "RailScanner · Find your train across India";
    else document.title = "Network map · RailScanner";
  });
</script>

<a class="skip" href="#main">Skip to content</a>
<Header />
{#if route.path === "/journey"}
  <Results />
{:else if !onMap}
  <Home />
{/if}
{#if mapVisited}
  <MapExplorer active={onMap} />
{/if}
