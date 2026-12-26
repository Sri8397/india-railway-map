<script>
  import { tick } from "svelte";
  import { ai, enquiry, askEnquiry, newEnquiry } from "../lib/ai.svelte.js";
  import { journeyUrl } from "../lib/journey.svelte.js";
  import { formatDate } from "../lib/format.js";
  import { link } from "../lib/router.svelte.js";

  const EXAMPLES = [
    "Which direct trains go from Pune to Nagpur tomorrow?",
    "Where does 12951 stop?",
    "कल दिल्ली से लखनऊ की ट्रेन?",
    "How many trains stop at Bhopal?",
  ];

  let input = $state();
  let thread = $state();

  async function ask(text) {
    const sent = askEnquiry(text);
    await showLast();
    await sent;
    await showLast();
    // On a phone, focusing would bring the keyboard up over the answer.
    if (matchMedia("(pointer: fine)").matches) input?.focus();
  }

  async function showLast() {
    await tick();
    thread?.querySelector(".enquiry-list > li:last-child")?.scrollIntoView({ block: "nearest" });
  }

  const linkHref = (l) => (l.type === "trip" ? journeyUrl(l) : `/map?train=${encodeURIComponent(l.number)}`);
  const linkText = (l) =>
    l.type === "trip"
      ? `${l.fromName} → ${l.toName}${l.date ? `, ${formatDate(l.date)}` : ""}`
      : `Train ${l.number} on the map`;
</script>

<main id="main" class="enquiry">
  <div class="wrap">
    <div class="enquiry-top">
      <h1 class="enquiry-sign"><span lang="hi">पूछताछ</span> Enquiry</h1>
      {#if enquiry.messages.length}
        <button class="btn btn-sm btn-line" type="button" onclick={() => (newEnquiry(), input?.focus())}>Start again</button>
      {/if}
    </div>

    {#if ai.ready && !ai.enabled}
      <div class="state">
        <h2>The counter is closed</h2>
        <p>Enquiries are not set up on this server. The journey search works as usual.</p>
        <a class="btn btn-go" href="/" use:link>Find a train</a>
      </div>
    {:else}
      <div class="enquiry-thread" bind:this={thread} aria-live="polite">
        {#if !enquiry.messages.length}
          <p class="lead">Ask about trains, stops and times, in English or Hindi.</p>
          <ul class="enquiry-examples">
            {#each EXAMPLES as example}
              <li><button class="btn btn-sm btn-line" type="button" disabled={enquiry.busy} onclick={() => ask(example)}>{example}</button></li>
            {/each}
          </ul>
        {/if}
        <ol class="enquiry-list">
          {#each enquiry.messages as message}
            <li class={message.role === "user" ? "asked" : "answered"}>
              <span class="visually-hidden">{message.role === "user" ? "You asked:" : "Answer:"}</span>
              <p>{message.text}</p>
              {#if message.links?.length}
                <div class="enquiry-links">
                  {#each message.links as l}<a class="btn btn-sm btn-line" href={linkHref(l)} use:link>{linkText(l)}</a>{/each}
                </div>
              {/if}
            </li>
          {/each}
          {#if enquiry.busy}
            <li class="waiting"><div class="loader" aria-hidden="true"></div><p>Checking the timetable…</p></li>
          {/if}
        </ol>
      </div>

      <form class="enquiry-ask" onsubmit={(e) => (e.preventDefault(), ask(enquiry.draft))}>
        {#if enquiry.error}<p class="form-error" role="alert">{enquiry.error}</p>{/if}
        <div class="say-row">
          <input type="text" maxlength="300" autocomplete="off" enterkeyhint="send" aria-label="Your question"
            placeholder={enquiry.messages.length ? "Ask something else" : "Type your question"}
            bind:value={enquiry.draft} bind:this={input} />
          <button class="btn btn-go" type="submit" disabled={enquiry.busy || !enquiry.draft.trim()}>Ask</button>
        </div>
        <p class="note">Written by AI from RailScanner’s timetable, and it can be wrong. Questions are sent to Cloudflare, so leave out personal details.</p>
      </form>
    {/if}
  </div>
</main>
