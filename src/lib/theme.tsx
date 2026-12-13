import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { DEFAULT_THEME, THEMES, THEME_KEY, isThemeId, type ThemeId } from "@/lib/themes";

interface Ctx {
  dark: boolean;
  toggle: () => void;
  setDark: (v: boolean) => void;
  colorTheme: ThemeId;
  setColorTheme: (id: ThemeId) => void;
}
const ThemeContext = createContext<Ctx | null>(null);

function applyColorTheme(id: ThemeId) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", id);
  const bar = THEMES.find((t) => t.id === id)?.bar;
  if (bar) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bar);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [dark, setDarkState] = useState(false);
  const [colorTheme, setColorThemeState] = useState<ThemeId>(DEFAULT_THEME);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("cw_theme") : null;
    const prefers = typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    const isDark = saved ? saved === "dark" : !!prefers;
    setDarkState(isDark);
    let savedColor: string | null = null;
    try { savedColor = localStorage.getItem(THEME_KEY); } catch { /* ignore */ }
    const c = isThemeId(savedColor) ? savedColor : DEFAULT_THEME;
    setColorThemeState(c);
    applyColorTheme(c);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const setDark = (v: boolean) => {
    setDarkState(v);
    if (typeof window !== "undefined") localStorage.setItem("cw_theme", v ? "dark" : "light");
  };

  const setColorTheme = (id: ThemeId) => {
    setColorThemeState(id);
    applyColorTheme(id);
    try { localStorage.setItem(THEME_KEY, id); } catch { /* ignore */ }
  };

  return (
    <ThemeContext.Provider value={{ dark, toggle: () => setDark(!dark), setDark, colorTheme, setColorTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
