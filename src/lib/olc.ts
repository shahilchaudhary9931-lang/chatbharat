// Minimal Open Location Code (Google "Plus Code") support: decode full codes, recover short codes.
const ALPHA = "23456789CFGHJMPQRVWX";
const RES = [20, 1, 0.05, 0.0025, 0.000125];
const CODE_RE = /(?:^|[^A-Z0-9+])([23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,7})(?![A-Z0-9])/i;

export function findPlusCode(text: string): { code: string; rest: string } | null {
  const m = CODE_RE.exec(text.toUpperCase().replace(/\s+/g, " "));
  if (!m) return null;
  const idx = text.toUpperCase().indexOf(m[1]);
  const rest = text.slice(idx + m[1].length).replace(/^[\s,;:-]+/, "").trim();
  return { code: m[1].toUpperCase(), rest };
}

export const isShortCode = (code: string) => code.indexOf("+") < 8;

export function encodeOlc(lat: number, lng: number): string {
  let la = Math.min(Math.max(lat, -90), 90 - 1e-9) + 90, lo = (((lng + 180) % 360) + 360) % 360;
  let out = "";
  for (let i = 0; i < 5; i++) {
    const r = RES[i];
    const a = Math.min(19, Math.floor(la / r)), b = Math.min(19, Math.floor(lo / r));
    out += ALPHA[a] + ALPHA[b];
    la -= a * r; lo -= b * r;
    if (i === 3) out += "+";
  }
  return out;
}

/** Decodes a FULL code (8+ digits before/after the plus) to the centre of its cell. */
export function decodeOlc(code: string): { lat: number; lng: number } | null {
  const c = code.toUpperCase().replace("+", "");
  if (c.length < 8 || c.length % 2 === 1 && c.length < 11) { if (c.length < 8) return null; }
  let lat = -90, lng = -180, res = 20;
  const pairs = Math.min(5, Math.floor(c.length / 2));
  for (let i = 0; i < pairs; i++) {
    const a = ALPHA.indexOf(c[2 * i]), b = ALPHA.indexOf(c[2 * i + 1]);
    if (a < 0 || b < 0) return null;
    res = RES[i];
    lat += a * res; lng += b * res;
  }
  return { lat: lat + res / 2, lng: lng + res / 2 };
}

/** Short code (e.g. "MX44+FF5") + a reference point near it -> full position. */
export function recoverOlc(short: string, refLat: number, refLng: number): { lat: number; lng: number } | null {
  const c = short.toUpperCase();
  const plus = c.indexOf("+");
  if (plus < 0 || plus >= 8) return null;
  const pad = 8 - plus;
  const prefix = encodeOlc(refLat, refLng).replace("+", "").slice(0, pad);
  const full = prefix + c.replace("+", "");
  const withPlus = full.slice(0, 8) + "+" + full.slice(8);
  const d = decodeOlc(withPlus);
  if (!d) return null;
  const area = Math.pow(20, 2 - pad / 2), half = area / 2;
  let { lat, lng } = d;
  if (refLat + half < lat && lat - area >= -90) lat -= area;
  else if (refLat - half > lat && lat + area <= 90) lat += area;
  if (refLng + half < lng) lng -= area;
  else if (refLng - half > lng) lng += area;
  return { lat, lng };
}
