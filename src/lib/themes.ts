export type ThemeId =
  | "yellow" | "purple" | "ocean" | "rose" | "sunset"
  | "classic-green" | "classic-blue" | "classic-slate";

export type ThemeDef = {
  id: ThemeId;
  name: string;
  group: "gallery" | "classic";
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
  { id: "classic-green", name: "Classic Green", group: "classic", primary: "oklch(0.55 0.13 165)", header: "oklch(0.48 0.12 170)", bubble: "oklch(0.9 0.13 145)", bar: "#075E54" },
  { id: "classic-blue", name: "Classic Blue", group: "classic", primary: "oklch(0.55 0.15 245)", header: "oklch(0.45 0.13 250)", bubble: "oklch(0.91 0.06 240)", bar: "#2B5278" },
  { id: "classic-slate", name: "Classic Slate", group: "classic", primary: "oklch(0.45 0.03 250)", header: "oklch(0.32 0.02 250)", bubble: "oklch(0.92 0.015 250)", bar: "#334155" },
];

export const DEFAULT_THEME: ThemeId = "yellow";
export const THEME_KEY = "cw_color_theme";

export function isThemeId(v: unknown): v is ThemeId {
  return typeof v === "string" && THEMES.some((t) => t.id === v);
}
