import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

/*
 * Theme + Accessibility mode (OrkaOS DS V2, DECISIONS V2-39; plan Phase 5 §5).
 *
 * - themeSetting: "system" | "light" | "dark". Light is the default. The
 *   top-bar control toggles Light/Dark; "Match system theme" (Phase 7) sets
 *   "system", which follows prefers-color-scheme live.
 * - theme: the resolved "light" | "dark" actually shown. Sets `data-theme`
 *   (DS tokens + Tailwind dark variant) and the legacy `dark` class.
 * - a11y: Accessibility mode (4.5:1 text, 3 px focus, no motion; values in
 *   styles/orkaos-v2/tokens.css). Sets `data-a11y="on"|"off"` on <html>.
 *   Until the user picks, the attribute is left off and tokens.css turns the
 *   mode on by itself under `prefers-contrast: more`; `a11y` mirrors that.
 *
 * Both are per-device conveniences, kept in localStorage (not security state).
 */

const ThemeContext = createContext(null);

const THEME_KEY = "orka-theme";
const A11Y_KEY = "orka-a11y";
const THEME_SETTINGS = ["system", "light", "dark"];

const media = (q) => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(q) : null);

function readStored(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeStored(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* storage blocked: the choice lasts for this session only */ }
}

/** Subscribe to a media query; returns its live `matches`. */
function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => !!media(query)?.matches);
  useEffect(() => {
    const mq = media(query);
    if (!mq) return undefined;
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

export const ThemeProvider = ({ children }) => {
  const [themeSetting, setThemeSettingState] = useState(() => {
    const stored = readStored(THEME_KEY);
    return THEME_SETTINGS.includes(stored) ? stored : "light";
  });
  // null = never chosen on this device (follow prefers-contrast)
  const [a11yChoice, setA11yChoice] = useState(() => {
    const stored = readStored(A11Y_KEY);
    return stored === "on" || stored === "off" ? stored : null;
  });

  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  const prefersContrast = useMediaQuery("(prefers-contrast: more)");

  const theme = themeSetting === "system" ? (systemDark ? "dark" : "light") : themeSetting;
  const a11y = a11yChoice ? a11yChoice === "on" : prefersContrast;

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    root.classList.toggle("dark", theme === "dark");
  }, [theme]);

  useEffect(() => {
    writeStored(THEME_KEY, themeSetting);
  }, [themeSetting]);

  useEffect(() => {
    const root = document.documentElement;
    if (a11yChoice) root.setAttribute("data-a11y", a11yChoice);
    else root.removeAttribute("data-a11y");
    writeStored(A11Y_KEY, a11yChoice);
  }, [a11yChoice]);

  const setThemeSetting = useCallback((s) => {
    if (THEME_SETTINGS.includes(s)) setThemeSettingState(s);
  }, []);
  // Explicit Light/Dark from the top-bar control; leaves "system" mode.
  const setTheme = useCallback((t) => setThemeSetting(t === "dark" ? "dark" : "light"), [setThemeSetting]);
  const toggleTheme = useCallback(() => setTheme(theme === "dark" ? "light" : "dark"), [setTheme, theme]);

  const setA11y = useCallback((on) => setA11yChoice(on ? "on" : "off"), []);
  const toggleA11y = useCallback(() => setA11yChoice(a11y ? "off" : "on"), [a11y]);

  return (
    <ThemeContext.Provider
      value={{ theme, themeSetting, setThemeSetting, setTheme, toggleTheme, a11y, setA11y, toggleA11y }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
