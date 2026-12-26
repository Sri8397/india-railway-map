import { getJson, findStation } from "./api.js";

/** The AI is off until the server says it has been set up. */
export const ai = $state({ enabled: false, ready: false });

export const enquiry = $state({
  messages: [], // { role: "user" | "assistant", text, links }
  draft: "",
  busy: false,
  error: "",
});

const post = (url, body) =>
  getJson(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export async function checkAi() {
  try {
    ai.enabled = (await getJson("/api/ai")).enabled;
  } catch {
    // Without the AI, the site works as it always has.
  }
  ai.ready = true;
}

/** Reads a trip written in the visitor's own words: { from, to, date, directOnly }. */
export const readTrip = (text) => post("/api/ai/search", { text });

let conversation = 0;

export async function askEnquiry(text) {
  const question = text.trim();
  if (!question || enquiry.busy) return;
  const id = conversation;
  Object.assign(enquiry, { busy: true, error: "", draft: "" });
  enquiry.messages.push({ role: "user", text: question });
  try {
    const messages = enquiry.messages.slice(-9).map(({ role, text }) => ({ role, text }));
    const { reply, links } = await post("/api/ai/chat", { messages });
    const named = await Promise.all(links.map(nameLink));
    if (id === conversation) enquiry.messages.push({ role: "assistant", text: reply, links: named });
  } catch (err) {
    if (id !== conversation) return;
    // Give the question back, so that nobody has to type it twice.
    enquiry.messages.pop();
    Object.assign(enquiry, { error: err.message, draft: question });
  } finally {
    if (id === conversation) enquiry.busy = false;
  }
}

export function newEnquiry() {
  conversation += 1;
  Object.assign(enquiry, { messages: [], draft: "", busy: false, error: "" });
}

async function nameLink(link) {
  if (link.type !== "trip") return link;
  const [from, to] = await Promise.all([link.from, link.to].map((code) => findStation(code).catch(() => null)));
  return { ...link, fromName: from?.name ?? link.from, toName: to?.name ?? link.to };
}
