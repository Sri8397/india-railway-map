<script>
  /**
   * A text box with suggestions. `load(query)` returns
   * [{ label, items: [{ key, main, sub, code, data }] }].
   */
  let { id, value = $bindable(""), placeholder = "", load, onpick, onedit, onsubmit, input = $bindable(), label } = $props();

  let groups = $state.raw([]);
  let open = $state(false);
  let active = $state(-1);
  let request = 0;
  let timer;
  const items = $derived(groups.flatMap((g) => g.items));

  function close() {
    open = false;
    active = -1;
  }

  function oninput() {
    onedit?.();
    clearTimeout(timer);
    const q = value.trim();
    const mine = ++request;
    if (!q) return close();
    timer = setTimeout(async () => {
      try {
        const result = await load(q);
        if (mine !== request) return;
        groups = result.filter((g) => g.items.length);
        open = true;
        active = -1;
      } catch {
        close();
      }
    }, 140);
  }

  function pick(item) {
    request++;
    close();
    onpick(item);
  }

  function onkeydown(e) {
    if (open && items.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      active = e.key === "ArrowDown" ? (active + 1) % items.length : (active <= 0 ? items.length : active) - 1;
      document.getElementById(`${id}-opt-${active}`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && items.length) pick(items[Math.max(active, 0)]);
      else onsubmit?.();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (open) close();
      else if (value) {
        value = "";
        onedit?.();
      } else input.blur();
    }
  }
</script>

<div class="combo">
  <input
    {id}
    type="text"
    role="combobox"
    aria-label={label}
    aria-expanded={open}
    aria-controls="{id}-list"
    aria-autocomplete="list"
    aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined}
    autocomplete="off"
    {placeholder}
    bind:value
    bind:this={input}
    {oninput}
    {onkeydown}
    onblur={() => setTimeout(close, 130)}
  />
  {#if open}
    <div class="suggest" id="{id}-list" role="listbox">
      {#each groups as group}
        {#if group.label}<p class="suggest-head">{group.label}</p>{/if}
        {#each group.items as item}
          {@const i = items.indexOf(item)}
          <button
            id="{id}-opt-{i}"
            type="button"
            role="option"
            tabindex="-1"
            aria-selected={i === active}
            onmousedown={(e) => e.preventDefault()}
            onmouseenter={() => (active = i)}
            onclick={() => pick(item)}
          >
            {#if item.code}<span class="code">{item.code}</span>{/if}
            <span class="suggest-main">{item.main}</span>
            <span class="suggest-sub">{item.sub}</span>
          </button>
        {/each}
      {:else}
        <p class="suggest-head">No matches</p>
      {/each}
    </div>
  {/if}
</div>
