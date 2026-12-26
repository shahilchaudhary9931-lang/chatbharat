import { useRef, useState } from "react";
import { Ic } from "@/components/AppIcon";
import { WALLPAPERS, setPhotoDim, setPhotoWallpaper, setPresetWallpaper, useChatWallpaper } from "@/lib/chat-wallpaper";

/** Chat theme (wallpaper) chooser: 6 classic presets or a photo from the gallery. */
export function WallpaperPicker() {
  const wp = useChatWallpaper();
  const fileRef = useRef<HTMLInputElement>(null);
  const [wpMsg, setWpMsg] = useState<string | null>(null);
  const pickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const ok = await setPhotoWallpaper(f);
    setWpMsg(ok ? "Wallpaper set" : "Couldn't use this photo. Try a smaller one.");
    setTimeout(() => setWpMsg(null), 2200);
  };
  const photoActive = wp.saved.kind === "photo";
  return (
    <div>

        <div className="grid grid-cols-3 gap-3">
          {WALLPAPERS.map((w) => {
            const active = wp.saved.kind === "preset" && wp.saved.id === w.id;
            return (
              <button key={w.id} onClick={() => setPresetWallpaper(w.id)} aria-pressed={active}
                className={`rounded-xl border-2 overflow-hidden press ${active ? "border-primary" : "border-border"}`}>
                <div className="h-24" style={w.style} />
                <div className="px-1.5 py-1.5 text-[11px] font-semibold bg-card text-center truncate">{active ? "✓ " : ""}{w.name}</div>
              </button>
            );
          })}
          <button onClick={() => fileRef.current?.click()} aria-pressed={photoActive}
            className={`rounded-xl border-2 overflow-hidden press ${photoActive ? "border-primary" : "border-border border-dashed"}`}>
            <div className="h-24 flex items-center justify-center text-3xl bg-muted"
              style={photoActive && wp.photo ? { backgroundImage: `url(${wp.photo})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}>
              {!(photoActive && wp.photo) && <Ic e="🖼️" size={34} />}
            </div>
            <div className="px-1.5 py-1.5 text-[11px] font-semibold bg-card text-center">{photoActive ? "✓ My photo" : "From gallery"}</div>
          </button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void pickPhoto(e)} />
        {photoActive && wp.saved.kind === "photo" && (
          <div className="mt-3 flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">Dim photo</span>
            {([0, 0.25, 0.5] as const).map((d, i) => (
              <button key={d} onClick={() => setPhotoDim(d)}
                className={`px-3 py-1 rounded-full font-semibold press ${wp.saved.kind === "photo" && wp.saved.dim === d ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
                {["Off", "Light", "Strong"][i]}
              </button>
            ))}
          </div>
        )}
        {wpMsg && <p className="mt-2 text-xs font-medium text-primary">{wpMsg}</p>}
        <p className="mt-2 text-[11px] text-muted-foreground">Shown behind your chats. Saved on this device.</p>
    </div>
  );
}
