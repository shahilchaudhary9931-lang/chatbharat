import { useRef, useState, type FormEvent } from "react";
import { ImagePlus, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Sheet } from "./Sheet";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const CATEGORIES = [
  ["bug", "App bug / crash"], ["messages", "Messages"], ["calls", "Voice / video calls"],
  ["media", "Photos / videos / files"], ["account", "Login / account"], ["safety", "Safety / abuse"], ["other", "Other"],
] as const;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_BYTES = 5 * 1024 * 1024;

export function ReportProblemSheet({ userId, onClose, notify }: {
  userId: string; onClose: () => void; notify: (text: string) => void;
}) {
  const [category, setCategory] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [withDevice, setWithDevice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  // one id per opened form: a retry can never create a second report
  const reportId = useRef(crypto.randomUUID());
  const ready = !!category && text.trim().length >= 10;

  const pick = (f: File | undefined) => {
    setError("");
    if (!f) return;
    if (!TYPES[f.type]) return setError("Only JPG, PNG or WebP images.");
    if (f.size > MAX_BYTES) return setError("Image must be smaller than 5 MB.");
    setFile(f);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || sending.current) return;
    sending.current = true;
    setBusy(true); setError("");
    try {
      let path: string | null = null;
      if (file) {
        path = `${userId}/${reportId.current}-${file.lastModified}-${file.size}.${TYPES[file.type]}`;
        const up = await supabase.storage.from("safety-reports").upload(path, file, { contentType: file.type, upsert: false });
        if (up.error && !/exists|duplicate/i.test(up.error.message)) throw new Error("Screenshot upload failed. Retry, or remove the screenshot.");
      }
      const { error: failed } = await db.from("safety_reports").insert({
        id: reportId.current,
        category,
        description: text.trim(),
        screenshot_path: path,
        context: withDevice
          ? { userAgent: navigator.userAgent.slice(0, 300), screen: `${window.innerWidth}x${window.innerHeight}`, language: navigator.language, online: navigator.onLine }
          : null,
      });
      if (failed && failed.code !== "23505") throw new Error("Report not sent. Check your internet and tap Retry.");
      notify("Report sent. Thank you.");
      onClose();
    } catch (err) {
      setError(err instanceof Error && !/fetch|network/i.test(err.message) ? err.message : "Report not sent. Check your internet and tap Retry.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const field = "w-full px-3 py-2.5 rounded-lg bg-muted text-sm outline-none focus:ring-2 focus:ring-primary";
  return (
    <Sheet title="Report a problem" onClose={onClose} locked={busy}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <label className="block text-xs font-semibold">
          Category
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${field} mt-1 font-normal`}>
            <option value="" disabled>Choose…</option>
            {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="block text-xs font-semibold">
          What happened?
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={2000} placeholder="At least 10 characters" className={`${field} mt-1 font-normal resize-none`} />
          <span className="block text-right text-[11px] font-normal text-muted-foreground">{text.length}/2000</span>
        </label>
        {file ? (
          <div className="flex items-center gap-2 text-xs bg-muted rounded-lg px-3 py-2">
            <span className="flex-1 min-w-0 truncate">{file.name}</span>
            <button type="button" aria-label="Remove screenshot" disabled={busy} onClick={() => setFile(null)} className="p-1 press"><X size={16} /></button>
          </div>
        ) : (
          <label className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-dashed border-border text-sm cursor-pointer press focus-within:ring-2 focus-within:ring-primary">
            <ImagePlus size={18} /> Add screenshot (optional)
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        )}
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={withDevice} onChange={(e) => setWithDevice(e.target.checked)} />
          Include phone/browser details
        </label>
        <p className="text-[11px] text-muted-foreground">This report and screenshot are not end-to-end encrypted. Don't include passwords, PINs or OTPs.</p>
        {error && <div role="alert" className="text-xs text-destructive font-semibold">{error}</div>}
        <button type="submit" disabled={!ready || busy} className="w-full py-3 rounded-full bg-primary text-primary-foreground font-semibold text-sm press active:scale-[0.99] disabled:opacity-50">
          {busy ? "Sending…" : error ? "Retry" : "Send report"}
        </button>
      </form>
    </Sheet>
  );
}
