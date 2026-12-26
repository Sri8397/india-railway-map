export const theme = $state({ dark: document.documentElement.dataset.theme === "dark" });

export function toggleTheme() {
  theme.dark = !theme.dark;
  document.documentElement.dataset.theme = theme.dark ? "dark" : "light";
  try {
    localStorage.setItem("theme", document.documentElement.dataset.theme);
  } catch {
  }
}
