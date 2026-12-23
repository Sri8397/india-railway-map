const read = () => ({ path: location.pathname, search: location.search });
export const route = $state(read());

export function navigate(url, { replace = false } = {}) {
  history[replace ? "replaceState" : "pushState"]({}, "", url);
  Object.assign(route, read());
  window.scrollTo(0, 0);
}

window.addEventListener("popstate", () => Object.assign(route, read()));

/** Turns ordinary links into client-side navigation. */
export function link(node) {
  const onClick = (e) => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(node.getAttribute("href"));
  };
  node.addEventListener("click", onClick);
  return { destroy: () => node.removeEventListener("click", onClick) };
}
