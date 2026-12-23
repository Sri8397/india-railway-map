<script>
  import { findTrip, journey, journeyUrl } from "../lib/journey.svelte.js";
  import TripCheck from "../components/TripCheck.svelte";
  import { route, navigate, link } from "../lib/router.svelte.js";
  import { changesLabel, daysLabel, duration, bookingLinks, shiftDate, formatDate, localDateString, legColors } from "../lib/format.js";
  import { theme } from "../lib/theme.svelte.js";

  // Only what is true of each site: there are no ratings or prices to show.
  const SELLERS = {
    ixigo: { tag: "Agent", points: ["Stations and date already filled in", "Press “Show availability” on your train"] },
    ConfirmTkt: { tag: "Agent", points: ["Stations and date already filled in", "Shows fares, waitlist and chance of confirmation"] },
    "IRCTC (official)": { tag: "Railway", points: ["Indian Railways’ own booking site", "Type in the stations and date yourself"] },
  };

  const params = $derived(new URLSearchParams(route.search));
  const search = $derived({
    from: params.get("from"),
    to: params.get("to"),
    date: params.get("date") || "",
    directOnly: params.get("direct") === "1",
  });
  const option = $derived(findTrip(params.get("book")));
  const changing = $derived(option?.legs.length > 1);
  const first = $derived(option?.legs[0].board);
  const last = $derived(option?.legs.at(-1).alight);

  const today = localDateString();
  const date = $derived(journey.date >= today ? journey.date : "");
  let picked = $state("");

  function pickDate(e) {
    e.preventDefault();
    navigate(`${journeyUrl({ ...search, date: picked })}&book=${encodeURIComponent(option.id)}`, { replace: true });
  }

  // The day a stop falls on, once a travel date is known.
  const dayOf = (stop) => (date ? formatDate(shiftDate(date, stop.dayOffset)) : "");
</script>

<main id="main" class="results booking">
  <section class="results-head booking-head">
    <div class="wrap">
      <a class="booking-back" href={journeyUrl(search)} use:link>← Back to results</a>
      <h1>{journey.to?.name ?? search.to}</h1>
      {#if option}
        <p>
          From {journey.from.name} · One way · {date ? formatDate(date, { year: true }) : "No date chosen"} ·
          {changesLabel(option.transfers)}
        </p>
      {/if}
    </div>
  </section>

  <div class="wrap">
    {#if journey.loading}
      <div class="state" role="status"><div class="loader" aria-hidden="true"></div><p>Loading your trip…</p></div>
    {:else if journey.error}
      <div class="state" role="alert">
        <h2>We couldn’t load that trip</h2>
        <p>{journey.error}</p>
      </div>
    {:else if !option}
      <div class="state" role="alert">
        <h2>This trip isn’t available{journey.date ? ` on ${formatDate(journey.date)}` : ""}</h2>
        <p>Go back to the results to choose another train.</p>
      </div>
    {:else}
      <div class="booking-grid">
        <section class="booking-sellers" aria-label="Choose a booking site">
          <h2>{changing ? `Book your ${option.legs.length} tickets` : "Book your ticket"}</h2>
          <TripCheck {option} {date} />
          <details class="booking-read">
            <summary>Read before booking</summary>
            <p>You buy from the seller, not from RailScanner. We have no fares or seat counts, and times are the scheduled ones. Check the train number before you pay.</p>
          </details>

          {#if !date}
            <form class="seller-card booking-date" onsubmit={pickDate}>
              <label>Travel date
                <input type="date" min={today} required bind:value={picked} />
              </label>
              <button class="btn btn-go" type="submit">Continue</button>
              <p class="note">Sellers need a date before they can show your train.</p>
            </form>
          {:else}
            {#each option.legs as leg, i}
              {#if changing}
                <h3>Ticket {i + 1}: {leg.train.number} · {leg.board.code} → {leg.alight.code} · {dayOf(leg.board)}</h3>
              {/if}
              {#each bookingLinks(leg.board.code, leg.alight.code, shiftDate(date, leg.board.dayOffset), changing) as [site, url]}
                <article class="seller-card">
                  <div class="seller-info">
                    <p class="seller-name">{site} <span class="pill">{SELLERS[site].tag}</span></p>
                    <ul>
                      {#each SELLERS[site].points as point}<li>{point}</li>{/each}
                    </ul>
                  </div>
                  <a class="btn btn-go" href={url} target="_blank" rel="noopener noreferrer">Go to site →</a>
                </article>
              {/each}
            {/each}
            {#if option.legs.length === 2}
              <div class="seller-card book-link-steps">
                <b>Link the two tickets on IRCTC</b>
                <ol>
                  <li>Book ticket 1 and note its PNR.</li>
                  <li>Under <b>Trains</b> on IRCTC, choose the connecting journey option.</li>
                  <li>Enter that PNR, then book ticket 2. It must be a counter ticket PNR or one booked with your user ID.</li>
                </ol>
              </div>
            {/if}
          {/if}
        </section>

        <section class="booking-trip" aria-label="Train details">
          <h2>Train details</h2>
          <p class="trip-day"><b>Outbound</b> {date ? formatDate(date, { year: true }) : ""}
            {#if option.days}· {daysLabel(option.days)}{/if}</p>

          <details class="trip-card" open>
            <summary>
              <span class="trip-name">{changing ? option.legs.map((l) => l.train.number).join(" + ") : `${option.legs[0].train.number} · ${option.legs[0].train.name}`}</span>
              <span class="trip-times">
                <span><strong>{option.depart}</strong>{first.code}</span>
                <span class="trip-mid">
                  {duration(option.durationMins)}
                  <span class="ticket-line">{#each option.changes as _}<i></i>{/each}</span>
                  <span class="ticket-changes c{Math.min(option.transfers, 2)}">{changesLabel(option.transfers)}</span>
                </span>
                <span><strong>{option.arrive}{#if option.arriveDayOffset > option.departDayOffset}<sup>+{option.arriveDayOffset - option.departDayOffset}</sup>{/if}</strong>{last.code}</span>
              </span>
            </summary>

            {#each option.legs as leg, i}
              <div class="trip-leg" style="--leg:{legColors(theme.dark)[i % 3]}">
                <p class="trip-train">{leg.train.number} · {leg.train.name}{#if leg.train.type} <span class="pill">{leg.train.type}</span>{/if}</p>
                <ol>
                  <li><strong>{leg.board.time}</strong><span>{leg.board.name} ({leg.board.code}) <small>{dayOf(leg.board)}</small></span></li>
                  <li class="trip-ride">{duration(leg.durationMins)}</li>
                  <li><strong>{leg.alight.time}</strong><span>{leg.alight.name} ({leg.alight.code}) <small>{dayOf(leg.alight)}</small></span></li>
                </ol>
              </div>
              {#if option.changes[i]}
                <p class="trip-wait">{duration(option.changes[i].layoverMins)} to change trains at {option.changes[i].name}</p>
              {/if}
            {/each}
            {#if first.awayKm}<p class="note">Your train leaves from {first.name}, {first.awayKm} km from {journey.from.name}.</p>{/if}
            {#if last.awayKm}<p class="note">Your train ends at {last.name}, {last.awayKm} km from {journey.to.name}.</p>{/if}
          </details>
        </section>
      </div>
    {/if}
  </div>
</main>
