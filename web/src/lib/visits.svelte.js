import { getJson } from "./api.js";

export const visits = $state({ total: null });

/** Counts this browser once; the server ignores it on later calls. */
export async function countVisit() {
  try {
    visits.total = (await getJson("/api/visits", { method: "POST" })).visitors;
  } catch {
    // The count is a nicety: without it the footer just leaves the line out.
  }
}
