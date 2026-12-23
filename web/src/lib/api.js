export async function getJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error || "Something went wrong. Please try again.");
  return data;
}

export const search = (q, options) => getJson(`/api/search?q=${encodeURIComponent(q)}`, options);

export async function findStation(code) {
  const data = await search(code);
  return data.stations.find((s) => String(s.code).toUpperCase() === code.toUpperCase()) || null;
}

/**
 * Loads a station or train, then keeps polling while the server says it is
 * still refreshing the timetable. Returns a function that stops it.
 */
export function watch(url, onData, onError) {
  let stopped = false;
  let timer;
  let tries = 0;
  const load = async (first) => {
    try {
      const data = await getJson(first ? url : `${url}?poll=1`);
      if (stopped) return;
      if (first || !data.refreshing) onData(data);
      if (data.refreshing && tries++ < 15) timer = setTimeout(load, 2000, false);
    } catch (err) {
      if (!stopped && first) onError?.(err);
    }
  };
  load(true);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

const trainCache = new Map();
export function trainData(number) {
  const key = String(number);
  if (!trainCache.has(key)) {
    trainCache.set(key, getJson(`/api/train/${encodeURIComponent(key)}`).catch(() => {
      trainCache.delete(key);
      return null;
    }));
    if (trainCache.size > 80) trainCache.delete(trainCache.keys().next().value);
  }
  return trainCache.get(key);
}
