import { getJson } from "./api.js";

export const visits = $state({ total: null });

export async function countVisit() {
  try {
    visits.total = (await getJson("/api/visits", { method: "POST" })).visitors;
  } catch {
  }
}
