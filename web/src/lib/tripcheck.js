import { shiftDate, formatDate } from "./format.js";

const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/**
 * What the current timetable of a train says differently from the times shown
 * for one leg of a trip. `date` is the travel date, or "" when none is chosen.
 */
export function legChanges(leg, data, date) {
  const { number } = leg.train;
  const halts = data.stops.filter((s) => s.is_stop);
  // A station can appear under a new code but the same name.
  const find = (stop) => halts.find((s) => s.code === stop.code) ?? halts.find((s) => same(s.name, stop.name));
  const board = find(leg.board);
  const alight = find(leg.alight);
  const missing = [[board, leg.board], [alight, leg.alight]].filter(([now]) => !now);
  if (missing.length) return missing.map(([, stop]) => `${number} no longer stops at ${stop.name}.`);

  const changes = [];
  const leaves = board.departure ?? board.arrival;
  const arrives = alight.arrival ?? alight.departure;
  if (leaves !== leg.board.time) changes.push(`${number} now leaves ${board.name} at ${leaves}, not ${leg.board.time}.`);
  if (arrives !== leg.alight.time) changes.push(`${number} now reaches ${alight.name} at ${arrives}, not ${leg.alight.time}.`);

  if (date && data.train.days) {
    const boardDate = shiftDate(date, leg.board.dayOffset);
    // Running days are those of the train's first station.
    const starts = shiftDate(boardDate, 1 - (board.departureDay ?? board.day ?? 1));
    const weekday = WEEK[new Date(`${starts}T00:00:00Z`).getUTCDay()];
    if (!data.train.days.includes(weekday)) changes.push(`${number} doesn’t run from ${board.name} on ${formatDate(boardDate)}.`);
  }
  return changes;
}
