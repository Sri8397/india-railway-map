// One colour per leg of a trip. Night swaps the blues for signal yellows.
const DAY_LEGS = ["#2438c9", "#7c8df0", "#141a46"];
const NIGHT_LEGS = ["#f2bd1d", "#ffe7a3", "#c8890c"];
export const legColors = (dark) => (dark ? NIGHT_LEGS : DAY_LEGS);
export const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function localDateString(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function shiftDate(value, delta) {
  const [y, m, d] = value.split("-").map(Number);
  return localDateString(new Date(y, m - 1, d + delta));
}

export function formatDate(value, { year = false } = {}) {
  const [y, m, d] = String(value || "").split("-").map(Number);
  if (!y || !m || !d) return value || "";
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(year ? { year: "numeric" } : {}),
  });
}

export function duration(mins) {
  const total = Math.max(0, Math.round(mins));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

export function clockMins(value) {
  const [h, m] = String(value || "").split(":").map((v) => parseInt(v, 10));
  return Number.isNaN(h) || Number.isNaN(m) ? 99999 : h * 60 + m;
}

/** "23:10:00+1" -> { time: "23:10", day: 1 } */
export function splitTime(value) {
  if (!value) return { time: "--:--", day: 0 };
  const match = /^(\d{1,2}:\d{2})(?::\d{2})?(?:\+(\d+))?/.exec(String(value));
  return match ? { time: match[1], day: Number(match[2] || 0) } : { time: String(value).slice(0, 5), day: 0 };
}

/** ["Mon", "Wed"] -> "Only Mon, Wed"; six days -> "Not on Tue" */
export function daysLabel(days) {
  const off = WEEK.filter((d) => !days.includes(d));
  return off.length <= 2 ? `Not on ${off.join(", ")}` : `Only ${WEEK.filter((d) => days.includes(d)).join(", ")}`;
}

export const changesLabel = (n) => (!n ? "Direct" : `${n} ${n === 1 ? "change" : "changes"}`);
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

export const TRAIN_GROUPS = [
  ["vb", "Vande Bharat"],
  ["premium", "Rajdhani / Shatabdi / Duronto"],
  ["superfast", "Superfast / Sampark Kranti"],
  ["express", "Express / Mail"],
  ["garibrath", "Garib Rath / Jan Shatabdi"],
  ["passenger", "Passenger / MEMU / DEMU"],
];

export function typeGroup(type) {
  const t = (type || "").toLowerCase();
  if (t === "vb" || t === "vbs") return "vb";
  if (["raj", "shtb", "drnt", "klkt"].includes(t)) return "premium";
  if (t === "sf" || t === "skr") return "superfast";
  if (t === "exp" || t === "mail") return "express";
  if (["gr", "jshtb", "del"].includes(t)) return "garibrath";
  if (["pass", "memu", "demu", "hyd", "toy"].includes(t)) return "passenger";
  return "other";
}

export const ZONES = [
  ["NR", "Northern"], ["CR", "Central"], ["WR", "Western"], ["SR", "Southern"], ["ER", "Eastern"],
  ["SCR", "South Central"], ["SER", "South Eastern"], ["NWR", "North Western"], ["NCR", "North Central"],
  ["NER", "North Eastern"], ["NFR", "Northeast Frontier"], ["ECR", "East Central"], ["ECoR", "East Coast"],
  ["SECR", "South East Central"], ["SWR", "South Western"], ["WCR", "West Central"], ["KR", "Konkan"],
];

/**
 * Where to buy a ticket for one train. ixigo and ConfirmTkt take the trip in
 * the address; IRCTC has no such link, so it opens on its search form.
 * Trips with a change get IRCTC only, where the two tickets can be linked.
 */
export function bookingLinks(from, to, date, changing = false) {
  const [y, m, d] = date.split("-");
  const a = encodeURIComponent(from);
  const b = encodeURIComponent(to);
  const irctc = ["IRCTC (official)", "https://www.irctc.co.in/nget/train-search"];
  if (changing) return [irctc];
  return [
    ["ixigo", `https://www.ixigo.com/search/result/train/${a}/${b}/${d}${m}${y}//1/0/0/0/ALL`],
    ["ConfirmTkt", `https://www.confirmtkt.com/rbooking-d/trains/from/${a}/to/${b}/${d}-${m}-${y}`],
    irctc,
  ];
}

/** Trains whose saved times are over a month old, or were never checked. */
export const uncheckedTrains = (option) =>
  option.legs.map((l) => l.train).filter((t) => !t.checkedAt || Date.now() / 1000 - t.checkedAt > 30 * 86400);
