/** Pull "lat,lng" out of coordinates text or a Google Maps URL. Returns null if none found. */
export function parseCoords(input: string): { lat: number; lng: number } | null {
  const t = decodeURIComponent(input.trim().replace(/\+/g, " "));
  const ok = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lng: b } : null;
  const pats: RegExp[] = [
    /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/,        // "26.91, 75.78"
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,                              // place data
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,                                  // map center
    /[?&](?:q|ll|query|destination|center)=(-?\d+(?:\.\d+)?)[, ]+(-?\d+(?:\.\d+)?)/,
  ];
  for (const re of pats) {
    const m = t.match(re);
    if (m) { const r = ok(Number(m[1]), Number(m[2])); if (r) return r; }
  }
  return null;
}

export const isShortMapsLink = (s: string) => /^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(s.trim());
