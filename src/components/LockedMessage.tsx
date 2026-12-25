import { useEffect, useState } from "react";
import { Ic } from "@/components/AppIcon";
import { createPortal } from "react-dom";
import { useServerFn } from "@tanstack/react-start";
import { directionsUrl, fmtDist, getPosition, openLocked, parseLock, radarView, viewUrl, type LockKind } from "@/lib/location-lock";
import { isShortMapsLink, parseCoords } from "@/lib/maps-parse";
import { resolveMapsLink } from "@/lib/maps-link.functions";
import { findPlace } from "@/lib/place-search.functions";
import { findPlusCode, isShortCode, recoverOlc } from "@/lib/olc";

/** Map centred exactly on the spot (OpenStreetMap tiles, so the circle is geometrically exact) with the unlock radius as a pulsing radar circle. */
export function RadarMap({ lat, lng, radius, height = 160 }: { lat: number; lng: number; radius: number; height?: number }) {
  const { z, rPx: r } = radarView(lat, radius, height * 0.4);
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const lr = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(lr) + 1 / Math.cos(lr)) / Math.PI) / 2) * n;
  const tx = Math.floor(x), ty = Math.floor(y);
  const fx = (x - tx) * 256, fy = (y - ty) * 256;
  const tiles: { k: string; l: number; t: number; src: string }[] = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
    const yy = ty + dy;
    if (yy < 0 || yy >= n) continue;
    const xx = (((tx + dx) % n) + n) % n;
    tiles.push({ k: `${dx},${dy}`, l: dx * 256 - fx, t: dy * 256 - fy, src: `https://tile.openstreetmap.org/${z}/${xx}/${yy}.png` });
  }
  return (
    <div className="relative w-full overflow-hidden rounded-lg bg-[#e5e3df]" style={{ height }}>
      <div className="absolute pointer-events-none" style={{ left: "50%", top: "50%", width: 0, height: 0 }}>
        {tiles.map((t) => (
          <img key={t.k} src={t.src} alt="" draggable={false} loading="lazy" referrerPolicy="no-referrer" className="absolute max-w-none select-none" style={{ left: t.l, top: t.t, width: 256, height: 256 }} />
        ))}
      </div>
      <svg className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden>
        <circle cx="50%" cy="50%" r={r} fill="rgba(245,180,0,.25)" stroke="rgb(217,119,6)" strokeWidth="2.5" />
        <circle cx="50%" cy="50%" r={r} fill="none" stroke="rgb(217,119,6)" strokeWidth="2">
          <animate attributeName="r" from={r * 0.3} to={r} dur="2s" repeatCount="indefinite" />
          <animate attributeName="opacity" from="0.9" to="0" dur="2s" repeatCount="indefinite" />
        </circle>
        <circle cx="50%" cy="50%" r="5" fill="#e11d48" stroke="#fff" strokeWidth="2" />
      </svg>
      <div className="absolute left-2 bottom-1.5 rounded-full bg-black/60 text-white text-[10px] px-2 py-0.5">{fmtDist(radius)}</div>
      <div className="absolute right-1 bottom-0.5 text-[8px] text-black/60">© OpenStreetMap</div>
    </div>
  );
}

/** Bubble content for a location-locked message. */
export function LockedBody({ kind, id, text, hi }: { kind: LockKind; id: string; text: string; hi: boolean }) {
  const meta = parseLock(text) ?? { label: null, radius: 150 };
  const [body, setBody] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [dest, setDest] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    let live = true;
    void openLocked(kind, id).then((r) => {
      if (!live) return;
      if (r.status === "open") { setBody(r.body); if (r.dest) setDest(r.dest); }
      else if (r.status === "locked" && r.dest) setDest(r.dest);
    });
    return () => { live = false; };
  }, [kind, id]);

  const unlock = async () => {
    setBusy(true); setNote("");
    try {
      const p = await getPosition();
      const r = await openLocked(kind, id, { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy });
      if (r.status === "open") { setBody(r.body); if (r.dest) setDest(r.dest); }
      else if (r.status === "far") { if (r.dest) setDest(r.dest); setNote(hi ? `आप लगभग ${fmtDist(r.near)} के अंदर हैं — ${fmtDist(r.radius)} के अंदर आकर फिर कोशिश करें` : `You are within about ${fmtDist(r.near)}. Get inside ${fmtDist(r.radius)} and try again.`); }
      else if (r.status === "weak_gps") setNote(hi ? "GPS सटीक नहीं है। लोकेशन \"Precise\" करें, खुली जगह जाएँ और फिर कोशिश करें।" : "GPS isn't precise enough. Turn on Precise location, step outside and retry.");
      else setNote(hi ? "अभी खुल नहीं सका, फिर कोशिश करें" : "Couldn't unlock right now, try again.");
    } catch {
      setNote(hi ? "लोकेशन नहीं मिली। लोकेशन की अनुमति दें।" : "Couldn't get your location. Allow location access and retry.");
    } finally { setBusy(false); }
  };

  if (body !== null) {
    return (
      <div>
        <div className="text-[11px] font-semibold opacity-70 mb-0.5"><Ic e="📍" size={12} className="inline -mt-0.5 mr-1" />{meta.label ? meta.label : hi ? "लोकेशन संदेश" : "Location message"}</div>
        <span className="whitespace-pre-wrap break-words">{body}</span>
        {dest && <div className="mt-2"><RadarMap lat={dest.lat} lng={dest.lng} radius={meta.radius} height={130} /></div>}
      </div>
    );
  }
  return (
    <div className="min-w-[190px]">
      <div className="font-semibold">🔒 {hi ? "लोकेशन-लॉक संदेश" : "Location-locked message"}</div>
      <div className="text-xs opacity-75 mt-0.5">
        {meta.label ? `${hi ? "संकेत" : "Hint"}: ${meta.label} · ` : ""}{hi ? "दायरा" : "Radius"} {fmtDist(meta.radius)}
      </div>
      {dest && <div className="mt-2"><RadarMap lat={dest.lat} lng={dest.lng} radius={meta.radius} /></div>}
      <button
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => void unlock()}
        disabled={busy}
        className="mt-2 w-full rounded-full bg-primary text-primary-foreground text-xs font-semibold py-1.5 press disabled:opacity-60"
      >
        {busy ? (hi ? "जाँच रहे हैं…" : "Checking location…") : hi ? "अनलॉक करें" : "Unlock now"}
      </button>
      {dest && (
        <a href={directionsUrl(dest)} target="_blank" rel="noopener noreferrer" onPointerDown={(e) => e.stopPropagation()}
          className="mt-1.5 block w-full text-center rounded-full border border-border text-xs font-semibold py-1.5 press">
          🧭 {hi ? "Google Maps से रास्ता देखें" : "Directions in Google Maps"}
        </a>
      )}
      {note && <div className="text-[11px] mt-1.5 opacity-85">{note}</div>}
    </div>
  );
}

export interface LockDraft { body: string; label: string; radius: number; lat: number; lng: number; nav: boolean }

/** Bottom sheet to compose a location-locked message. */
export function LockComposeSheet({ open, onClose, onSend, hi }: {
  open: boolean; onClose: () => void; hi: boolean; onSend: (d: LockDraft) => Promise<string> | string | void;
}) {
  const [mounted, setMounted] = useState(false);
  const [text, setText] = useState("");
  const [label, setLabel] = useState("");
  const [radius, setRadius] = useState(150);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const [nav, setNav] = useState(true);
  const resolve = useServerFn(resolveMapsLink);
  const search = useServerFn(findPlace);
  useEffect(() => setMounted(true), []);
  if (!mounted || !open) return null;

  const doPin = async () => {
    setNote(""); setBusy(true);
    try { const p = await getPosition(); setPin({ lat: p.coords.latitude, lng: p.coords.longitude }); setNote(hi ? "लोकेशन पिन हो गई ✓" : "Location pinned ✓"); }
    catch { setNote(hi ? "लोकेशन नहीं मिली। अनुमति दें।" : "Couldn't get location. Allow location access."); }
    finally { setBusy(false); }
  };
  const doLink = async () => {
    const v = link.trim();
    if (!v) return;
    setBusy(true); setNote("");
    try {
      let c = parseCoords(v);
      if (!c && isShortMapsLink(v)) c = (await resolve({ data: { url: v } })).coords;
      if (!c && v.length >= 2) c = (await search({ data: { q: v } })).coords;
      if (!c) {
        // short Plus Code with no usable locality: use the phone's position as the reference (works within ~50 km)
        const pc = findPlusCode(v);
        if (pc && isShortCode(pc.code)) { try { const p = await getPosition(); c = recoverOlc(pc.code, p.coords.latitude, p.coords.longitude); } catch { /* ignore */ } }
      }
      if (!c) setPin(null);
      if (c) { setPin(c); setNote(hi ? "Google Maps की जगह सेट हो गई ✓" : "Google Maps spot set ✓"); }
      else setNote(hi ? "इस लिंक में चुनी हुई जगह नहीं है (सिर्फ़ नक्शे का व्यू है, जो अक्सर आपकी मौजूदा लोकेशन होती है)। Maps में जगह पर देर तक दबाकर पिन लगाएँ, फिर Share → Copy link करें, या निर्देशांक (जैसे 26.91, 75.78) पेस्ट करें।" : "That link has no chosen spot (it is just a map view, usually your own current location). In Maps, long-press the place to drop a pin, then Share → Copy link, or paste the coordinates (e.g. 26.91, 75.78).");
    } catch { setNote(hi ? "लिंक खोल नहीं सके" : "Couldn't open that link"); }
    finally { setBusy(false); }
  };
  const doSend = async () => {
    if (!text.trim() || !pin) { setNote(hi ? "संदेश और लोकेशन पिन दोनों चाहिए" : "Message and a pinned location are both needed"); return; }
    setBusy(true);
    const err = await onSend({ body: text.trim(), label: label.trim(), radius, lat: pin.lat, lng: pin.lng, nav });
    setBusy(false);
    if (err) { setNote(String(err)); return; }
    setText(""); setLabel(""); setPin(null); setNote(""); onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[75] flex items-end justify-center bg-black/40 anim-fade" onClick={onClose}>
      <div className="w-full max-w-md rounded-t-2xl bg-card text-foreground p-5 shadow-2xl anim-slide-up space-y-3" onClick={(e) => e.stopPropagation()}>
        <div className="font-semibold"><Ic e="📍" size={18} className="inline -mt-0.5 mr-1.5 text-primary" />{hi ? "लोकेशन-लॉक संदेश" : "Location-locked message"}</div>
        <div className="text-xs text-muted-foreground">{hi ? "संदेश तभी खुलेगा जब सामने वाला इस जगह के पास पहुँचेगा।" : "The message opens only when the other person reaches this spot."}</div>
        <div className="rounded-xl border border-border p-2 space-y-2">
          <button onClick={() => window.open("https://www.google.com/maps", "_blank", "noopener")} className="w-full rounded-xl bg-primary text-primary-foreground py-3.5 text-base font-semibold press">
            <Ic e="🗺️" size={20} className="inline -mt-0.5 mr-2" />{hi ? "Google Maps में जगह चुनें" : "Choose a spot in Google Maps"}
          </button>
          <div className="text-[11px] text-muted-foreground">{hi ? "Maps में जगह पर देर तक दबाएँ → निर्देशांक या शेयर लिंक कॉपी करके यहाँ पेस्ट करें।" : "In Maps, long-press the spot, copy the coordinates or share link, and paste it here."}</div>
          <div className="flex gap-2">
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder={hi ? "लिंक या 26.91, 75.78" : "Link or 26.91, 75.78"} className="flex-1 min-w-0 bg-muted rounded-lg px-3 py-2 text-sm outline-none" />
            <button onClick={() => void doLink()} disabled={busy || !link.trim()} className="rounded-lg bg-primary text-primary-foreground px-3 text-sm font-semibold press disabled:opacity-50">{hi ? "सेट" : "Set"}</button>
          </div>
          {pin && (
            <>
              <RadarMap lat={pin.lat} lng={pin.lng} radius={radius} height={150} />
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-muted-foreground tabular-nums"><Ic e="📍" size={13} className="inline -mt-0.5 mr-1" />{pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}</span>
                <a href={viewUrl(pin)} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary">{hi ? "Google Maps में देखें" : "View in Google Maps"}</a>
              </div>
            </>
          )}
        </div>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={nav} onChange={(e) => setNav(e.target.checked)} />
          {hi ? "सामने वाले को Google Maps से रास्ता दिखाएँ (जगह उसे दिख जाएगी)" : "Let them open Google Maps directions (reveals the spot to them)"}
        </label>
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder={hi ? "जगह का संकेत (जैसे कॉलेज गेट)" : "Place hint (e.g. College gate)"} className="w-full bg-muted rounded-xl px-3 py-2 text-sm outline-none" />
        <div className="flex items-center gap-2 text-sm">
          <span>{hi ? "दायरा" : "Radius"}</span>
          <select value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="bg-muted rounded-lg px-2 py-1 outline-none">
            <option value={50}>50 m</option><option value={150}>150 m</option><option value={500}>500 m</option><option value={1000}>1 km</option>
          </select>
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={3} placeholder={hi ? "गुप्त संदेश लिखें…" : "Write the secret message…"} className="w-full bg-muted rounded-xl px-3 py-2 text-sm outline-none resize-none" />
        {note && <div className="text-xs text-muted-foreground">{note}</div>}
        <button onClick={() => void doPin()} disabled={busy} className="block mx-auto text-xs text-muted-foreground underline underline-offset-2 press">
          <Ic e="📍" size={13} className="inline -mt-0.5 mr-1" />{hi ? "मेरी मौजूदा लोकेशन पिन करें" : "Pin my current location"}
        </button>
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-full bg-muted text-sm font-semibold press">{hi ? "रद्द करें" : "Cancel"}</button>
          <button onClick={() => void doSend()} disabled={busy || !pin || !text.trim()} className="flex-1 py-2.5 rounded-full bg-primary text-primary-foreground text-sm font-semibold press disabled:opacity-50">{hi ? "लॉक करके भेजें" : "Lock & send"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
