import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { CUSTOM_KEY, DEFAULT_CUSTOM, DEFAULT_THEME, THEMES, THEME_KEY, customBarHex, customThemeCss, isThemeId, readCustom, type CustomTheme, type ThemeId } from "@/lib/themes";

interface Ctx {
  dark: boolean;
  toggle: () => void;
  setDark: (v: boolean) => void;
  colorTheme: ThemeId;
  setColorTheme: (id: ThemeId) => void;
  custom: CustomTheme;
  setCustom: (c: CustomTheme) => void;
}
const ThemeContext = createContext<Ctx | null>(null);

function applyCustomCss(c: CustomTheme) {
  if (typeof document === "undefined") return;
  let el = document.getElementById("custom-theme-css") as HTMLStyleElement | null;
  if (!el) { el = document.createElement("style"); el.id = "custom-theme-css"; document.head.appendChild(el); }
  el.textContent = customThemeCss(c);
}

/** Paint the phone's status bar / bottom bar with the colour the app header really has (no mismatched stripe). */
function syncBarColor() {
  if (typeof document === "undefined") return;
  try {
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;width:0;height:0;background:var(--header)";
    document.body.appendChild(probe);
    const bg = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const cv = document.createElement("canvas");
    cv.width = cv.height = 1;
    const g = cv.getContext("2d", { willReadFrequently: true });
    if (!g || !bg) return;
    g.fillStyle = "#000"; g.fillStyle = bg; g.fillRect(0, 0, 1, 1);
    const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
    const hex = "#" + [r, gg, b].map((v) => v.toString(16).padStart(2, "0")).join("");
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", hex);
  } catch { /* keep the fallback colour */ }
}
const syncBarSoon = () => {
  if (typeof requestAnimationFrame === "undefined") return;
  requestAnimationFrame(() => requestAnimationFrame(syncBarColor));
};

function applyColorTheme(id: ThemeId, c?: CustomTheme) {
  if (typeof document === "undefined") return;
  if (id === "custom") applyCustomCss(c ?? readCustom());
  document.documentElement.setAttribute("data-theme", id);
  const bar = id === "custom" ? customBarHex(c ?? readCustom()) : THEMES.find((t) => t.id === id)?.bar;
  if (bar) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bar);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [dark, setDarkState] = useState(false);
  const [colorTheme, setColorThemeState] = useState<ThemeId>(DEFAULT_THEME);
  const [custom, setCustomState] = useState<CustomTheme>(DEFAULT_CUSTOM);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("cw_theme") : null;
    const prefers = typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    const isDark = saved ? saved === "dark" : !!prefers;
    setDarkState(isDark);
    let savedColor: string | null = null;
    try { savedColor = localStorage.getItem(THEME_KEY); } catch { /* ignore */ }
    const c = isThemeId(savedColor) ? savedColor : DEFAULT_THEME;
    const cu = readCustom();
    setCustomState(cu);
    setColorThemeState(c);
    applyColorTheme(c, cu);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => { syncBarSoon(); }, [dark, colorTheme, custom]);

  const setDark = (v: boolean) => {
    setDarkState(v);
    if (typeof window !== "undefined") localStorage.setItem("cw_theme", v ? "dark" : "light");
  };

  const setColorTheme = (id: ThemeId) => {
    setColorThemeState(id);
    applyColorTheme(id);
    try { localStorage.setItem(THEME_KEY, id); } catch { /* ignore */ }
  };

  // Colour wheel: applies live and switches to the Custom theme
  const setCustom = (c: CustomTheme) => {
    setCustomState(c);
    setColorThemeState("custom");
    applyColorTheme("custom", c);
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(c)); localStorage.setItem(THEME_KEY, "custom"); } catch { /* ignore */ }
  };

  return (
    <ThemeContext.Provider value={{ dark, toggle: () => setDark(!dark), setDark, colorTheme, setColorTheme, custom, setCustom }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
