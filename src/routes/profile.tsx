import { IconBadge } from "@/components/AppIcon";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PhotoCropper } from "@/components/PhotoCropper";
import { ShareCardModal } from "@/components/ShareCard";
import { uploadAvatar, removeOldAvatar } from "@/lib/avatar-upload";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { Avatar } from "@/components/Avatar";
import { CopyButton } from "@/components/CopyButton";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { removePushSubscription } from "@/lib/push.functions";
import { isNotifOff, setNotifOff } from "@/lib/notif-pref";
import { PushCheckSheet } from "@/components/PushCheckSheet";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Your Profile | kothrix" },
      { name: "description", content: "View and update your kothrix profile and personal invite code." },
      { property: "og:title", content: "Your Profile | kothrix" },
      { property: "og:description", content: "View and update your kothrix profile and personal invite code." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Profile,
});

function Profile() {
  const { t, lang, setLang } = useI18n();
  const { dark, setDark } = useTheme();
  const navigate = useNavigate();
  const { user, profile, refreshProfile, signOut } = useAuth();
  const username = profile?.username ?? null;
  const [name, setName] = useState("You");
  const [phone, setPhone] = useState("");
  const [about, setAbout] = useState("");
  const [editName, setEditName] = useState(false);
  const [savedPhoto, setSavedPhoto] = useState<string | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [showCard, setShowCard] = useState(false);
  const removeSub = useServerFn(removePushSubscription);
  const [notifOff, setNotifOffState] = useState(false);
  const [notifMsg, setNotifMsg] = useState("");
  const [showPush, setShowPush] = useState(false);
  useEffect(() => { setNotifOffState(isNotifOff(user?.id)); }, [user?.id]);
  const toggleNotif = async (wantOn: boolean) => {
    if (!user) return;
    setNotifMsg("");
    if (!wantOn) {
      setNotifOff(user.id, true);
      setNotifOffState(true);
      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        if (sub) {
          const endpoint = sub.endpoint;
          await sub.unsubscribe();
          await removeSub({ data: { endpoint } });
        }
      } catch { /* the local switch is already off; the server entry is cleaned up when it expires */ }
      return;
    }
    if (typeof Notification === "undefined") { setNotifMsg("This browser doesn't support notifications."); return; }
    if (Notification.permission === "denied") {
      setNotifMsg("Notifications are blocked in your browser. Allow them in Chrome › Site settings, then try again.");
      return;
    }
    if (Notification.permission === "default") {
      const r = await Notification.requestPermission();
      if (r !== "granted") { setNotifMsg("Permission was not given."); return; }
    }
    setNotifOff(user.id, false);
    setNotifOffState(false);
  };
  const fileRef = useRef<HTMLInputElement>(null);


  useEffect(() => {
    setAbout(localStorage.getItem("cw_about") || t("aboutDefault"));
    setSavedPhoto(localStorage.getItem("cw_avatar"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!profile) return;
    if (profile.username) setName(profile.username);
    if (profile.about) setAbout(profile.about);
    if (profile.avatar_url) setSavedPhoto(profile.avatar_url);
    setPhone(profile.phone_number || "");
  }, [profile]);

  const persist = async (patch: { username?: string | null; about?: string | null; avatar_url?: string | null }) => {
    if (!user) return;
    await supabase.from("profiles").update(patch).eq("id", user.id);
    await refreshProfile();
  };

  const saveName = () => {
    setEditName(false);
    localStorage.setItem("cw_user", JSON.stringify({ name, phone }));
    void persist({ username: name.trim() || null });
  };

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file && file.type.startsWith("image/")) setCropFile(file);
  };

  const onCropped = async (blob: Blob) => {
    if (!user) return;
    const { url, error } = await uploadAvatar(user.id, blob);
    if (error || !url) throw new Error(error || "upload");
    removeOldAvatar(savedPhoto);
    localStorage.setItem("cw_avatar", url);
    setSavedPhoto(url);
    await persist({ avatar_url: url });
    setCropFile(null);
  };

  const savePhoto = () => {
    if (!pendingPhoto) return;
    localStorage.setItem("cw_avatar", pendingPhoto);
    setSavedPhoto(pendingPhoto);
    void persist({ avatar_url: pendingPhoto });
    setPendingPhoto(null);
  };

  const cancelPhoto = () => setPendingPhoto(null);

  const removePhoto = () => {
    removeOldAvatar(savedPhoto);
    localStorage.removeItem("cw_avatar");
    setSavedPhoto(null);
    setPendingPhoto(null);
    void persist({ avatar_url: null });
  };

  const logout = async () => {
    localStorage.removeItem("cw_user");
    await signOut();
    navigate({ to: "/login" });
  };

  const displayPhoto = pendingPhoto ?? savedPhoto;
  const removeLabel = lang === "hi" ? "फ़ोटो हटाएँ" : "Remove photo";
  const saveLabel = lang === "hi" ? "सेव करें" : "Save";

  return (
    <div className="min-h-screen bg-background pb-10">
      <header
        className="px-3 py-3 flex items-center gap-3 sticky top-0 z-20"
        style={{ background: "var(--color-header)", color: "var(--color-header-foreground)" }}
      >
        <button onClick={() => navigate({ to: "/home" })} className="p-1.5 -ml-1 rounded-full hover:bg-white/10">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
        </button>
        <div className="font-semibold text-lg">{lang === "hi" ? "प्रोफ़ाइल" : "Profile"}</div>
      </header>

      {/* Avatar */}
      <div className="flex flex-col items-center pt-8 pb-6">
        <div className="relative">
          {displayPhoto ? (
            <img
              src={displayPhoto}
              alt="Profile"
              className="w-[120px] h-[120px] rounded-full object-cover ring-4 ring-card shadow"
            />
          ) : (
            <Avatar name={name} hue={170} size={120} />
          )}
          <button
            onClick={() => fileRef.current?.click()}
            className="absolute bottom-0 right-0 w-10 h-10 rounded-full flex items-center justify-center text-white shadow-lg"
            style={{ background: "var(--color-primary)" }}
            aria-label="change photo"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M23 19V8a2 2 0 0 0-2-2h-3.2l-1.4-2H7.6L6.2 6H3a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2Z"/><circle cx="12" cy="13" r="4" fill="var(--color-primary)"/></svg>
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPickFile} />
          {cropFile && <PhotoCropper file={cropFile} hi={lang === "hi"} onCancel={() => setCropFile(null)} onDone={onCropped} />}
        </div>

        {pendingPhoto && (
          <div className="flex gap-2 mt-4 animate-[bubble-in_.2s_ease-out]">
            <button
              onClick={cancelPhoto}
              className="px-4 py-2 rounded-full text-sm font-semibold border border-border hover:bg-muted"
            >
              {t("cancel")}
            </button>
            <button
              onClick={savePhoto}
              className="px-5 py-2 rounded-full text-sm font-semibold text-white shadow"
              style={{ background: "var(--color-primary)" }}
            >
              {saveLabel}
            </button>
          </div>
        )}
        {!pendingPhoto && savedPhoto && (
          <button onClick={removePhoto} className="mt-3 text-xs text-destructive hover:underline">
            {removeLabel}
          </button>
        )}
      </div>

      <div className="px-4 pb-4">
        <button
          onClick={() => navigate({ to: "/edit-profile" })}
          className="w-full py-3 rounded-full text-white font-semibold text-sm shadow press"
          style={{ background: "var(--color-primary)" }}
        >
          {lang === "hi" ? "प्रोफ़ाइल संपादित करें" : "Edit Profile"}
        </button>
      </div>

      {/* Fields */}
      <section className="px-4 space-y-1">
        <Row icon="👤" label={t("yourName")}>
          {editName ? (
            <div className="flex gap-2">
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={saveName}
                onKeyDown={(e) => e.key === "Enter" && saveName()}
                className="flex-1 bg-transparent border-b border-primary outline-none py-1"
              />
            </div>
          ) : (
            <button onClick={() => setEditName(true)} className="text-left w-full">
              <div className="text-base">{name}</div>
              <div className="text-xs text-muted-foreground mt-0.5">Tap to edit</div>
            </button>
          )}
        </Row>

        <Row icon="ℹ️" label={t("about")}>
          <input
            value={about}
            onChange={(e) => setAbout(e.target.value)}
            onBlur={() => { localStorage.setItem("cw_about", about); void persist({ about }); }}
            className="w-full bg-transparent outline-none text-base"
          />
          <div className="flex flex-wrap gap-1.5 mt-2">
            {[t("available"), t("busy"), t("atWork"), t("sleeping"), t("inMeeting"), t("batteryLow")].map((preset) => (
              <button
                key={preset}
                onClick={() => { setAbout(preset); localStorage.setItem("cw_about", preset); void persist({ about: preset }); }}
                className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${about === preset ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}
              >
                {preset}
              </button>
            ))}
          </div>
        </Row>


        <Row icon="✉️" label="Email">
          <div className="text-base">{user?.email || "Not signed in"}</div>
        </Row>
      </section>

      {user && username && (
        <section id="invite" className="px-4 pt-8 scroll-mt-4">
          <div className="text-lg font-semibold">{lang === "hi" ? "दोस्तों को kothrix पर बुलाएँ" : "Invite friends to kothrix"}</div>
          <p className="text-sm text-muted-foreground mt-1 mb-4">
            {lang === "hi" ? "अपना QR + DP कार्ड शेयर करें। लिंक खोलने पर सीधे आपकी निजी चैट खुलेगी।" : "Share your QR + DP card. Your link opens a private chat with you."}
          </p>
          <button
            onClick={() => setShowCard(true)}
            className="w-full rounded-xl py-3 text-sm font-semibold text-primary-foreground press"
            style={{ background: "var(--color-primary)" }}
          >
            ✨ {lang === "hi" ? "QR + DP शेयर कार्ड" : "QR + DP share card"}
          </button>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <CopyButton
              value={`@${username}`}
              hi={lang === "hi"}
              label={`@${username}`}
              className="justify-center rounded-xl py-2.5 text-sm font-semibold bg-muted min-w-0 truncate"
            />
            <CopyButton
              value={`${window.location.origin}/u/@${username}`}
              hi={lang === "hi"}
              label={lang === "hi" ? "इन्वाइट लिंक" : "Invite link"}
              className="justify-center rounded-xl py-2.5 text-sm font-semibold bg-muted"
            />
          </div>
        </section>
      )}

      {showCard && username && (
        <ShareCardModal
          onClose={() => setShowCard(false)}
          title={username}
          handle={`@${username}`}
          url={`${window.location.origin}/u/@${username}`}
          avatar={savedPhoto}
          hi={lang === "hi"}
          fileName={`kothrix-${username}`}
        />
      )}

      <div className="h-3" />

      {/* Toggles */}
      <section className="px-4 space-y-1">
        <Row icon="🌙" label={t("darkMode")}>
          <Switch checked={dark} onChange={setDark} />
        </Row>

        <Row icon="🌐" label={t("language")}>
          <div className="flex gap-2">
            <button
              onClick={() => setLang("en")}
              className={`px-3 py-1 rounded-full text-sm border ${lang === "en" ? "bg-primary text-primary-foreground border-primary" : "border-border"}`}
            >
              English
            </button>
            <button
              onClick={() => setLang("hi")}
              className={`px-3 py-1 rounded-full text-sm border ${lang === "hi" ? "bg-primary text-primary-foreground border-primary" : "border-border"}`}
            >
              हिंदी
            </button>
          </div>
        </Row>

        <Row icon="🔔" label={t("notifications")}>
          <Switch checked={!notifOff} onChange={(v) => void toggleNotif(v)} />
          {notifMsg && <p className="mt-1 text-xs text-destructive">{notifMsg}</p>}
          {!notifOff && (
            <button onClick={() => setShowPush(true)} className="mt-1 text-xs text-primary font-medium">
              Not getting notifications? Run check ›
            </button>
          )}
        </Row>
        {showPush && <PushCheckSheet onClose={() => setShowPush(false)} />}

        <button onClick={() => navigate({ to: "/settings/privacy" })} className="w-full text-left">
          <Row icon="🔒" label={t("privacy")}>
            <span className="text-muted-foreground text-sm">Last seen, blocked, app lock ›</span>
          </Row>
        </button>

        <button onClick={() => navigate({ to: "/settings/security" })} className="w-full text-left">
          <Row icon="🛡️" label="Security">
            <span className="text-muted-foreground text-sm">Two-step, encryption, sessions ›</span>
          </Row>
        </button>

        <Row icon="❓" label={t("help")}>
          <span className="text-muted-foreground text-sm">›</span>
        </Row>
      </section>

      <div className="px-4 mt-8">
        <button
          onClick={() => void logout()}
          className="w-full py-3 rounded-full border border-destructive text-destructive font-semibold text-sm hover:bg-destructive/5"
        >
          {t("logout")}
        </button>
        <p className="text-center text-xs text-muted-foreground mt-6">{t("appName")} · v1.0</p>
      </div>
    </div>
  );
}

function Row({ icon, label, children }: { icon: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-4 py-3 border-b border-border/60">
      <IconBadge icon={icon} className="mt-0.5" />
      <div className="flex-1 min-w-0">
        <div className="text-xs text-muted-foreground uppercase tracking-wide font-semibold">{label}</div>
        <div className="mt-1">{children}</div>
      </div>
    </div>
  );
}

function Switch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      onClick={() => onChange(!checked)}
      className="relative w-12 h-6 rounded-full transition-colors"
      style={{ background: checked ? "var(--color-primary)" : "var(--color-border)" }}
      role="switch"
      aria-checked={checked}
    >
      <span
        className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform"
        style={{ transform: checked ? "translateX(24px)" : "translateX(0)" }}
      />
    </button>
  );
}
