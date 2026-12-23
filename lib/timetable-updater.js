"use strict";

/**
 * Keeps timetables up to date in the background, so that a search never waits.
 *
 * Trains nobody has checked come first, busiest first; then the ones checked
 * longest ago.  Each batch runs in a process of its own, one request at a time.
 * When a site refuses or stops answering, the updater leaves it alone for an
 * hour, then two, up to a day.
 */

const DAY = 24 * 60 * 60;
const CHECK_EVERY = 7 * DAY; // each train is checked about once a week
const RETRY_AFTER = DAY; // a train whose page did not answer
const BATCH = 60;
const MIN_WAIT_MS = 60 * 60 * 1000;
const MAX_WAIT_MS = 24 * MIN_WAIT_MS;

/** The trains to check now, most useful first. */
function dueTrains(trains, checkedAt, failures, importance, now) {
  const due = [];
  for (const train of trains) {
    const number = String(train.number).toUpperCase();
    if (!/^[A-Z0-9]{2,12}$/.test(number)) continue;
    const checked = checkedAt.get(number) || 0;
    const failure = failures[number];
    if (now - checked < CHECK_EVERY) continue;
    if (failure && now - failure.at < (failure.why === "no answer" ? RETRY_AFTER : CHECK_EVERY)) continue;
    due.push({ number, checked, weight: importance(train) });
  }
  due.sort((a, b) => a.checked - b.checked || b.weight - a.weight);
  return due.map((t) => t.number);
}

/**
 * @param due       () => train numbers to check now
 * @param runBatch  (numbers) => Promise<{ records, failed, stopped }>
 * @param apply     (result) => void, takes the new timetables into use
 */
function startTimetableUpdater({ due, runBatch, apply, log = console.log, sleep }) {
  const wait = sleep || ((ms) => new Promise((done) => setTimeout(done, ms).unref()));
  let backoff = MIN_WAIT_MS;
  let stopped = false;

  (async () => {
    while (!stopped) {
      const numbers = due();
      if (!numbers.length) {
        await wait(MIN_WAIT_MS);
        continue;
      }
      let result;
      try {
        result = await runBatch(numbers.slice(0, BATCH));
        if (stopped) return;
        apply(result);
      } catch (err) {
        result = { records: {}, failed: {}, stopped: err.message };
      }
      const updated = Object.keys(result.records).length;
      log(`Timetables: ${updated} updated, ${Object.keys(result.failed).length} kept as they were, about ${due().length} to go`);
      if (updated) backoff = MIN_WAIT_MS;
      if (result.stopped) {
        log(`Timetables: paused for ${Math.round(backoff / 3600000)} h (${result.stopped})`);
        await wait(backoff);
        backoff = Math.min(backoff * 2, MAX_WAIT_MS);
      } else {
        await wait(1000);
      }
    }
  })();

  return () => (stopped = true);
}

module.exports = { dueTrains, startTimetableUpdater };
