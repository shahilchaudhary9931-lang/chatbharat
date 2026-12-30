/** Does this message ask for a picture to be made (not for text)? Works for English, Hinglish and Hindi. */
const IMG = "(?:image|images|photo|photos|pic|pics|picture|pictures|tasveer|tasvir|chitra|logo|poster|wallpaper|illustration|drawing|painting|artwork|portrait|इमेज|फोटो|फ़ोटो|तस्वीर|चित्र|लोगो|पोस्टर)";
const MAKE = "(?:bana|banao|banado|bana do|bana de|banaiye|bnao|bana dena|generate|create|make|draw|paint|design|बना|बनाओ|बनाइए|बनाएं|बना दो|बनादो)";

const patterns: RegExp[] = [
  /^\s*\/(?:image|img|imagine|draw)\b/i,
  new RegExp(`\\b${IMG}\\b.{0,40}?\\b${MAKE}`, "iu"),
  new RegExp(`\\b${MAKE}\\b.{0,40}?\\b${IMG}\\b`, "iu"),
  new RegExp(`${IMG}.{0,25}?${MAKE}`, "u"),
  new RegExp(`${MAKE}.{0,25}?${IMG}`, "u"),
  /\b(?:draw|paint|sketch)\s+(?:me\s+)?(?:a|an|the)\b/i,
  /\b(?:image|picture|photo|drawing)\s+of\b/i,
];

// questions *about* making images (tutorials, code) are not requests for one
const NOT_A_REQUEST = /\b(?:how\s+(?:to|do|can)|kaise|explain|samjha|tutorial|code|python|javascript|html|css|api|photoshop|canva|software|app)\b/i;

export function isImageRequest(text: string): boolean {
  const t = text.trim();
  if (t.length < 4 || t.length > 600) return false;
  if (/^\s*\/(?:image|img|imagine|draw)\b/i.test(t)) return true;
  if (NOT_A_REQUEST.test(t)) return false;
  return patterns.some((re) => re.test(t));
}
