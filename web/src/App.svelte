<script>
  import { route } from "./lib/router.svelte.js";
  import { journey } from "./lib/journey.svelte.js";
  import Header from "./components/Header.svelte";
  import Home from "./pages/Home.svelte";
  import Results from "./pages/Results.svelte";
  import MapExplorer from "./pages/MapExplorer.svelte";
  import Enquiry from "./pages/Enquiry.svelte";
  import { checkAi } from "./lib/ai.svelte.js";

  checkAi();

  const onMap = $derived(route.path === "/map");
  // The map is built on first visit, then kept so it remembers where you were.
  let mapVisited = $state(false);
  // The server gives the first page its own title; later pages are named here.
  const first = { page: location.pathname + location.search, title: document.title };
  const title = $derived.by(() => {
    if (route.path + route.search === first.page) return first.title;
    if (onMap) return "Network map · RailScanner";
    if (route.path === "/enquiry") return "Enquiry: ask about trains · RailScanner";
    if (route.path !== "/journey") return "RailScanner · Find your train across India";
    return journey.from && journey.to ? `${journey.from.name} to ${journey.to.name} trains · RailScanner` : "Trains · RailScanner";
  });
  $effect(() => {
    if (onMap) mapVisited = true;
    document.body.classList.toggle("on-map", onMap);
    document.title = title;
  });
</script>

<a class="skip" href="#main">Skip to content</a>
<Header />
{#if route.path === "/journey"}
  <Results />
{:else if route.path === "/enquiry"}
  <Enquiry />
{:else if !onMap}
  <Home />
{/if}
{#if mapVisited}
  <MapExplorer active={onMap} />
{/if}
