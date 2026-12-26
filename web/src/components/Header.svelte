<script>
  import { route, link } from "../lib/router.svelte.js";
  import { ai } from "../lib/ai.svelte.js";
  import ThemeSwitch from "./ThemeSwitch.svelte";
  const links = $derived([
    ["/", "Plan a journey"],
    ["/map", "Network map"],
    ["/map?trains=all", "All trains"],
    ...(ai.enabled ? [["/enquiry", "Enquiry"]] : []),
  ]);
</script>

<header class="top">
  <div class="top-bar">
    <a class="brand" href="/" use:link>
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M7 2h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Zm0 4v5h10V6Zm1.5 7.5a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8Zm7 0a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8ZM8 19l-2 3h2.4l1.4-2h4.4l1.4 2H18l-2-3Z" /></svg>
      </span>
      <span>RailScanner</span>
    </a>
    <nav aria-label="Main">
      {#each links as [href, label]}
        <a {href} use:link aria-current={route.path === href ? "page" : undefined}>{label}</a>
      {/each}
    </nav>
    <ThemeSwitch />
  </div>
  <div class="sleepers" aria-hidden="true"></div>
</header>
