import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Menu, Paperclip, Plus, Send, Trash2, X } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { kothrixAiReply } from "@/lib/ai.functions";
import { addAiMessage, createAiChat, deleteAiChat, fetchAiMessages, listAiChats, type AiChat, type AiMsg } from "@/lib/kothrix-ai";
import { Markdown } from "@/components/ai/Markdown";
import { copyText } from "@/lib/copy";
import { AiStreamError, streamAiReply } from "@/lib/ai-stream";
import { AI_IMAGE_MARK, AI_PIC_MARK, buildAiFile, parseAiFile, parseAiImage, parseAiPic } from "@/lib/ai-shared";
import { AttachError, askAboutPhoto, preparePhoto, readTextFile, uploadPhoto } from "@/lib/ai-attach";
import { isImageRequest } from "@/lib/ai-intent";
import { downloadImage, requestImage, signedImageUrl } from "@/lib/ai-image";

const MAX_INPUT = 4000;

const STR = {
  en: {
    title: "kothrix AI", history: "Chats", newChat: "New chat", ask: "Ask anything…", send: "Send",
    hello: "Hi, I'm kothrix AI", sub: "Ask me in Hindi, Hinglish, English or any language.",
    thinking: "Thinking…", looking: "Looking at your photo…", attach: "Attach a photo or file", fileQ: "Summarize this file.", photoQ: "Describe this image.", cut: "(shortened)", drawing: "Creating your image…", download: "Download", imgFail: "Image not available", retry: "Try again", copy: "Copy", copied: "Copied", empty: "No chats yet",
    note: "AI can make mistakes. These chats are not end-to-end encrypted.", del: "Delete", sure: "Sure?",
    prompts: ["Write a short email in Hindi", "Explain end-to-end encryption simply", "Mujhe ek chhoti kahani sunao", "Draw a cozy mountain village at sunset"],
  },
  hi: {
    title: "kothrix AI", history: "चैट्स", newChat: "नई चैट", ask: "कुछ भी पूछें…", send: "भेजें",
    hello: "नमस्ते, मैं kothrix AI हूँ", sub: "हिंदी, हिंग्लिश, English या किसी भी भाषा में पूछें।",
    thinking: "सोच रहा हूँ…", looking: "फोटो देख रहा हूँ…", attach: "फोटो या फ़ाइल जोड़ें", fileQ: "इस फ़ाइल का सार बताओ।", photoQ: "इस इमेज के बारे में बताओ।", cut: "(छोटा किया गया)", drawing: "इमेज बना रहा हूँ…", download: "डाउनलोड", imgFail: "इमेज उपलब्ध नहीं", retry: "दोबारा कोशिश करें", copy: "कॉपी", copied: "कॉपी हो गया", empty: "अभी कोई चैट नहीं",
    note: "AI गलती कर सकता है। ये चैट्स end-to-end encrypted नहीं हैं।", del: "हटाएँ", sure: "पक्का?",
    prompts: ["हिंदी में एक छोटा ईमेल लिखो", "end-to-end encryption आसान भाषा में समझाओ", "मुझे एक छोटी कहानी सुनाओ", "सूर्यास्त के समय पहाड़ी गाँव की इमेज बनाओ"],
  },
} as const;

type Typing = { id: string; tokens: string[]; n: number };
type Failure = { text: string; chatId: string; history: AiMsg[]; image?: string; look?: { path: string; question: string } };
type Attach = { kind: "image"; blob: Blob; preview: string; name: string } | { kind: "file"; name: string; text: string; truncated: boolean };

/** What the text model sees: picture answers are replaced by a short note */
const toPayload = (history: AiMsg[]) =>
  history.slice(-12).map((m) => {
    const img = m.role === "assistant" ? parseAiImage(m.content) : null;
    if (img) return { role: m.role, content: `[An image was generated for: ${img.caption || "the user's request"}]` };
    const pic = m.role === "user" ? parseAiPic(m.content) : null;
    if (pic) return { role: m.role, content: `[The user shared a photo.] ${pic.question}`.trim() };
    const file = m.role === "user" ? parseAiFile(m.content) : null;
    if (file) return { role: m.role, content: `The user attached a file named "${file.name}":\n\`\`\`\n${file.text}\n\`\`\`\n${file.question}` };
    return { role: m.role, content: m.content };
  });

function AiImage({ path, caption, labels }: { path: string; caption: string; labels: { download: string; imgFail: string } }) {
  const [url, setUrl] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let live = true;
    signedImageUrl(path).then((u) => { if (live) setUrl(u); }).catch(() => { if (live) setBad(true); });
    return () => { live = false; };
  }, [path]);
  return (
    <div className="max-w-xs">
      <div className="aspect-square w-full overflow-hidden rounded-2xl bg-muted grid place-items-center">
        {url ? <img src={url} alt={caption || "AI image"} className="h-full w-full object-cover" onError={() => setBad(true)} /> : <span className="text-xs text-muted-foreground">{bad ? labels.imgFail : "…"}</span>}
      </div>
      {caption && <div dir="auto" className="mt-1 text-xs text-muted-foreground line-clamp-2">{caption}</div>}
      {url && !bad && <button onClick={() => void downloadImage(url).catch(() => {})} className="mt-1 text-xs font-semibold text-primary press">{labels.download}</button>}
    </div>
  );
}

function AiPicThumb({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    signedImageUrl(path).then((u) => { if (live) setUrl(u); }).catch(() => {});
    return () => { live = false; };
  }, [path]);
  return <div className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-black/10">{url && <img src={url} alt="" className="h-full w-full object-cover" />}</div>;
}

export function KothrixAI({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const { lang } = useI18n();
  const s = lang === "hi" ? STR.hi : STR.en;
  const ask = useServerFn(kothrixAiReply);

  const [mounted, setMounted] = useState(false);
  const [chats, setChats] = useState<AiChat[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<AiMsg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [typing, setTyping] = useState<Typing | null>(null);
  const [streamText, setStreamText] = useState<string | null>(null); // answer being received right now
  const [imageBusy, setImageBusy] = useState(false);
  const [lookBusy, setLookBusy] = useState(false);
  const [attach, setAttach] = useState<Attach | null>(null);
  const [attachErr, setAttachErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    let live = true;
    listAiChats().then((l) => { if (live) setChats(l); }).catch((e: Error) => { if (live) setLoadErr(e.message); });
    return () => { live = false; };
  }, []);

  // keep the newest message in view
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, typing?.n, sending, failure, streamText]);

  // word-by-word reveal of the newest answer
  useEffect(() => {
    if (!typing) return;
    if (typing.n >= typing.tokens.length) { setTyping(null); return; }
    const step = Math.max(4, Math.ceil(typing.tokens.length / 70));
    const t = window.setTimeout(() => setTyping((c) => (c ? { ...c, n: c.n + step } : c)), 30);
    return () => window.clearTimeout(t);
  }, [typing]);

  const runAi = useCallback(async (chatId: string, history: AiMsg[]) => {
    if (!user) return;
    setSending(true);
    setFailure(null);
    setStreamText(null);
    try {
      const payload = toPayload(history);
      let reply = "";
      let streamed = false;
      try {
        // words appear while the AI is still writing; if streaming isn't available, the normal request is used
        reply = await streamAiReply(payload, (t) => setStreamText(t));
        streamed = true;
      } catch (e) {
        if (e instanceof AiStreamError && e.fatal) throw e;
        setStreamText(null);
        reply = (await ask({ data: { messages: payload } })).reply;
      }
      const am = await addAiMessage(chatId, user.id, "assistant", reply);
      setStreamText(null);
      setMsgs((l) => [...l, am]);
      setChats((l) => {
        const c = l.find((x) => x.id === chatId);
        return c ? [{ ...c, updated_at: new Date().toISOString() }, ...l.filter((x) => x.id !== chatId)] : l;
      });
      const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (!streamed && !reduce) setTyping({ id: am.id, tokens: am.content.split(/(\s+)/), n: 0 });
    } catch (e) {
      setStreamText(null);
      setFailure({ text: (e as Error).message || "Something went wrong", chatId, history });
    } finally {
      setSending(false);
    }
  }, [ask, user]);

  const runImage = useCallback(async (chatId: string, history: AiMsg[], text: string) => {
    if (!user) return;
    setSending(true);
    setImageBusy(true);
    setFailure(null);
    try {
      const { path } = await requestImage(text);
      const caption = text.replace(/^\s*\/(?:image|img|imagine|draw)\b\s*/i, "").replace(/\s+/g, " ").slice(0, 200);
      const am = await addAiMessage(chatId, user.id, "assistant", `${AI_IMAGE_MARK}${path}|${caption}`);
      setMsgs((l) => [...l, am]);
    } catch (e) {
      setFailure({ text: (e as Error).message || "Something went wrong", chatId, history, image: text });
    } finally {
      setImageBusy(false);
      setSending(false);
    }
  }, [user]);

  const runVision = useCallback(async (chatId: string, history: AiMsg[], path: string, question: string) => {
    if (!user) return;
    setSending(true);
    setLookBusy(true);
    setFailure(null);
    try {
      const reply = await askAboutPhoto(path, question, toPayload(history.slice(0, -1)).slice(-6));
      const am = await addAiMessage(chatId, user.id, "assistant", reply);
      setMsgs((l) => [...l, am]);
      const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (!reduce) setTyping({ id: am.id, tokens: am.content.split(/(\s+)/), n: 0 });
    } catch (e) {
      setFailure({ text: (e as Error).message || "Something went wrong", chatId, history, look: { path, question } });
    } finally {
      setLookBusy(false);
      setSending(false);
    }
  }, [user]);

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setAttachErr("");
    try {
      if (file.type.startsWith("image/")) {
        const blob = await preparePhoto(file);
        setAttach({ kind: "image", blob, preview: URL.createObjectURL(blob), name: file.name });
      } else {
        const { text, truncated } = await readTextFile(file);
        setAttach({ kind: "file", name: file.name, text, truncated });
      }
    } catch (e) {
      setAttachErr(e instanceof AttachError ? e.message : "Couldn't open this file.");
    }
  };

  const send = async (override?: string) => {
    const typed = (override ?? input).trim().slice(0, MAX_INPUT);
    const att = override ? null : attach;
    if ((!typed && !att) || sending || !user) return;
    setInput("");
    setAttach(null);
    setAttachErr("");
    if (taRef.current) taRef.current.style.height = "auto";
    setFailure(null);
    setTyping(null);
    setSending(true);
    try {
      let chatId = activeId;
      if (!chatId) {
        const c = await createAiChat(user.id, typed || att?.name || "New chat");
        chatId = c.id;
        setActiveId(c.id);
        setChats((l) => [c, ...l]);
      }
      let content = typed;
      let picPath = "";
      let picQ = "";
      if (att?.kind === "file") {
        content = buildAiFile(att.name, att.text, (typed || s.fileQ).slice(0, 1500));
      } else if (att?.kind === "image") {
        picPath = await uploadPhoto(user.id, att.blob);
        picQ = typed.slice(0, 1500);
        content = `${AI_PIC_MARK}${picPath}|${picQ}`;
      }
      // a photo shared in the last few messages: follow-up questions go to the model that can see it
      const recentPic = !att
        ? msgs.slice(-4).reverse().map((m) => (m.role === "user" ? parseAiPic(m.content)?.path : undefined)).find(Boolean) ?? ""
        : "";
      const um = await addAiMessage(chatId, user.id, "user", content);
      const history = [...msgs, um];
      setMsgs(history);
      if (picPath) await runVision(chatId, history, picPath, picQ || s.photoQ);
      else if (!att && isImageRequest(typed)) await runImage(chatId, history, typed);
      else if (!att && recentPic) await runVision(chatId, history, recentPic, typed); // follow-up about a photo shared a moment ago
      else await runAi(chatId, history);
    } catch (e) {
      setSending(false);
      setInput(typed);
      if (att) setAttach(att);
      setFailure({ text: (e as Error).message || "Something went wrong", chatId: activeId ?? "", history: msgs });
    }
  };

  const openChat = async (id: string) => {
    setDrawer(false);
    if (id === activeId) return;
    setActiveId(id); setMsgs([]); setTyping(null); setFailure(null);
    try { setMsgs(await fetchAiMessages(id)); } catch (e) { setLoadErr((e as Error).message); }
  };

  const newChat = () => {
    setDrawer(false); setActiveId(null); setMsgs([]); setTyping(null); setFailure(null); setInput("");
  };

  const removeChat = async (id: string) => {
    if (confirmDel !== id) { setConfirmDel(id); return; }
    setConfirmDel(null);
    try {
      await deleteAiChat(id);
      setChats((l) => l.filter((c) => c.id !== id));
      if (id === activeId) newChat();
    } catch (e) { setLoadErr((e as Error).message); }
  };

  const copyMsg = async (m: AiMsg) => {
    if (await copyText(m.content)) {
      setCopiedId(m.id);
      window.setTimeout(() => setCopiedId((c) => (c === m.id ? null : c)), 1500);
    }
  };

  if (!mounted) return null;
  const active = chats.find((c) => c.id === activeId);

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-background flex flex-col anim-fade" role="dialog" aria-label={s.title}>
      {/* header */}
      <div className="flex items-center gap-1 px-2 py-2 border-b border-border">
        <button onClick={onClose} className="p-2 rounded-full hover:bg-muted press" aria-label="back"><ArrowLeft size={20} aria-hidden /></button>
        <img src="/icons/icon-192.png" alt="" className="w-8 h-8 rounded-full mr-1" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold truncate leading-tight">{active?.title ?? s.title}</div>
          <div className="text-[11px] text-muted-foreground leading-tight">kothrix AI</div>
        </div>
        <button onClick={newChat} className="p-2 rounded-full hover:bg-muted press" aria-label={s.newChat}><Plus size={20} aria-hidden /></button>
        <button onClick={() => setDrawer(true)} className="p-2 rounded-full hover:bg-muted press" aria-label={s.history}><Menu size={20} aria-hidden /></button>
      </div>

      {/* messages */}
      <div ref={listRef} className="flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-2xl px-4 py-5 space-y-5">
          {msgs.length === 0 && !sending && (
            <div className="flex flex-col items-center text-center pt-10">
              <div className="rounded-full p-1" style={{ boxShadow: "0 0 40px color-mix(in oklab, var(--color-primary) 35%, transparent)" }}>
                <img src="/icons/icon-192.png" alt="" className="w-20 h-20 rounded-full" />
              </div>
              <h2 className="mt-4 text-xl font-bold tracking-tight">{s.hello}</h2>
              <p className="mt-1 text-sm text-muted-foreground max-w-xs">{s.sub}</p>
              <div className="mt-6 grid w-full grid-cols-1 sm:grid-cols-2 gap-2">
                {s.prompts.map((p) => (
                  <button key={p} onClick={() => void send(p)} className="rounded-2xl border border-border bg-card px-4 py-3 text-left text-sm press hover:border-primary/60 transition-colors">
                    {p}
                  </button>
                ))}
              </div>
            </div>
          )}

          {msgs.map((m) => {
            const pic = m.role === "user" ? parseAiPic(m.content) : null;
            if (pic) {
              return (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary text-primary-foreground p-1.5">
                    <div className="w-52 max-w-full"><AiPicThumb path={pic.path} /></div>
                    {pic.question && <div dir="auto" className="px-2.5 py-1.5 text-[15px] leading-relaxed whitespace-pre-wrap break-words">{pic.question}</div>}
                  </div>
                </div>
              );
            }
            const file = m.role === "user" ? parseAiFile(m.content) : null;
            if (file) {
              return (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary text-primary-foreground px-3.5 py-2.5">
                    <div className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-black/10 px-2 py-1 text-xs font-semibold">
                      <Paperclip size={13} aria-hidden /><span className="truncate">{file.name}</span>
                    </div>
                    <div dir="auto" className="mt-1.5 text-[15px] leading-relaxed whitespace-pre-wrap break-words">{file.question}</div>
                  </div>
                </div>
              );
            }
            const img = m.role === "assistant" ? parseAiImage(m.content) : null;
            if (img) {
              return (
                <div key={m.id} className="flex gap-2.5">
                  <img src="/icons/icon-192.png" alt="" className="w-7 h-7 rounded-full mt-0.5 shrink-0" />
                  <AiImage path={img.path} caption={img.caption} labels={s} />
                </div>
              );
            }
            const isTyping = typing?.id === m.id;
            const shown = isTyping ? typing!.tokens.slice(0, typing!.n).join("") : m.content;
            return m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <div dir="auto" className="max-w-[85%] rounded-2xl rounded-br-md bg-primary text-primary-foreground px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap break-words">{m.content}</div>
              </div>
            ) : (
              <div key={m.id} className="flex gap-2.5">
                <img src="/icons/icon-192.png" alt="" className="w-7 h-7 rounded-full mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div dir="auto"><Markdown text={shown} />{isTyping && <span className="inline-block w-2 h-4 ml-0.5 align-middle bg-primary animate-pulse" aria-hidden />}</div>
                  {!isTyping && (
                    <button onClick={() => void copyMsg(m)} className="mt-1 text-xs text-muted-foreground press">{copiedId === m.id ? s.copied : s.copy}</button>
                  )}
                </div>
              </div>
            );
          })}

          {streamText && (
            <div className="flex gap-2.5">
              <img src="/icons/icon-192.png" alt="" className="w-7 h-7 rounded-full mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1" dir="auto">
                <Markdown text={streamText} />
                <span className="inline-block w-2 h-4 ml-0.5 align-middle bg-primary animate-pulse" aria-hidden />
              </div>
            </div>
          )}

          {sending && !streamText && (
            <div className="flex gap-2.5 items-center text-sm text-muted-foreground">
              <img src="/icons/icon-192.png" alt="" className="w-7 h-7 rounded-full shrink-0" />
              <span className="inline-flex items-center gap-1" role="status">
                {imageBusy ? s.drawing : lookBusy ? s.looking : s.thinking}
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-primary animate-pulse" aria-hidden />
              </span>
            </div>
          )}

          {failure && (
            <div className="rounded-2xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm" role="alert">
              <div className="text-destructive">{failure.text}</div>
              {failure.chatId && (
                <button onClick={() => void (failure.look ? runVision(failure.chatId, failure.history, failure.look.path, failure.look.question || s.photoQ) : failure.image ? runImage(failure.chatId, failure.history, failure.image) : runAi(failure.chatId, failure.history))} disabled={sending} className="mt-2 rounded-full border border-destructive/50 px-3 py-1 text-xs font-semibold text-destructive press disabled:opacity-50">{s.retry}</button>
              )}
            </div>
          )}
          {loadErr && <div className="text-center text-xs text-destructive">{loadErr}</div>}
        </div>
      </div>

      {/* composer */}
      <div className="border-t border-border bg-background px-3 pt-2 pb-2">
        {(attach || attachErr) && (
          <div className="mx-auto mb-2 flex w-full max-w-2xl items-center gap-2">
            {attach?.kind === "image" && <img src={attach.preview} alt="" className="h-14 w-14 rounded-xl object-cover" />}
            {attach?.kind === "file" && (
              <div className="inline-flex min-w-0 max-w-[75%] items-center gap-1.5 rounded-xl bg-muted px-3 py-2 text-xs font-semibold">
                <Paperclip size={14} aria-hidden /><span className="truncate">{attach.name}</span>{attach.truncated && <span className="shrink-0 font-normal text-muted-foreground">{s.cut}</span>}
              </div>
            )}
            {attach && <button onClick={() => setAttach(null)} className="grid h-7 w-7 place-items-center rounded-full bg-muted press" aria-label="remove"><X size={14} aria-hidden /></button>}
            {attachErr && <span className="text-xs text-destructive" role="alert">{attachErr}</span>}
          </div>
        )}
        <div className="mx-auto flex w-full max-w-2xl items-end gap-2">
          <input
            ref={fileRef}
            type="file"
            hidden
            accept="image/*,text/*,.txt,.md,.csv,.tsv,.json,.log,.xml,.html,.css,.js,.jsx,.ts,.tsx,.py,.java,.kt,.c,.cpp,.cs,.go,.rs,.rb,.php,.sql,.yaml,.yml,.toml,.ini,.sh"
            onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ""; }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={sending}
            aria-label={s.attach}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-muted text-foreground press disabled:opacity-40"
          >
            <Paperclip size={19} aria-hidden />
          </button>
          <textarea
            ref={taRef}
            value={input}
            rows={1}
            maxLength={MAX_INPUT}
            dir="auto"
            placeholder={s.ask}
            aria-label={s.ask}
            onChange={(e) => {
              setInput(e.target.value);
              e.currentTarget.style.height = "auto";
              e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 140)}px`;
            }}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }}
            className="flex-1 resize-none rounded-2xl bg-muted px-4 py-2.5 text-[15px] outline-none focus:ring-2 focus:ring-primary"
          />
          <button
            onClick={() => void send()}
            disabled={sending || (!input.trim() && !attach)}
            aria-label={s.send}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground press disabled:opacity-40"
          >
            <Send size={19} aria-hidden />
          </button>
        </div>
        <p className="mx-auto mt-1.5 max-w-2xl text-center text-[10.5px] text-muted-foreground">{s.note}</p>
      </div>

      {/* history drawer */}
      {drawer && (
        <>
          <div className="absolute inset-0 z-10 bg-black/50 anim-fade" onClick={() => setDrawer(false)} aria-hidden />
          <aside className="absolute left-0 top-0 bottom-0 z-20 flex w-72 max-w-[85%] flex-col bg-background border-r border-border shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <div className="font-semibold">{s.history}</div>
              <button onClick={() => setDrawer(false)} className="p-1.5 rounded-full hover:bg-muted press" aria-label="close"><X size={18} aria-hidden /></button>
            </div>
            <button onClick={newChat} className="m-3 flex items-center justify-center gap-2 rounded-full bg-primary py-2.5 text-sm font-semibold text-primary-foreground press">
              <Plus size={16} aria-hidden /> {s.newChat}
            </button>
            <div className="flex-1 overflow-y-auto px-2 pb-3">
              {chats.length === 0 && <div className="px-3 py-6 text-center text-sm text-muted-foreground">{s.empty}</div>}
              {chats.map((c) => (
                <div key={c.id} className={`flex items-center gap-1 rounded-xl px-1 ${c.id === activeId ? "bg-primary/10" : "hover:bg-muted/60"}`}>
                  <button onClick={() => void openChat(c.id)} className="min-w-0 flex-1 truncate px-2 py-2.5 text-left text-sm">{c.title}</button>
                  <button
                    onClick={() => void removeChat(c.id)}
                    className={`shrink-0 rounded-full p-2 press ${confirmDel === c.id ? "bg-destructive text-white text-xs font-semibold px-2.5" : "text-muted-foreground"}`}
                    aria-label={s.del}
                  >
                    {confirmDel === c.id ? s.sure : <Trash2 size={15} aria-hidden />}
                  </button>
                </div>
              ))}
            </div>
          </aside>
        </>
      )}
    </div>,
    document.body,
  );
}
