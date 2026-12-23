"use strict";

const fs = require("fs");
const path = require("path");
const { JourneyEngine } = require("../lib/journey");

const ROOT = path.join(__dirname, "..");
const stations = JSON.parse(fs.readFileSync(path.join(ROOT, "server_data", "stations.json"), "utf8"));
const trains = JSON.parse(fs.readFileSync(path.join(ROOT, "server_data", "trains.json"), "utf8"));
const schedules = JSON.parse(fs.readFileSync(path.join(ROOT, "server_data", "schedules.json"), "utf8"));

console.log("Building engine…");
const t0 = performance.now();
const engine = new JourneyEngine({ stations, trains, schedules });
console.log(`Engine built in ${(performance.now() - t0).toFixed(0)}ms; routes=${engine.routes.size}; stations=${engine.haltTrains.size}`);

function fmt(o) {
  const legs = o.legs
    .map(
      (l) =>
        `${l.train.number} ${l.board.code}(${l.board.time}${l.board.dayOffset ? "+" + l.board.dayOffset : ""})→${l.alight.code}(${l.alight.time}${l.alight.dayOffset ? "+" + l.alight.dayOffset : ""}) [${l.durationMins}m]`
    )
    .join("  ||  ");
  return `${o.transfers}ch ${o.depart}${o.departDayOffset ? "+" + o.departDayOffset : ""}→${o.arrive}${o.arriveDayOffset ? "+" + o.arriveDayOffset : ""} total=${Math.floor(o.durationMins / 60)}h${String(o.durationMins % 60).padStart(2, "0")} wait=${o.waitMins}m :: ${legs}`;
}

const pairs = [
  ["NDLS", "BCT"],
  ["NDLS", "MAS"],
  ["PUNE", "SBC"],
  ["BCT", "ADI"],
  ["HWH", "MAS"],
  ["NDLS", "HWH"],
  ["SBC", "MYS"],
  ["PUNE", "PNBE"],
  ["NDLS", "BZA"],
  ["MAS", "SBC"],
  ["BZA", "NDLS"],
  ["TVC", "NDLS"],
];

for (const [from, to] of pairs) {
  for (const directOnly of [false, true]) {
    const q0 = performance.now();
    const result = engine.plan({ from, to, departMin: 6 * 60, directOnly });
    const ms = performance.now() - q0;
    if (result.error) {
      console.log(`${from}->${to} ERROR`, result.error);
      continue;
    }
    console.log(
      `\n${from}->${to} ${directOnly ? "[direct]" : ""} ${ms.toFixed(0)}ms counts=${JSON.stringify(
        result.counts
      )}`
    );
    console.log("  fastest:", result.fastest ? fmt(result.options[0]) : "none");
    for (const o of result.options.slice(0, 3)) {
      if (o !== result.options[0]) console.log("  next:  ", fmt(o));
    }
  }
}
