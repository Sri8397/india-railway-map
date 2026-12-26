"use strict";

/**
 * Smart search and the enquiry counter, answered by a model on Cloudflare
 * Workers AI.  The model only understands words: every train, stop and time
 * comes from the lookups passed to createAi().
 */

const DEFAULT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_QUESTION = 300; // characters
const MAX_REPLY = 1500; // characters kept from an earlier answer
const MAX_HISTORY = 8; // messages
const MAX_STEPS = 5; // model calls for one question

// Cloudflare gives 10,000 free neurons a day, from midnight UTC.
const SITE_NEURONS_PER_DAY = 9000;
const VISITOR_PER_MINUTE = 8;
const VISITOR_PER_DAY = 60;

// Names people use that the station search does not know, or gets wrong.
const OTHER_NAMES = {
  goa: "Madgaon",
  bombay: "Mumbai",
  calcutta: "Kolkata",
  madras: "Chennai",
  thiruvananthapuram: "Trivandrum",
  kochi: "Ernakulam",
  cochin: "Ernakulam",
  mysuru: "Mysore",
  vizag: "Vishakapatnam",
  visakhapatnam: "Vishakapatnam",
};

/**
 * Train numbers and times in an answer that appear nowhere in what the model was given.
 * It can miscopy a digit, and a wrong train number is worse than no answer.
 */
function madeUp(reply, given) {
  const facts = (text) => [
    ...(text.match(/(?<!\d)\d{5}(?!\d)/g) ?? []),
    ...(text.match(/(?<!\d)\d{1,2}:\d{2}(?!\d)/g) ?? []).map((t) => t.padStart(5, "0")),
  ];
  const known = new Set(facts(given));
  return [...new Set(facts(reply))].filter((fact) => !known.has(fact));
}

/** An error whose message is written for the visitor. */
class AiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const pad = (n) => String(n).padStart(2, "0");
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** The model names the day; this works out the date. No day gives null, which means any day. */
function toDate(day, now = new Date()) {
  const text = String(day ?? "").trim().toLowerCase();
  if (!text || text === "any" || text === "any day") return null;
  const today = isoDate(now);
  const inDays = (n) => isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
  if (text === "today") return today;
  if (text === "tomorrow") return inDays(1);
  if (text === "day after tomorrow") return inDays(2);

  const weekday = WEEKDAYS.indexOf(text.replace(/^(next|this|on) /, ""));
  if (weekday >= 0) return inDays((weekday - now.getDay() + 7) % 7 || 7);

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match) {
    const [, y, m, d] = match.map(Number);
    // A date that has passed means its next one: this year or next year.
    const years = text >= today ? [y] : [now.getFullYear(), now.getFullYear() + 1];
    for (const year of years) {
      const date = new Date(year, m - 1, d);
      if (date.getMonth() === m - 1 && date.getDate() === d && isoDate(date) >= today) return isoDate(date);
    }
  }
  throw new AiError(422, `I could not work out the day "${day}". Try "tomorrow", "Friday" or a date.`);
}

/** Finds the station for a city, a station name or a code. */
function findStation(place, searchStations) {
  const typed = String(place ?? "").trim().slice(0, 60);
  const name = OTHER_NAMES[typed.toLowerCase()] ?? typed;
  const words = (text) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const found = typed ? searchStations(name.toLowerCase()) : [];
  // The name must hold the whole word, so that "Goa" cannot become "Goalpara Town".
  const station =
    found.find((s) => words(name).trim() && words(s.name).includes(words(name))) ??
    found.find((s) => s.code.toUpperCase() === name.toUpperCase());
  if (!station) throw new AiError(422, typed ? `I could not find a station called "${typed}".` : "I need both a start and an end station.");
  return station;
}

const TRIP_FIELDS = {
  from: { type: "string", description: "Where the trip starts, in English letters, for example Delhi" },
  to: { type: "string", description: "Where the trip ends, in English letters, for example Pune" },
  day: {
    type: "string",
    description:
      "The travel day: today, tomorrow, a weekday such as friday, or a date as YYYY-MM-DD. Leave it out if no day is given.",
  },
  direct_only: { type: "boolean", description: "true only if the person wants no changes" },
};

const tool = (name, description, properties, required) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});
const SEARCH_TRIPS = tool("search_trips", "Find trains between two places, quickest first, with their numbers and times. Always use this first when two places are named.", TRIP_FIELDS, ["from", "to"]);
const TRAIN_INFO = tool(
  "train_info",
  "Get every stop of one train, with its times and running days. Only for a train number already in the conversation; never guess one.",
  { number: { type: "string", description: "The train number, for example 12129" } },
  ["number"]
);
const STATION_INFO = tool(
  "station_info",
  "Count the trains at one station and list some that start there. Not for trips between two places.",
  { station: { type: "string", description: "A city or station, for example Pune" } },
  ["station"]
);

// The first step of every answer must be a lookup, or this. Left free to choose, the model
// answers follow-up questions from memory and invents the stops.
const NO_LOOKUP = tool(
  "no_lookup",
  "Only for greetings, thanks, and questions the timetable cannot answer, such as fares, seats, delays or anything not about trains. Never for a question about trains, stops, days or times, even if a train was mentioned earlier.",
  {},
  []
);

const HINDI = "Hindi words: aaj = today, kal = tomorrow, parso = day after tomorrow, se = from, tak = to.";

/** The model mixes up English, Hindi and Hinglish, so it is told which one to write. */
function languageOf(text) {
  if (/[\u0900-\u097f]/.test(text)) return "Hindi, in Devanagari letters";
  if (/\b(hai|hain|kya|kab|kaun|kaunsi|kahan|kaha|kal|aaj|parso|jana|jaana|nahi|mujhe|batao|gaadi|kitne|kitni|wali|wala|bhai|ka|ki|ke|se|ko|tak)\b/i.test(text)) return "Hinglish, which is Hindi in English letters";
  return /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(text) ? "the language of the question" : "English";
}

const time = (mins) => `${Math.floor(mins / 60)}h ${pad(mins % 60)}m`;

function tripsText(result, date) {
  const title = `${result.from.name} to ${result.to.name}, ${date ?? "any day"}`;
  if (!result.options.length) return `${title}\nNo trips found.`;
  const lines = result.options.slice(0, 5).map((trip) => {
    const legs = trip.legs.map(
      ({ train, board, alight }) => `${train.number} ${train.name} (${board.name} ${board.time} to ${alight.name} ${alight.time})`
    );
    return `${time(trip.durationMins)}, ${legs.length === 1 ? "direct" : "change trains"}: ${legs.join(", then ")}`;
  });
  return `${title}\n${lines.join("\n")}`;
}

function trainText({ train, stops }) {
  const halts = stops.filter((s) => s.is_stop);
  const lines = halts.map((s) => {
    const day = s.arrivalDay ?? s.departureDay ?? 1;
    const times = s.arrival && s.departure ? `${s.arrival}-${s.departure}` : s.arrival ? `arrives ${s.arrival}` : s.departure ? `leaves ${s.departure}` : "time not known";
    return `${s.name} ${times}${day > 1 ? ` day ${day}` : ""}`;
  });
  const days = train.days?.length ? `Runs on ${train.days.join(", ")}.` : "Running days not known.";
  return `${train.number} ${train.name}, ${train.from_name} to ${train.to_name}. ${days} ${halts.length} stops:\n${lines.join("\n")}`;
}

function stationText({ station, trains }) {
  const starting = trains.filter((t) => t.role === "origin");
  const ending = trains.filter((t) => t.role === "destination");
  const some = starting.slice(0, 10).map((t) => `${t.number} ${t.name} to ${t.to_name}, leaves ${String(t.departure ?? "").slice(0, 5)}`);
  return [
    `${station.name} (${station.code}): ${trains.length} trains stop here.`,
    `${starting.length} start here, ${ending.length} end here, ${trains.length - starting.length - ending.length} pass through.`,
    ...(some.length ? ["Some that start here:", ...some] : []),
  ].join("\n");
}

/** Counts questions per visitor and Cloudflare use for the whole site. Kept in memory only. */
function createAllowance(now = Date.now) {
  let day = "";
  let neurons = 0;
  let visitors = new Map();
  const newDay = () => {
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today === day) return;
    day = today;
    neurons = 0;
    visitors = new Map();
  };
  return {
    take(visitor) {
      newDay();
      if (neurons >= SITE_NEURONS_PER_DAY) {
        throw new AiError(429, "The AI has answered all it can today. The normal search still works, and the AI is back tomorrow.");
      }
      const seen = visitors.get(visitor) ?? { total: 0, recent: [] };
      seen.recent = seen.recent.filter((at) => at > now() - 60_000);
      if (seen.total >= VISITOR_PER_DAY) throw new AiError(429, "You have used today's AI questions. The normal search still works.");
      if (seen.recent.length >= VISITOR_PER_MINUTE) throw new AiError(429, "That was a lot of questions at once. Please wait a minute.");
      seen.total += 1;
      seen.recent.push(now());
      visitors.set(visitor, seen);
    },
    spend(amount) {
      newDay();
      neurons += Number(amount) || 0;
    },
  };
}

function cleanQuestion(text) {
  const question = typeof text === "string" ? text.trim() : "";
  if (!question) throw new AiError(400, "Type a question first.");
  if (question.length > MAX_QUESTION) throw new AiError(400, `Please keep it under ${MAX_QUESTION} letters.`);
  return question;
}

/** Keeps the last few messages of a conversation, ending with the new question. */
function cleanHistory(messages) {
  if (!Array.isArray(messages) || !messages.length) throw new AiError(400, "Type a question first.");
  const question = cleanQuestion(messages.at(-1)?.text);
  const earlier = messages
    .slice(0, -1)
    .slice(-MAX_HISTORY)
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.text === "string" && m.text.trim())
    .map((m) => ({ role: m.role, content: m.text.trim().slice(0, MAX_REPLY) }));
  while (earlier.length && earlier[0].role !== "user") earlier.shift();
  return [...earlier, { role: "user", content: question }];
}

function readInput(call) {
  const input = call.function?.arguments;
  if (input && typeof input === "object") return input;
  try {
    return JSON.parse(input) ?? {};
  } catch {
    return {}; // The lookup then says what is missing, and the model can try again.
  }
}

/**
 * searchStations(q)                       stations for a lower-case name or code
 * planTrips({ from, to, date, directOnly }) the journey search; from and to are codes
 * trainInfo(number)                       { train, stops }, or null
 * stationInfo(code)                       { station, trains }, or null
 */
function createAi({ account, token, model = DEFAULT_MODEL, searchStations, planTrips, trainInfo, stationInfo, fetch = globalThis.fetch, now = () => new Date() }) {
  const allowance = createAllowance(() => now().getTime());

  async function callModel(messages, tools, choice = "auto") {
    if (!account || !token) throw new AiError(503, "The AI is not set up on this server.");
    let response;
    let data;
    try {
      response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          model,
          messages,
          tools,
          tool_choice: choice,
          max_completion_tokens: 900,
          temperature: 0,
          // With thinking on, this model sometimes stops before writing its answer.
          chat_template_kwargs: { enable_thinking: false },
        }),
        signal: AbortSignal.timeout(25_000),
      });
      data = await response.json();
    } catch (err) {
      console.error("AI request failed:", response?.status ?? "", err.message);
      throw new AiError(502, "The AI did not answer. Please try again, or use the normal search.");
    }
    if (!response.ok) {
      console.error("AI request refused:", response.status, JSON.stringify(data?.errors ?? data?.error ?? "").slice(0, 300));
      if (response.status === 429) throw new AiError(429, "The AI is too busy or has used today's free limit. The normal search still works.");
      throw new AiError(502, "The AI is not working right now. The normal search still works.");
    }
    allowance.spend(data.usage?.neurons);
    return data.choices?.[0]?.message ?? {};
  }

  function readTrip(input) {
    const from = findStation(input.from, searchStations);
    const to = findStation(input.to, searchStations);
    if (from.code === to.code) throw new AiError(422, "Those are the same station. Try a different destination.");
    return { from, to, date: toDate(input.day, now()), directOnly: input.direct_only === true };
  }

  /** Turns one sentence into a trip for the normal search. */
  async function search(text, visitor) {
    const sentence = cleanQuestion(text);
    allowance.take(visitor);
    const system = `You turn a train search sentence into one search_trips call. Copy the place names, written in English letters. Do not answer the question yourself. If the sentence does not name two places, do not call the tool.\nToday is ${isoDate(now())}. ${HINDI}`;
    const message = await callModel([{ role: "system", content: system }, { role: "user", content: sentence }], [SEARCH_TRIPS]);
    const call = message.tool_calls?.find((c) => c.function?.name === "search_trips");
    if (!call) throw new AiError(422, 'Tell me where from and where to, for example "Delhi to Lucknow tomorrow".');
    const { from, to, date, directOnly } = readTrip(readInput(call));
    return { from: from.code, to: to.code, date: date ?? "", directOnly };
  }

  function lookUp(name, input, links, given) {
    if (name === "search_trips") {
      const { from, to, date, directOnly } = readTrip(input);
      const result = planTrips({ from: from.code, to: to.code, date, directOnly });
      if (result.error) return `Error: ${result.error}`;
      if (result.options.length) links.set(`trip ${from.code} ${to.code}`, { type: "trip", from: from.code, to: to.code, date: date ?? "", directOnly });
      return tripsText(result, date);
    }
    if (name === "train_info") {
      const number = String(input.number ?? "").trim().split(/\s+/)[0].toUpperCase();
      if (number && !given.toUpperCase().includes(number)) return `Error: ${number} is a guess. Use search_trips to find trains between two places.`;
      const info = number ? trainInfo(number) : null;
      if (!info) return `Error: there is no train ${number || "without a number"}.`;
      links.set(`train ${number}`, { type: "train", number });
      return trainText(info);
    }
    if (name === "station_info") {
      const info = stationInfo(findStation(input.station, searchStations).code);
      return info ? stationText(info) : "Error: nothing is known about that station.";
    }
    if (name === "no_lookup") return "No timetable facts were looked up. Reply in one or two short sentences, and name no trains, stops or times.";
    return "Error: there is no such tool.";
  }

  /** Answers the last question of a conversation: { reply, links }. */
  async function chat(messages, visitor) {
    const history = cleanHistory(messages);
    allowance.take(visitor);
    const system = `You work at the enquiry counter of RailScanner, a train timetable site for India. Today is ${isoDate(now())}.
Use a tool for every fact about trains. Never state a train, stop, day or time that no tool gave you in this conversation.
If a tool finds nothing or fails, say so plainly. You do not know fares, seats, delays, platforms or bookings: say so if asked.
Answer only questions about Indian train travel. Politely decline anything else.
Write plain text: no markdown, no tables. Be short. Put each train on its own line: number, name, start time to end time (24-hour, copied exactly), and where to change if it is not direct.
${HINDI}
Write the whole reply in ${languageOf(history.at(-1).content)}, but keep train names as they are.`;
    // Earlier messages go in as a quoted transcript. Sent as real turns, the model copies its own
    // earlier answers, which show no lookups, and makes the next answer up.
    const question = history.at(-1).content;
    const earlier = history.slice(0, -1).map((m) => `${m.role === "user" ? "Visitor" : "Counter"}: ${m.content}`).join("\n\n");
    const thread = [
      { role: "system", content: system },
      { role: "user", content: earlier ? `The conversation so far:\n"""\n${earlier}\n"""\n\nThe visitor now asks: ${question}` : question },
    ];
    const links = new Map();

    let given = history.map((m) => m.content).join("\n");

    let lookedUp = false;

    for (let step = 1, retries = 0; step <= MAX_STEPS; step++) {
      const lookups = [SEARCH_TRIPS, TRAIN_INFO, STATION_INFO];
      const message = !lookedUp ? await callModel(thread, [...lookups, NO_LOOKUP], "required") : await callModel(thread, lookups);
      const calls = (message.tool_calls ?? []).slice(0, 4);
      if (!calls.length) {
        const reply = String(message.content ?? "").replace(/\*\*|__/g, "").replace(/^[*-] +/gm, "• ").trim();
        const wrong = madeUp(reply, given);
        if (reply && !wrong.length && lookedUp) {
          const useful = [...links.values()].filter((l) => l.type === "trip" || reply.includes(l.number));
          return { reply, links: useful.slice(0, 3) };
        }
        if (retries++) break;
        if (!lookedUp) thread.push({ role: "user", content: "Use a tool to look this up first." });
        else if (reply) {
          thread.push(
            { role: "assistant", content: reply },
            { role: "user", content: `Your answer has ${wrong.join(", ")}, which no tool gave you. Write the whole answer again for me, copying every number and time exactly. Do not mention this correction.` }
          );
        }
        continue;
      }
      lookedUp = true;
      calls.forEach((call, i) => (call.id ||= `call_${step}_${i}`));
      thread.push({ role: "assistant", content: message.content ?? "", tool_calls: calls });
      for (const call of calls) {
        let content;
        try {
          content = lookUp(call.function?.name, readInput(call), links, given);
        } catch (err) {
          if (!(err instanceof AiError)) throw err;
          content = `Error: ${err.message}`;
        }
        thread.push({ role: "tool", tool_call_id: call.id, content });
        given += `\n${content}`;
      }
    }
    throw new AiError(502, "I could not find an answer to that. Try asking it more simply.");
  }

  return { enabled: Boolean(account && token), search, chat };
}

module.exports = { createAi, madeUp, languageOf, createAllowance, toDate, findStation, cleanHistory, AiError, SITE_NEURONS_PER_DAY, VISITOR_PER_DAY, VISITOR_PER_MINUTE };
