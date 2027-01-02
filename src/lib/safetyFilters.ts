// On-device safety checks. Runs on already-decrypted text; nothing here makes a network request.
import { extractLinks } from "@/components/Linkify";

/** Add your own words here: lowercase, whole words or short phrases, Hindi or Latin script. */
export const ABUSIVE_WORDS: string[] = [
  // English
  "fuck", "fucking", "fucker", "motherfucker", "bitch", "bastard", "asshole", "dickhead", "cunt", "slut", "whore",
  "kill yourself", "go die",
  // threats
  "i will kill you", "i'll kill you", "jaan se maar dunga", "jaan se maar doonga", "जान से मार दूंगा",
  // Hinglish
  "chutiya", "chutiye", "madarchod", "maderchod", "bhenchod", "behenchod", "bhosdike", "bhosdi", "bsdk",
  "gandu", "gaandu", "randi", "harami", "haramkhor", "kamina", "kamine",
  // Hindi
  "चूतिया", "चूतिये", "मादरचोद", "बहनचोद", "भेनचोद", "भोसडीके", "गांडू", "रंडी", "हरामी", "हरामखोर", "कमीना", "कमीने",
];

// "fuuuck" -> "fuck": squeeze any letter repeated 3 or more times
const squeeze = (s: string) => s.replace(/(\p{L})\1{2,}/gu, "$1");

function normalise(text: string): string {
  const words = squeeze(text.normalize("NFC").toLowerCase().replace(/[\u200b-\u200d\ufeff]/g, "")).match(/[\p{L}\p{M}\p{N}]+/gu);
  return ` ${(words ?? []).join(" ")} `;
}

const BLOCKED = ABUSIVE_WORDS.map(normalise);

/** Whole-word match only, so ordinary words that merely contain a bad one are not hidden. */
export function isAbusive(text: string): boolean {
  if (!text) return false;
  const clean = normalise(text);
  return BLOCKED.some((w) => clean.includes(w));
}

/** http://, https://, www. and bare domains: the same rules that make a link tappable in chat. */
export function hasLink(text: string): boolean {
  return !!text && extractLinks(text).length > 0;
}

export const detectAbusiveContent = isAbusive;

// Add to these lists as you see new tricks.
export const RISKY_TLDS = ["xyz", "tk", "top", "click", "ml", "ga", "cf", "gq", "zip", "mov"];
export const SHORTENERS = ["bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "ow.ly", "rb.gy", "shorturl.at", "buff.ly", "tiny.cc", "rebrand.ly"];

export interface ScannedLink { raw: string; href: string; reasons: string[] }

const hostOf = (url: string) => {
  try { return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "").replace(/\.$/, ""); }
  catch { return ""; }
};

/** Every link in a message, with the reasons it looks risky (empty = no known warning sign). */
export function scanMessageLinks(text: string): ScannedLink[] {
  if (!text) return [];
  // "[google.com](http://other.site)": the visible name differs from the real address
  const disguised = new Set<string>();
  for (const m of text.matchAll(/\[([^\]]{1,200})\]\(\s*((?:https?:\/\/|www\.)[^\s)]+)\s*\)/gi)) {
    const shown = m[1].match(/(?:[a-z0-9-]+\.)+[a-z]{2,}/i)?.[0];
    if (shown && hostOf(shown) !== hostOf(m[2])) disguised.add(hostOf(m[2]));
  }
  return extractLinks(text).map(({ raw, href }) => {
    const u = new URL(href);
    const host = hostOf(href);
    const reasons: string[] = [];
    if (RISKY_TLDS.includes(host.split(".").pop() ?? "")) reasons.push("High-risk domain ending");
    if (SHORTENERS.includes(host)) reasons.push("Shortened link hides the real site");
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) reasons.push("Number (IP) address instead of a name");
    if (u.username || u.password) reasons.push("Real site is the part after @");
    if (host.split(".").some((p) => p.startsWith("xn--"))) reasons.push("Look-alike letters in the name");
    if (disguised.has(host)) reasons.push("Shown name differs from the real address");
    return { raw, href, reasons };
  });
}

export interface SafetyVerdict { guardLinks: boolean; links: ScannedLink[]; suspicious: boolean; hide: boolean; harmful: boolean }

export function checkMessage(
  text: string,
  o: { fromMe: boolean; unknownSender: boolean; reportSpamLinks: boolean; detectAbusive: boolean },
): SafetyVerdict {
  const guard = !o.fromMe && o.unknownSender && o.reportSpamLinks;
  const links = guard ? scanMessageLinks(text) : [];
  const hide = !o.fromMe && o.detectAbusive && isAbusive(text);
  return {
    guardLinks: links.length > 0,
    links,
    suspicious: links.some((l) => l.reasons.length > 0),
    hide,
    harmful: hide && o.unknownSender,
  };
}
