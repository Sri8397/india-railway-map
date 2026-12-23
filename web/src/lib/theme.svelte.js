// One day/night setting for the whole site, map included. index.html applies the
// saved choice before first paint; this keeps it in step afterwards.
export const theme = $state({ dark: document.documentElement.dataset.theme === "dark" });

export function toggleTheme() {
  theme.dark = !theme.dark;
  document.documentElement.dataset.theme = theme.dark ? "dark" : "light";
  try {
    localStorage.setItem("theme", document.documentElement.dataset.theme);
  } catch {
    // Storage can be blocked; the choice then lasts until the page is closed.
  }
}
