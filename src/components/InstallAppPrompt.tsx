import { useEffect, useState } from "react";
import { Download, MoreVertical, Plus, Share, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";

const DISMISS_KEY = "chatbharat_install_dismissed";
const OPEN_INSTALL_EVENT = "chatbharat:install";

type InstallChoice = { outcome: "accepted" | "dismissed"; platform: string };
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<InstallChoice>;
};

function isStandaloneDisplay() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function InstallAppPrompt() {
  const { lang } = useI18n();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    const displayMode = window.matchMedia("(display-mode: standalone)");
    setIsIos(/iphone|ipad|ipod/i.test(navigator.userAgent));

    const updateInstalledState = () => {
      const standalone = isStandaloneDisplay();
      setInstalled(standalone);
      if (standalone) {
        setVisible(false);
        setGuideOpen(false);
      }
      return standalone;
    };

    const standalone = updateInstalledState();
    const wasDismissed = localStorage.getItem(DISMISS_KEY) === "1";
    if (!standalone && !wasDismissed) setVisible(true);

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      if (isStandaloneDisplay() || localStorage.getItem(DISMISS_KEY) === "1") return;
      setDeferredPrompt(event as BeforeInstallPromptEvent);
      setVisible(true);
    };
    const onAppInstalled = () => {
      localStorage.removeItem(DISMISS_KEY);
      setDeferredPrompt(null);
      setInstalled(true);
      setVisible(false);
      setGuideOpen(false);
    };
    const onOpenInstall = () => {
      if (isStandaloneDisplay()) return;
      localStorage.removeItem(DISMISS_KEY);
      setVisible(true);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    window.addEventListener(OPEN_INSTALL_EVENT, onOpenInstall);
    displayMode.addEventListener("change", updateInstalledState);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
      window.removeEventListener(OPEN_INSTALL_EVENT, onOpenInstall);
      displayMode.removeEventListener("change", updateInstalledState);
    };
  }, []);

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, "1");
    setVisible(false);
    setGuideOpen(false);
  };

  const install = async () => {
    if (!deferredPrompt) {
      setGuideOpen(true);
      return;
    }

    const promptEvent = deferredPrompt;
    setDeferredPrompt(null);
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    setVisible(false);
    if (choice.outcome === "accepted") setInstalled(true);
  };

  if (installed || !visible) return null;

  const steps = isIos
    ? lang === "hi"
      ? ["Safari में Share बटन दबाएँ।", "Add to Home Screen चुनें।", "ऊपर Add दबाएँ।"]
      : ["Tap the Share button in Safari.", "Choose Add to Home Screen.", "Tap Add to finish."]
    : lang === "hi"
      ? ["ब्राउज़र का मेन्यू खोलें।", "Install app या Add to Home screen चुनें।", "Install या Add दबाकर पक्का करें।"]
      : ["Open your browser menu.", "Choose Install app or Add to Home screen.", "Confirm with Install or Add."];

  return (
    <>
      <aside
        aria-label={lang === "hi" ? "ChatBharat इंस्टॉल करें" : "Install ChatBharat"}
        className="fixed bottom-20 left-1/2 z-40 w-[calc(100%-2rem)] max-w-[26rem] -translate-x-1/2 rounded-2xl border border-border bg-card p-3 text-card-foreground shadow-xl anim-slide-up"
      >
        <div className="flex items-center gap-2.5">
          <img
            src="/icons/icon-192.png"
            alt=""
            width="44"
            height="44"
            className="h-11 w-11 shrink-0 rounded-xl"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">
              {lang === "hi" ? "ChatBharat इंस्टॉल करें" : "Install ChatBharat"}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {lang === "hi" ? "होम स्क्रीन से तुरंत खोलें" : "Quick access from your home screen"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void install()}
            className="flex shrink-0 items-center gap-1 rounded-full bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground press"
          >
            <Download size={16} />
            {lang === "hi" ? "इंस्टॉल" : "Install"}
          </button>
          <button
            type="button"
            onClick={dismiss}
            aria-label={lang === "hi" ? "इंस्टॉल बैनर बंद करें" : "Dismiss install banner"}
            className="shrink-0 rounded-full p-1 text-muted-foreground hover:bg-muted press"
          >
            <X size={18} />
          </button>
        </div>
      </aside>

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/30 p-4 anim-fade"
          role="presentation"
          onClick={() => setGuideOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-guide-title"
            className="w-full max-w-[26rem] rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-xl anim-sheet"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="rounded-full bg-primary/10 p-2 text-primary">
                {isIos ? <Share size={22} /> : <Download size={22} />}
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="install-guide-title" className="text-lg font-semibold">
                  {lang === "hi" ? "होम स्क्रीन पर जोड़ें" : "Add to your home screen"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {lang === "hi"
                    ? "इस ब्राउज़र में ChatBharat को इस तरह इंस्टॉल करें:"
                    : "Install ChatBharat from this browser in a few steps:"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label={lang === "hi" ? "निर्देश बंद करें" : "Close installation guide"}
                className="rounded-full p-1.5 text-muted-foreground hover:bg-muted press"
              >
                <X size={20} />
              </button>
            </div>

            <ol className="mt-5 space-y-4">
              {steps.map((step, index) => (
                <li key={step} className="flex items-center gap-3 text-sm">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted font-semibold">
                    {index + 1}
                  </span>
                  <span className="flex items-center gap-1.5">
                    {step}
                    {isIos && index === 0 && <Share size={16} className="text-primary" />}
                    {!isIos && index === 0 && <MoreVertical size={16} className="text-primary" />}
                    {isIos && index === 2 && <Plus size={16} className="text-primary" />}
                  </span>
                </li>
              ))}
            </ol>

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="mt-6 w-full rounded-full bg-primary py-2.5 text-sm font-semibold text-primary-foreground press"
            >
              {lang === "hi" ? "समझ गया" : "Got it"}
            </button>
          </section>
        </div>
      )}
    </>
  );
}
