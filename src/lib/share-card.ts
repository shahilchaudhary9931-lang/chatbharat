// Draws the kothrix share card (name, styled QR with DP in the centre, footer) onto a canvas.
// Pure canvas code: works with a browser <canvas> and with @napi-rs/canvas (used for testing).
import { encodeQr } from "@/lib/qr";

export const CARD_W = 1080;
export const CARD_H = 1440;

export interface CardSpec {
  title: string; // name shown at the top
  handle: string; // "@username" or "Group"
  url: string; // what the QR opens
  footer: string; // "Scan to connect on kothrix"
  colorA: string; // theme colours, already dark enough to scan
  colorB: string;
  /** Loaded profile photo or the kothrix logo (any CanvasImageSource); null -> initial letter is drawn instead */
  logo: unknown | null;
  /** false -> no logo in the QR centre (the whole code is drawn); default true */
  showLogo?: boolean;
}

type Ctx = CanvasRenderingContext2D;

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fitText(ctx: Ctx, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return t + "…";
}

/** Rounded-corner path with an individual radius per corner. */
function cornerPath(ctx: Ctx, x: number, y: number, w: number, h: number, tl: number, tr: number, br: number, bl: number) {
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr) ctx.arcTo(x + w, y, x + w, y + tr, tr);
  ctx.lineTo(x + w, y + h - br);
  if (br) ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
  ctx.lineTo(x + bl, y + h);
  if (bl) ctx.arcTo(x, y + h, x, y + h - bl, bl);
  ctx.lineTo(x, y + tl);
  if (tl) ctx.arcTo(x, y, x + tl, y, tl);
  ctx.closePath();
}

/**
 * Liquid-style QR: neighbouring modules melt together and only free corners are rounded (stays easy to scan),
 * eyes are rounded rings, theme gradient on the dots, DP in a white ring in the middle (level H).
 */
export function drawStyledQr(ctx: Ctx, x0: number, y0: number, side: number, spec: CardSpec) {
  const qr = encodeQr(spec.url);
  const n = qr.size;
  const m = side / n;
  const cx = x0 + side / 2;
  const cy = y0 + side / 2;
  const clearR = side * 0.15; // modules under the logo are left out (~7% of the area; level H can repair 30%)
  const logoR = side * 0.115;

  const grad = ctx.createLinearGradient(x0, y0, x0 + side, y0 + side);
  grad.addColorStop(0, spec.colorA);
  grad.addColorStop(1, spec.colorB);

  const inEye = (x: number, y: number) =>
    (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  const withLogo = spec.showLogo !== false;
  const cleared = (x: number, y: number) => withLogo && Math.hypot(x0 + (x + 0.5) * m - cx, y0 + (y + 0.5) * m - cy) < clearR;
  const dark = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < n && y < n && qr.modules[y][x] && !inEye(x, y) && !cleared(x, y);

  ctx.fillStyle = grad;
  ctx.beginPath();
  const r = m * 0.42;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!dark(x, y)) continue;
      const up = dark(x, y - 1), dn = dark(x, y + 1), lf = dark(x - 1, y), rt = dark(x + 1, y);
      cornerPath(
        ctx,
        x0 + x * m - 0.25, y0 + y * m - 0.25, m + 0.5, m + 0.5,
        !up && !lf ? r : 0, !up && !rt ? r : 0, !dn && !rt ? r : 0, !dn && !lf ? r : 0,
      );
    }
  }
  ctx.fill("nonzero");

  // eyes: rounded ring + rounded centre
  const eye = (gx: number, gy: number) => {
    const ex = x0 + gx * m;
    const ey = y0 + gy * m;
    ctx.fillStyle = spec.colorA;
    ctx.beginPath();
    roundRect(ctx, ex, ey, 7 * m, 7 * m, 1.9 * m);
    roundRect(ctx, ex + m, ey + m, 5 * m, 5 * m, 1.0 * m);
    ctx.fill("evenodd");
    ctx.beginPath();
    roundRect(ctx, ex + 2 * m, ey + 2 * m, 3 * m, 3 * m, 0.9 * m);
    ctx.fill();
  };
  eye(0, 0);
  eye(n - 7, 0);
  eye(0, n - 7);

  if (!withLogo) return;

  // logo (DP) in a white ring
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, cy, logoR + side * 0.02, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, logoR, 0, Math.PI * 2);
  ctx.clip();
  const img = spec.logo as { width: number; height: number } | null;
  if (img && img.width > 0 && img.height > 0) {
    const s = Math.min(img.width, img.height);
    ctx.drawImage(img as CanvasImageSource, (img.width - s) / 2, (img.height - s) / 2, s, s, cx - logoR, cy - logoR, logoR * 2, logoR * 2);
  } else {
    const g = ctx.createLinearGradient(cx - logoR, cy - logoR, cx + logoR, cy + logoR);
    g.addColorStop(0, spec.colorA);
    g.addColorStop(1, spec.colorB);
    ctx.fillStyle = g;
    ctx.fillRect(cx - logoR, cy - logoR, logoR * 2, logoR * 2);
    const letter = (Array.from(spec.title.trim())[0] ?? "K").toUpperCase();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${logoR * 1.2}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letter, cx, cy + logoR * 0.05);
  }
  ctx.restore();
}

export function drawShareCard(ctx: Ctx, spec: CardSpec) {
  const W = CARD_W;
  const H = CARD_H;
  const font = (w: number, px: number) => `${w} ${px}px ui-sans-serif, system-ui, "Noto Sans Devanagari", sans-serif`;
  ctx.clearRect(0, 0, W, H);

  // background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, spec.colorA);
  bg.addColorStop(1, spec.colorB);
  ctx.fillStyle = bg;
  ctx.beginPath();
  roundRect(ctx, 0, 0, W, H, 72);
  ctx.fill();

  // soft decorative glow
  const glow = ctx.createRadialGradient(W * 0.85, H * 0.08, 10, W * 0.85, H * 0.08, 520);
  glow.addColorStop(0, "rgba(255,255,255,0.28)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // brand + name + handle
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = font(700, 34);
  ctx.fillText("K O T H R I X", W / 2, 96);

  ctx.fillStyle = "#ffffff";
  ctx.font = font(800, 78);
  ctx.fillText(fitText(ctx, spec.title, W - 160), W / 2, 205);
  ctx.fillStyle = "rgba(255,255,255,0.88)";
  ctx.font = font(600, 46);
  ctx.fillText(fitText(ctx, spec.handle, W - 160), W / 2, 272);

  // white panel with the QR
  const panelX = 100;
  const panelY = 330;
  const panelW = W - 200;
  const panelH = 860;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.28)";
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 22;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  roundRect(ctx, panelX, panelY, panelW, panelH, 64);
  ctx.fill();
  ctx.restore();

  const side = 700;
  drawStyledQr(ctx, (W - side) / 2, panelY + (panelH - side) / 2, side, spec);

  // footer
  ctx.fillStyle = "#ffffff";
  ctx.font = font(800, 46);
  ctx.textAlign = "center";
  ctx.fillText(fitText(ctx, spec.footer, W - 120), W / 2, 1300);
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  ctx.font = font(500, 30);
  ctx.fillText(fitText(ctx, spec.url.replace(/^https?:\/\//, ""), W - 140), W / 2, 1356);
}
