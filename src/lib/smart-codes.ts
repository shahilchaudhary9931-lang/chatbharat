/** Finds OTP-style codes and invite/promo codes inside a chat message. */
const OTP_CUE = /\b(otp|code|verification|verify|passcode|pin|one[- ]?time|login|कोड|ओटीपी)\b/i;
const NAMED = /\b(?:promo(?:\s*code)?|coupon(?:\s*code)?|invite(?:\s*code)?|referral(?:\s*code)?|voucher|use\s+code|code)\s*(?:is|=|:|-|–)?\s*([A-Z0-9][A-Z0-9-]{3,15})\b/g;

export function findCodes(text: string): string[] {
  if (!text || text.length > 600) return [];
  const out: string[] = [];
  const push = (c: string) => { if (!out.includes(c)) out.push(c); };

  const t = text.trim();
  if (/^\d{4,8}$/.test(t)) push(t); // message is just a code
  else if (OTP_CUE.test(text)) {
    for (const m of text.matchAll(/(?<![\d.,:/-])(\d{4,8})(?![\d,:/-]|\.\d|\s?(?:rs|inr|₹|%))/gi)) push(m[1]);
  }
  for (const m of text.matchAll(NAMED)) {
    const c = m[1];
    // must look like a code (upper-case letters/digits), not an ordinary word typed in lower case
    if (c === c.toUpperCase() && /[A-Z0-9]/.test(c) && (/\d/.test(c) || c.length >= 5)) push(c);
  }
  return out.slice(0, 2);
}

export function firstUrl(text: string): string | null {
  const m = text.match(/\bhttps?:\/\/[^\s<>()]+/i);
  if (!m) return null;
  return m[0].replace(/[.,;:!?)\]]+$/, "");
}
