export const SERVICE_GROUPS = ["vb", "premium", "superfast", "express", "passenger"];
export const INFRA_GROUPS = ["base", "freight", "suburban", "narrow", "construction", "bypass"];

export const explorer = $state({
  views: [],
  fullColor: false,
  groups: Object.fromEntries([...SERVICE_GROUPS, ...INFRA_GROUPS].map((g) => [g, true])),
  zone: "ALL",
  train: null,
});

export const currentView = () => explorer.views.at(-1) ?? null;

export function openView(type, id = "") {
  const top = currentView();
  if (top?.type === type && top.id === id) return;
  explorer.views.push({ type, id, ui: {}, scroll: 0 });
  if (explorer.views.length > 30) explorer.views.shift();
}

export const openStation = (code) => openView("station", code);
export const openTrain = (number) => openView("train", number);
export const goBack = () => explorer.views.length > 1 && explorer.views.pop();
export const closePanel = () => (explorer.views = []);

export function showAllLayers() {
  for (const g of [...SERVICE_GROUPS, ...INFRA_GROUPS]) explorer.groups[g] = true;
}

export function toggleGroup(group) {
  explorer.groups[group] = !explorer.groups[group];
}
