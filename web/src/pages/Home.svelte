<script>
  import SearchForm from "../components/SearchForm.svelte";
  import SayTrip from "../components/SayTrip.svelte";
  import Scene from "../components/Scene.svelte";
  import Footer from "../components/Footer.svelte";
  import { journey, journeyUrl } from "../lib/journey.svelte.js";
  import { link } from "../lib/router.svelte.js";
  import { ZONES } from "../lib/format.js";

  const routes = [
    { from: "NDLS", to: "BCT", hi: ["नई दिल्ली", "मुंबई सेंट्रल"], en: ["New Delhi", "Mumbai Central"] },
    { from: "HWH", to: "MAS", hi: ["हावड़ा", "चेन्नई सेंट्रल"], en: ["Howrah", "Chennai Central"] },
    { from: "PUNE", to: "SBC", hi: ["पुणे", "बेंगलूरु"], en: ["Pune", "Bengaluru"] },
    { from: "NDLS", to: "HWH", hi: ["नई दिल्ली", "हावड़ा"], en: ["New Delhi", "Howrah"] },
  ];

  const tiles = [
    { href: "/map", title: "Network map", text: "Every line in the country, from trunk routes to mountain railways.",
      icon: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3Zm6-3v15m6-12v15" },
    { href: "/map?trains=all", title: "All trains", text: "Filter 5,000+ trains by type, speed, distance or departure.",
      icon: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" },
  ];
</script>

<main id="main">
  <section class="hero">
    <div class="wrap">
      <h1>Find your train,<br />anywhere in India.</h1>
      <p class="lead">Direct trains and smart connections, ranked by how fast you get there.</p>
      <SearchForm />
      <SayTrip />
    </div>
    <Scene />
  </section>

  <section class="wrap block">
    <h2>Popular journeys</h2>
    <ul class="boards">
      {#each routes as r}
        <li>
          <a class="board" href={journeyUrl({ from: r.from, to: r.to, date: journey.date })} use:link>
            {#each [0, 1] as i}
              <span class="board-stop">
                <span class="board-hi" lang="hi">{r.hi[i]}</span>
                <span class="board-en">{r.en[i]}</span>
              </span>
              {#if i === 0}<span class="board-arrow" aria-label="to">↓</span>{/if}
            {/each}
            <span class="board-codes">{r.from} · {r.to}</span>
          </a>
        </li>
      {/each}
    </ul>
  </section>

  <section class="wrap block">
    <h2>Explore the railway</h2>
    <ul class="tiles">
      {#each tiles as t}
        <li>
          <a class="tile" href={t.href} use:link>
            <span class="flag" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={t.icon} /></svg></span>
            <h3>{t.title}</h3>
            <p>{t.text}</p>
          </a>
        </li>
      {/each}
    </ul>
  </section>

  <section class="band">
    <div class="wrap">
      <h2>How we rank journeys</h2>
      <ol class="steps">
        <li><h3>Direct or changing</h3><p>Direct trains first. A change is suggested only when it gets you there quicker.</p></li>
        <li><h3>Safe changes</h3><p>At least 40 minutes at the same station. Pick a date to see only trains running that day.</p></li>
        <li><h3>Fastest first</h3><p>Ordered by total time from departure to arrival, waiting included.</p></li>
      </ol>
    </div>
  </section>

  <section class="wrap block">
    <h2>Browse by railway zone</h2>
    <ul class="zones">
      {#each ZONES as [code, name]}
        <li><a href="/map?zone={code}" use:link><b>{code}</b> {name}</a></li>
      {/each}
    </ul>
  </section>
</main>
<Footer />
