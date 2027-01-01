import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Download, Fingerprint, Lock, Play, Plus, Trash2, X } from "lucide-react";
import { MediaViewer } from "@/components/media/MediaViewer";
import { biometricAvailable, hashPin, registerBiometric, verifyBiometric, verifyPin } from "@/lib/app-lock";
import { unlockE2ee, useE2ee } from "@/lib/e2ee";
import { addToLocker, formatBytes, listLocker, normalizeTags, openLockerFile, removeFromLocker, setLockerTags, type LockerItem } from "@/lib/locker";

const pinKey = (u: string) => `kx_locker_pin:${u}`;
const bioKey = (u: string) => `kx_locker_bio:${u}`;
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ignore */ } };
const errText = (e: unknown) => (e as { message?: string })?.message ?? "Something went wrong";
const field = "w-full py-3 px-4 rounded-lg bg-muted outline-none focus:ring-2 focus:ring-primary text-sm";
const primary = "w-full py-3 rounded-full text-sm font-semibold text-primary-foreground press disabled:opacity-50";

/** Full-screen Secret Locker: its own PIN (and fingerprint), then the encrypted gallery. */
export function SecretLocker({ userId, onClose }: { userId: string; onClose: () => void }) {
  const [unlocked, setUnlocked] = useState(false);
  const picking = useRef(false); // the file picker also hides the page: don't lock for that

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") { if (!picking.current) setUnlocked(false); }
      else setTimeout(() => { picking.current = false; }, 1000);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-background text-foreground flex flex-col anim-page">
      <header className="px-3 py-3 flex items-center gap-3 shrink-0" style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}>
        <button onClick={onClose} className="p-1.5 -ml-1 rounded-full press" aria-label="back"><ArrowLeft size={22} /></button>
        <div className="font-semibold text-lg flex-1">Secret Locker</div>
        {unlocked && <button onClick={() => setUnlocked(false)} className="p-2 rounded-full press" aria-label="lock"><Lock size={20} /></button>}
      </header>
      {unlocked ? <Gallery picking={picking} /> : <Gate userId={userId} onOpen={() => setUnlocked(true)} />}
    </div>,
    document.body,
  );
}

function Gate({ userId, onOpen }: { userId: string; onOpen: () => void }) {
  const e2ee = useE2ee(userId);
  const [creating, setCreating] = useState(() => !read(pinKey(userId)));
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [pass, setPass] = useState("");
  const [bio, setBio] = useState(false);
  const [canBio, setCanBio] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const wrong = useRef(0);
  const waitUntil = useRef(0);
  useEffect(() => { void biometricAvailable().then(setCanBio); }, []);

  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 6);

  const create = async () => {
    if (pin.length < 4) return setMsg("PIN needs 4 to 6 digits");
    if (pin !== pin2) return setMsg("The two PINs don't match");
    setBusy(true); setMsg("");
    try {
      // only someone who knows the chat password may set (or reset) the locker PIN
      if (!(await unlockE2ee(userId, pass))) return setMsg("Wrong chat password");
      let cred: string | null = null;
      if (bio) cred = await registerBiometric().catch(() => null);
      write(bioKey(userId), cred);
      write(pinKey(userId), await hashPin(pin));
      onOpen();
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const enter = async () => {
    const left = Math.ceil((waitUntil.current - Date.now()) / 1000);
    if (left > 0) return setMsg(`Too many wrong tries. Wait ${left} seconds.`);
    if (await verifyPin(read(pinKey(userId)), pin)) return onOpen();
    setPin("");
    if (++wrong.current >= 5) { wrong.current = 0; waitUntil.current = Date.now() + 30_000; return setMsg("Too many wrong tries. Wait 30 seconds."); }
    setMsg("Wrong PIN");
  };

  const cred = read(bioKey(userId));
  if (e2ee !== "ready") return <p className="p-8 text-center text-sm text-muted-foreground">Enter your chat password first, then open the locker again.</p>;

  return (
    <form className="flex-1 overflow-y-auto p-6 w-full max-w-sm mx-auto space-y-3" onSubmit={(e) => { e.preventDefault(); void (creating ? create() : enter()); }}>
      <div className="flex justify-center py-3 text-primary"><Lock size={44} /></div>
      <h2 className="text-center font-semibold text-lg">{creating ? "Set your locker PIN" : "Enter locker PIN"}</h2>
      <input type="password" inputMode="numeric" autoComplete="off" className={field} placeholder={creating ? "New PIN (4-6 digits)" : "PIN"} value={pin} onChange={(e) => setPin(digits(e.target.value))} />
      {creating && (
        <>
          <input type="password" inputMode="numeric" autoComplete="off" className={field} placeholder="Repeat PIN" value={pin2} onChange={(e) => setPin2(digits(e.target.value))} />
          <input type="password" autoComplete="current-password" className={field} placeholder="Your chat password (to confirm it's you)" value={pass} onChange={(e) => setPass(e.target.value)} />
          {canBio && (
            <label className="flex items-center gap-2 text-sm px-1">
              <input type="checkbox" checked={bio} onChange={(e) => setBio(e.target.checked)} /> Also unlock with fingerprint / face
            </label>
          )}
        </>
      )}
      <button type="submit" disabled={busy || !pin} className={primary} style={{ background: "var(--color-primary)" }}>{busy ? "Please wait…" : creating ? "Create locker" : "Open"}</button>
      {!creating && cred && (
        <button type="button" onClick={() => void verifyBiometric(cred).then((ok) => ok && onOpen())} className="w-full py-3 rounded-full text-sm font-semibold border border-border press inline-flex items-center justify-center gap-2">
          <Fingerprint size={18} /> Use fingerprint / face
        </button>
      )}
      {!creating && <button type="button" onClick={() => { setCreating(true); setPin(""); setMsg(""); }} className="w-full text-xs text-muted-foreground underline">Forgot PIN?</button>}
      {msg && <p className="text-center text-xs text-destructive">{msg}</p>}
    </form>
  );
}

function Gallery({ picking }: { picking: React.MutableRefObject<boolean> }) {
  const [items, setItems] = useState<LockerItem[] | null>(null);
  const [msg, setMsg] = useState("");
  const [progress, setProgress] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [openItem, setOpenItem] = useState<LockerItem | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    setMsg("");
    listLocker().then(setItems).catch((e) => { setItems([]); setMsg(errText(e)); });
  }, []);
  useEffect(load, [load]);

  const add = async (files: File[]) => {
    picking.current = false;
    let failed = "";
    for (let i = 0; i < files.length; i++) {
      setProgress(`Locking ${i + 1} of ${files.length}…`);
      try {
        const item = await addToLocker(files[i]);
        setItems((prev) => [item, ...(prev ?? [])]);
      } catch (e) {
        failed = `${files[i].name}: ${errText(e)}`;
      }
    }
    setProgress("");
    setMsg(failed);
  };

  const tags = useMemo(() => Array.from(new Set((items ?? []).flatMap((i) => i.meta?.tags ?? []))).sort(), [items]);
  const shown = (items ?? []).filter((i) => !tag || i.meta?.tags.includes(tag));
  const total = (items ?? []).reduce((n, i) => n + i.size, 0);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {tags.length > 0 && (
        <div className="flex gap-2 overflow-x-auto px-3 py-2 shrink-0">
          {[null, ...tags].map((t) => (
            <button key={t ?? "all"} onClick={() => setTag(t)} className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border press ${tag === t ? "bg-primary text-primary-foreground border-primary" : "border-border"}`}>{t ?? "All"}</button>
          ))}
        </div>
      )}
      <div className="flex-1 overflow-y-auto pb-24">
        {!items && <p className="py-16 text-center text-sm text-muted-foreground">Opening…</p>}
        {items && items.length === 0 && !msg && <p className="py-16 px-8 text-center text-sm text-muted-foreground">Your locker is empty. Tap + to hide photos or videos here.</p>}
        <div className="grid grid-cols-3 gap-1 p-1">
          {shown.map((i) => (
            <button key={i.id} onClick={() => setOpenItem(i)} className="relative aspect-square overflow-hidden rounded-md bg-muted press">
              {i.meta?.thumb && <img src={i.meta.thumb} alt="" className="w-full h-full object-cover" />}
              {!i.meta && <span className="absolute inset-0 flex items-center justify-center text-[11px] text-muted-foreground">Can&apos;t open</span>}
              {i.meta && !i.meta.thumb && (
                <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-muted-foreground px-1">
                  <Play size={22} /><span className="text-[10px] truncate max-w-full">{i.meta.name}</span>
                </span>
              )}
            </button>
          ))}
        </div>
        {items && items.length > 0 && <p className="py-3 text-center text-[11px] text-muted-foreground">{items.length} items · {formatBytes(total)}</p>}
      </div>
      {(progress || msg) && <p className={`px-4 py-2 text-center text-xs ${progress ? "text-muted-foreground" : "text-destructive"}`}>{progress || msg}</p>}
      <button
        onClick={() => { picking.current = true; fileRef.current?.click(); }}
        disabled={!!progress}
        className="absolute right-4 bottom-6 w-14 h-14 rounded-full flex items-center justify-center text-primary-foreground shadow-lg press disabled:opacity-50"
        style={{ background: "var(--color-primary)" }}
        aria-label="add"
      >
        <Plus size={26} />
      </button>
      <input ref={fileRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; void add(f); }} />
      {openItem && (
        <ItemView
          item={openItem}
          onClose={() => setOpenItem(null)}
          onChange={(n) => { setOpenItem(n); setItems((prev) => (prev ?? []).map((x) => (x.id === n.id ? n : x))); }}
          onDeleted={() => { setItems((prev) => (prev ?? []).filter((x) => x.id !== openItem.id)); setOpenItem(null); }}
        />
      )}
    </div>
  );
}

function ItemView({ item, onClose, onChange, onDeleted }: { item: LockerItem; onClose: () => void; onChange: (i: LockerItem) => void; onDeleted: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [full, setFull] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [tagText, setTagText] = useState(item.meta?.tags.join(", ") ?? "");
  const isVideo = !!item.meta?.mime.startsWith("video/");

  useEffect(() => {
    let alive = true, made = "";
    openLockerFile(item).then((b) => { if (alive) setUrl((made = URL.createObjectURL(b))); }).catch((e) => { if (alive) setMsg(errText(e)); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  const remove = async () => {
    if (!confirm) { setConfirm(true); return; }
    try { await removeFromLocker(item); onDeleted(); } catch (e) { setMsg(errText(e)); }
  };
  const saveTags = async () => {
    try { onChange(await setLockerTags(item, normalizeTags(tagText))); setMsg("Tags saved"); } catch (e) { setMsg(errText(e)); }
  };

  return (
    <div className="absolute inset-0 z-10 bg-black text-white flex flex-col">
      <div className="flex items-center gap-2 px-3 py-3">
        <div className="flex-1 min-w-0 text-sm truncate">{item.meta?.name ?? "Locked item"} · {formatBytes(item.size)}</div>
        <button onClick={onClose} className="p-2 press" aria-label="close"><X size={20} /></button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center px-2">
        {!url && <p className="text-sm text-white/70">{msg || "Decrypting…"}</p>}
        {url && (isVideo
          ? <video src={url} controls playsInline className="max-w-full max-h-full" />
          : <button onClick={() => setFull(true)} className="h-full w-full flex items-center justify-center"><img src={url} alt="" className="max-w-full max-h-full object-contain" /></button>)}
      </div>
      {url && msg && <p className="text-center text-xs text-white/80 py-1">{msg}</p>}
      {item.meta && (
        <div className="flex gap-2 px-3 pt-2">
          <input value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="Tags: family, trip" className="flex-1 min-w-0 rounded-full bg-white/15 px-4 py-2.5 text-sm outline-none placeholder:text-white/50" />
          <button onClick={() => void saveTags()} className="px-4 rounded-full bg-white/15 text-sm font-semibold press">Save</button>
        </div>
      )}
      <div className="flex gap-2 p-3">
        {url && (
          <a href={url} download={item.meta?.name} className="flex-1 py-3 rounded-full bg-white/15 text-sm font-semibold inline-flex items-center justify-center gap-2 press"><Download size={18} /> Save to phone</a>
        )}
        <button onClick={() => void remove()} className={`flex-1 py-3 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 press ${confirm ? "bg-red-600" : "bg-white/15"}`}>
          <Trash2 size={18} /> {confirm ? "Tap again to delete" : "Delete"}
        </button>
      </div>
      {full && url && <MediaViewer kind="image" src={url} name={item.meta?.name} hi={false} onClose={() => setFull(false)} />}
    </div>
  );
}
