import { decodeOlc, findPlusCode, isShortCode } from "@/lib/olc";

/** Pull "lat,lng" out of coordinates text or a Google Maps URL. Returns null if none found. */
export function parseCoords(input: string): { lat: number; lng: number } | null {
  let t = input.trim().replace(/\+/g, " ");
  try { t = decodeURIComponent(t); } catch { t = t.replace(/%2C/gi, ","); }
  const ok = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lng: b } : null;
  // full Plus Code (e.g. 7MXX4FF5+8G); short ones need a reference place and are resolved elsewhere
  const pc = findPlusCode(t);
  if (pc && !isShortCode(pc.code)) { const d = decodeOlc(pc.code); if (d && ok(d.lat, d.lng)) return d; }
  // DMS / hemisphere formats Google Maps shows: 26°54'44.6"N 75°47'14.3"E  or  26.9124° N, 75.7873° E
  const dms = t.match(/(\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:\.\d+)?)\s*["″]?\s*([NS])[\s,]*(\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:\.\d+)?)\s*["″]?\s*([EW])/i);
  if (dms) {
    const a = (Number(dms[1]) + Number(dms[2]) / 60 + Number(dms[3]) / 3600) * (/s/i.test(dms[4]) ? -1 : 1);
    const b = (Number(dms[5]) + Number(dms[6]) / 60 + Number(dms[7]) / 3600) * (/w/i.test(dms[8]) ? -1 : 1);
    const r = ok(a, b); if (r) return r;
  }
  const hem = t.match(/(\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])[\s,]+(\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])/i);
  if (hem) {
    const r = ok(Number(hem[1]) * (/s/i.test(hem[2]) ? -1 : 1), Number(hem[3]) * (/w/i.test(hem[4]) ? -1 : 1));
    if (r) return r;
  }
  const pats: RegExp[] = [
    /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/,        // "26.91, 75.78"
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,                              // place data
    /[?&](?:q|ll|query|destination|center|daddr|sll)=(-?\d+(?:\.\d+)?)[, ]+(-?\d+(?:\.\d+)?)/,
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,                                  // map center
  ];
  // "@lat,lng" is only the map VIEW centre (usually the user's own current location) — accept it
  // only for place/search pages, never for a bare google.com/maps/@... view.
  const viewOk = /\/maps\/(place|search)\//.test(t);
  for (const re of pats) {
    const m = t.match(re);
    if (!m) continue;
    if (re.source.startsWith("@") && !viewOk) continue;
    const r = ok(Number(m[1]), Number(m[2])); if (r) return r;
  }
  return null;
}

export const isShortMapsLink = (s: string) => /^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.|maps\.)?google\.[a-z.]+\/maps)/i.test(s.trim());
