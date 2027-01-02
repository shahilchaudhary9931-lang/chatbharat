// On-device safety checks. Runs on already-decrypted text; nothing here makes a network request.
import { extractLinks } from "@/components/Linkify";

/** Add your own words here: lowercase, whole words or short phrases, Hindi or Latin script. */
export const ABUSIVE_WORDS: string[] = [
  // English
  "fuck", "fucking", "fucker", "motherfucker", "bitch", "bastard", "asshole", "dickhead", "cunt", "slut", "whore",
  "kill yourself", "go die",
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

export interface SafetyVerdict { blockLinks: boolean; hide: boolean }

export function checkMessage(
  text: string,
  o: { fromMe: boolean; unknownSender: boolean; reportSpamLinks: boolean; detectAbusive: boolean },
): SafetyVerdict {
  if (o.fromMe) return { blockLinks: false, hide: false };
  return {
    blockLinks: o.reportSpamLinks && o.unknownSender && hasLink(text),
    hide: o.detectAbusive && isAbusive(text),
  };
}
