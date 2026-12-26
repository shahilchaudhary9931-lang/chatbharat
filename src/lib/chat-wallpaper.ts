import { useEffect, useState, type CSSProperties } from "react";

export type WallpaperId = "doodle" | "cream" | "forest" | "midnight" | "dusk" | "sky" | "waves";

export const WALLPAPERS: { id: WallpaperId; name: string; style: CSSProperties }[] = [
  {
    id: "doodle",
    name: "Classic Doodle",
    style: {
      backgroundColor: "var(--cw-doodle-bg)",
      // the doodle takes the colour of the current app theme: a "color" blend of the theme primary over the grey doodle
      backgroundImage: "linear-gradient(var(--color-primary), var(--color-primary)), var(--cw-doodle-img)",
      backgroundBlendMode: "color, normal",
      backgroundSize: "auto, 520px auto",
      backgroundRepeat: "repeat",
    },
  },
  { id: "cream", name: "Soft Cream", style: { backgroundColor: "#f6f0e1", backgroundImage: "linear-gradient(135deg, rgba(255,255,255,.55), rgba(0,0,0,.03))" } },
  { id: "forest", name: "Forest", style: { backgroundColor: "#0f3d2e", backgroundImage: "linear-gradient(160deg, #1f6f4f 0%, #0b2e24 100%)" } },
  { id: "midnight", name: "Midnight", style: { backgroundColor: "#0b1020", backgroundImage: "radial-gradient(circle at 20% 10%, #243a73 0%, transparent 55%), linear-gradient(180deg, #0f1730, #060913)" } },
  { id: "dusk", name: "Dusk", style: { backgroundColor: "#3b1d5a", backgroundImage: "linear-gradient(170deg, #6d3ba3 0%, #c2557f 60%, #f0a06b 100%)" } },
  { id: "sky", name: "Clear Sky", style: { backgroundColor: "#cfe8fb", backgroundImage: "linear-gradient(180deg, #8ec9f5 0%, #e9f5ff 100%)" } },
  { id: "waves", name: "Crimson Waves", style: { backgroundColor: "#1a0008", backgroundImage: "url(/wallpapers/crimson-waves-v2.jpg)", backgroundSize: "cover", backgroundPosition: "center", backgroundRepeat: "no-repeat" } },
];

type Saved = { kind: "preset"; id: WallpaperId } | { kind: "photo"; dim: 0 | 0.25 | 0.5 };

const KEY = "cw_chat_wp";
const PHOTO_KEY = "cw_chat_wp_photo";
const EVENT = "cw-chat-wp";

function read(): { saved: Saved; photo: string | null } {
  try {
    const raw = localStorage.getItem(KEY);
    const saved: Saved = raw ? JSON.parse(raw) : { kind: "preset", id: "doodle" };
    const photo = localStorage.getItem(PHOTO_KEY);
    if (saved.kind === "photo" && !photo) return { saved: { kind: "preset", id: "doodle" }, photo: null };
    return { saved, photo };
  } catch {
    return { saved: { kind: "preset", id: "doodle" }, photo: null };
  }
}

function styleFor(saved: Saved, photo: string | null): CSSProperties {
  if (saved.kind === "photo" && photo) {
    const d = saved.dim;
    const overlay = d > 0 ? `linear-gradient(rgba(0,0,0,${d}), rgba(0,0,0,${d})), ` : "";
    return { backgroundColor: "#111", backgroundImage: `${overlay}url(${photo})`, backgroundSize: "cover", backgroundPosition: "center" };
  }
  const id = saved.kind === "preset" ? saved.id : "doodle";
  return (WALLPAPERS.find((w) => w.id === id) ?? WALLPAPERS[0]).style;
}

export function useChatWallpaper() {
  const [state, setState] = useState<{ saved: Saved; photo: string | null }>({ saved: { kind: "preset", id: "doodle" }, photo: null });

  useEffect(() => {
    const sync = () => setState(read());
    sync();
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);

  return { ...state, style: styleFor(state.saved, state.photo) };
}

function emit() {
  window.dispatchEvent(new Event(EVENT));
}

export function setPresetWallpaper(id: WallpaperId) {
  try { localStorage.setItem(KEY, JSON.stringify({ kind: "preset", id })); } catch { /* ignore */ }
  emit();
}

export function setPhotoDim(dim: 0 | 0.25 | 0.5) {
  try { localStorage.setItem(KEY, JSON.stringify({ kind: "photo", dim })); } catch { /* ignore */ }
  emit();
}

/** Shrinks the picked photo so it fits in browser storage. Returns false if it can't be saved. */
export async function setPhotoWallpaper(file: File): Promise<boolean> {
  try {
    const bitmap = await createImageBitmap(file);
    const max = 1280;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
    const url = canvas.toDataURL("image/jpeg", 0.8);
    localStorage.setItem(PHOTO_KEY, url);
    localStorage.setItem(KEY, JSON.stringify({ kind: "photo", dim: 0.25 }));
    emit();
    return true;
  } catch {
    return false;
  }
}
