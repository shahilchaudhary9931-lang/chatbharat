export type ThemeId =
  | "yellow" | "purple" | "ocean" | "rose" | "sunset"
  | "custom" | "classic-green" | "classic-blue" | "classic-slate" | "classic-maroon";

export type ThemeDef = {
  id: ThemeId;
  name: string;
  group: "gallery" | "classic" | "custom";
  /** preview colours (CSS colours) */
  primary: string;
  header: string;
  bubble: string;
  /** colour for the browser/phone top bar */
  bar: string;
};

export const THEMES: ThemeDef[] = [
  { id: "yellow", name: "Sunshine", group: "gallery", primary: "oklch(0.82 0.17 85)", header: "oklch(0.98 0.03 95)", bubble: "oklch(0.91 0.11 92)", bar: "#FACC15" },
  { id: "purple", name: "Royal Purple", group: "gallery", primary: "oklch(0.55 0.23 293)", header: "oklch(0.48 0.2 293)", bubble: "oklch(0.91 0.07 300)", bar: "#7C3AED" },
  { id: "ocean", name: "Ocean", group: "gallery", primary: "oklch(0.58 0.17 235)", header: "oklch(0.5 0.16 240)", bubble: "oklch(0.9 0.06 235)", bar: "#0284C7" },
  { id: "rose", name: "Rose", group: "gallery", primary: "oklch(0.62 0.21 10)", header: "oklch(0.52 0.2 10)", bubble: "oklch(0.92 0.06 10)", bar: "#E11D48" },
  { id: "sunset", name: "Sunset", group: "gallery", primary: "oklch(0.7 0.18 50)", header: "oklch(0.97 0.025 70)", bubble: "oklch(0.92 0.08 60)", bar: "#F97316" },
  { id: "custom", name: "Custom", group: "custom", primary: "oklch(0.7 0.18 50)", header: "oklch(0.97 0.025 50)", bubble: "oklch(0.92 0.08 50)", bar: "#F97316" },
  { id: "classic-green", name: "Classic Green", group: "classic", primary: "oklch(0.55 0.13 165)", header: "oklch(0.48 0.12 170)", bubble: "oklch(0.9 0.13 145)", bar: "#075E54" },
  { id: "classic-blue", name: "Classic Blue", group: "classic", primary: "oklch(0.55 0.15 245)", header: "oklch(0.45 0.13 250)", bubble: "oklch(0.91 0.06 240)", bar: "#2B5278" },
  { id: "classic-slate", name: "Classic Slate", group: "classic", primary: "oklch(0.45 0.03 250)", header: "oklch(0.32 0.02 250)", bubble: "oklch(0.92 0.015 250)", bar: "#334155" },
  { id: "classic-maroon", name: "Classic Maroon", group: "classic", primary: "oklch(0.42 0.13 20)", header: "oklch(0.34 0.11 20)", bubble: "oklch(0.91 0.05 20)", bar: "#6D1A24" },
];

export const DEFAULT_THEME: ThemeId = "yellow";
export const THEME_KEY = "cw_color_theme";

export function isThemeId(v: unknown): v is ThemeId {
  return typeof v === "string" && THEMES.some((t) => t.id === v);
}

// ---- Custom (colour wheel) theme ----
export const CUSTOM_KEY = "cw_custom_theme";
export type CustomTheme = { h: number; c: number }; // hue 0-360, colour strength 0.04-0.22
export const DEFAULT_CUSTOM: CustomTheme = { h: 50, c: 0.18 };

export function readCustom(): CustomTheme {
  try {
    const v = JSON.parse(localStorage.getItem(CUSTOM_KEY) || "null");
    if (v && typeof v.h === "number" && typeof v.c === "number") return { h: ((v.h % 360) + 360) % 360, c: Math.min(0.22, Math.max(0.04, v.c)) };
  } catch { /* ignore */ }
  return DEFAULT_CUSTOM;
}

/** CSS for html[data-theme="custom"], same shape as the built-in themes */
export function customThemeCss({ h, c }: CustomTheme): string {
  const H = Math.round(h), C = c.toFixed(3), soft = (c * 0.15).toFixed(3), mid = (c * 0.45).toFixed(3), mid2 = (c * 0.8).toFixed(3);
  return `html[data-theme="custom"]{--primary:oklch(0.7 ${C} ${H});--primary-foreground:oklch(0.2 0.04 ${H});--ring:oklch(0.7 ${C} ${H});--accent:oklch(0.72 ${mid2} ${H});--accent-foreground:oklch(0.15 0.04 ${H});--secondary:oklch(0.96 ${soft} ${H});--secondary-foreground:oklch(0.22 0.05 ${H});--muted:oklch(0.96 0.008 ${H});--header:oklch(0.97 ${soft} ${H});--header-foreground:oklch(0.22 0.03 ${H});--chat-bg:oklch(0.97 0.012 ${H});--bubble-out:oklch(0.92 ${mid} ${H});--bubble-out-foreground:oklch(0.2 0.03 ${H});--unread:oklch(0.7 ${C} ${H});}
html[data-theme="custom"].dark{--primary:oklch(0.72 ${mid2} ${H});--primary-foreground:oklch(0.14 0.03 ${H});--ring:oklch(0.72 ${mid2} ${H});--accent:oklch(0.6 ${mid2} ${H});--secondary:oklch(0.26 0.02 ${H});--muted:oklch(0.24 0.018 ${H});--header:oklch(0.24 0.04 ${H});--header-foreground:oklch(0.97 0.01 ${H});--chat-bg:oklch(0.13 0.02 ${H});--bubble-out:oklch(0.34 0.09 ${H});--bubble-out-foreground:oklch(0.97 0.005 ${H});--unread:oklch(0.7 ${mid2} ${H});}`;
}

/** hue + strength -> #rrggbb for the phone's top bar colour */
export function customBarHex({ h, c }: CustomTheme): string {
  const s = Math.min(1, 0.45 + c * 3), l = 0.5;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
