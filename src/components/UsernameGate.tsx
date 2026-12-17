import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { claimUsername } from "@/lib/username.functions";

const RE = /^[a-z0-9._]{3,20}$/;

/** First-time screen for new accounts (email or Google): pick your own username. */
export function UsernameGate() {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const needs = !!user && !!profile && profile.username_chosen === false;

  useEffect(() => {
    if (needs) setName((profile?.username ?? "").toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 20));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needs]);

  if (!needs) return null;

  const wanted = name.trim().toLowerCase();
  const valid = RE.test(wanted);

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await claimUsername({ data: { username: wanted } });
      if (!res.ok) {
        setError(res.reason === "taken"
          ? (hi ? "यह यूज़रनेम पहले से किसी ने ले रखा है" : "This username is already taken")
          : (hi ? "3–20 अक्षर: a-z, 0-9, . और _" : "3–20 characters: a-z, 0-9, . and _"));
      } else {
        await refreshProfile();
      }
    } catch {
      setError(hi ? "अभी सेव नहीं हो सका, फिर कोशिश करें" : "Couldn't save right now, please try again");
    }
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-[120] bg-background flex flex-col items-center justify-center px-6 anim-fade">
      <div className="w-full max-w-sm">
        <div className="text-3xl mb-2">👋</div>
        <h1 className="text-2xl font-bold">{hi ? "अपना यूज़रनेम चुनें" : "Choose your username"}</h1>
        <p className="text-sm text-muted-foreground mt-2">
          {hi ? "दूसरे लोग आपको इसी नाम से ढूँढेंगे। बाद में प्रोफ़ाइल से बदल सकते हैं।" : "People will find you by this name. You can change it later from your profile."}
        </p>

        <div className={`mt-5 flex items-center rounded-2xl border-2 px-4 py-3 ${error ? "border-destructive" : "border-border focus-within:border-primary"}`}>
          <span className="text-muted-foreground mr-1">@</span>
          <input
            autoFocus
            value={name}
            maxLength={20}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => { setName(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, "")); setError(""); }}
            onKeyDown={(e) => e.key === "Enter" && void submit()}
            placeholder="username"
            className="flex-1 bg-transparent outline-none text-base font-medium"
          />
          <span className="text-[11px] text-muted-foreground">{wanted.length}/20</span>
        </div>
        <div className={`mt-2 text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}>
          {error || (hi ? "3–20 अक्षर: a-z, 0-9, . और _" : "3–20 characters: a-z, 0-9, . and _")}
        </div>

        <button
          onClick={() => void submit()}
          disabled={!valid || busy}
          className="w-full mt-6 py-3.5 rounded-full text-primary-foreground font-semibold press disabled:opacity-50"
          style={{ background: "var(--color-primary)" }}
        >
          {busy ? (hi ? "सेव हो रहा है…" : "Saving…") : (hi ? "आगे बढ़ें" : "Continue")}
        </button>
        <button onClick={() => void signOut()} className="w-full mt-3 text-xs text-muted-foreground hover:underline">
          {hi ? "लॉग आउट" : "Log out"}
        </button>
      </div>
    </div>
  );
}
