"use strict";
/** Checks which trains the updater picks and how it backs off. Uses no network. */
const assert = require("node:assert");
const { dueTrains, startTimetableUpdater } = require("../lib/timetable-updater");

const NOW = 1_800_000_000;
const DAY = 86400;
const trains = [["1", 1], ["2", 9], ["3", 5], ["4", 5], ["5", 5], ["6", 5], ["7", 5], ["8-Slip", 99]].map(([n, w]) => ({ number: `1000${n}`, w }));
const checked = new Map([["10003", NOW - 8 * DAY], ["10004", NOW - 9 * DAY], ["10005", NOW - DAY]]);
const failures = { 10006: { at: NOW - 2 * DAY, why: "not listed" }, 10007: { at: NOW - 2 * DAY, why: "no answer" } };
assert.deepStrictEqual(dueTrains(trains, checked, failures, (t) => t.w, NOW), ["10002", "10007", "10001", "10004", "10003"]);

(async () => {
  const waits = [];
  const answers = [
    { records: { a: 1 }, failed: {}, stopped: null },
    { records: {}, failed: {}, stopped: "refused (429)" },
    new Error("took too long"),
    { records: { b: 1 }, failed: {}, stopped: "no answer" },
    { records: {}, failed: { c: {} }, stopped: null },
  ];
  let sizes = [];
  let applied = 0;
  await new Promise((finished) => {
    const stop = startTimetableUpdater({
      due: () => Array.from({ length: 200 }, (_, i) => String(i)),
      runBatch: async (numbers) => {
        sizes.push(numbers.length);
        const answer = answers.shift();
        if (answer instanceof Error) throw answer;
        return answer;
      },
      apply: () => applied++,
      log: () => {},
      sleep: async (ms) => {
        waits.push(ms / 1000);
        if (!answers.length) { stop(); finished(); }
      },
    });
  });
  assert.deepStrictEqual(waits, [1, 3600, 7200, 3600, 1]);
  assert.deepStrictEqual(sizes, [60, 60, 60, 60, 60]);
  assert.strictEqual(applied, 4);
  console.log("Timetable updater: all checks passed.");
})();
