// Draws a branded KOTHRIX "screenshot-ready" card for one chat message onto a canvas (pure canvas code).
export const MSG_CARD_W = 1080;

export interface MessageCardSpec {
  sender: string;
  text: string;
  time: string; // already formatted
  mine: boolean;
  colorA: string; // theme gradient colours (dark enough for white text)
  colorB: string;
  footer: string;
}

type Ctx = CanvasRenderingContext2D;

const FONT = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Color Emoji", sans-serif';

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

/** Word-wraps (and hard-breaks very long words) to maxW; caps at maxLines with an ellipsis. */
export function wrapText(ctx: Ctx, text: string, maxW: number, maxLines: number): string[] {
  const lines: string[] = [];
  for (const para of text.replace(/\r/g, "").split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (ctx.measureText(w).width > maxW) {
        // hard-break a word that is wider than the whole line
        let cut = w.length - 1;
        while (cut > 1 && ctx.measureText(w.slice(0, cut)).width > maxW) cut--;
        if (line) { lines.push(line); line = ""; }
        lines.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width <= maxW) line = test;
      else { lines.push(line); line = w; }
    }
    lines.push(line);
  }
  if (lines.length > maxLines) {
    const cut = lines.slice(0, maxLines);
    let last = cut[maxLines - 1];
    while (last.length > 1 && ctx.measureText(last + "…").width > maxW) last = last.slice(0, -1);
    cut[maxLines - 1] = last + "…";
    return cut;
  }
  return lines;
}

/** Sizes the canvas to the text and paints the card. Returns the final height. */
export function drawMessageCard(canvas: HTMLCanvasElement, spec: MessageCardSpec): number {
  const W = MSG_CARD_W;
  const pad = 70;
  const bubbleX = pad + 20;
  const bubbleW = W - bubbleX * 2;
  const inner = 54;
  const fontPx = 46;
  const lineH = 66;

  const probe = canvas.getContext("2d")!;
  probe.font = `500 ${fontPx}px ${FONT}`;
  const lines = wrapText(probe, spec.text.trim() || " ", bubbleW - inner * 2, 16);

  const headerH = 190;
  const bubbleH = inner * 2 + lines.length * lineH + 54;
  const footerH = 170;
  const H = headerH + bubbleH + footerH + 40;

  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  // background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, spec.colorA);
  bg.addColorStop(1, spec.colorB);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // soft light blobs
  const blob = (x: number, y: number, r: number, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  blob(W * 0.9, 80, 520, 0.18);
  blob(W * 0.05, H * 0.85, 480, 0.12);

  // header: brand mark + wordmark
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.beginPath(); ctx.arc(pad + 36, 96, 36, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = `800 40px ${FONT}`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("K", pad + 36, 98);
  ctx.textAlign = "left";
  ctx.font = `800 42px ${FONT}`;
  ctx.fillText("KOTHRIX", pad + 92, 96);

  // sender
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = `700 38px ${FONT}`;
  ctx.textBaseline = "alphabetic";
  let who = spec.sender;
  while (who.length > 1 && ctx.measureText(who).width > W - bubbleX * 2) who = who.slice(0, -1);
  if (who !== spec.sender) who += "…";
  ctx.fillText(who, bubbleX + 6, headerH - 16);

  // bubble (shadow + white card with tail corner)
  const by = headerH;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.28)";
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = spec.mine ? "#ffffff" : "#fdfdfd";
  ctx.beginPath(); rr(ctx, bubbleX, by, bubbleW, bubbleH, 44); ctx.fill();
  ctx.restore();

  ctx.fillStyle = "#1b1b1f";
  ctx.font = `500 ${fontPx}px ${FONT}`;
  ctx.textBaseline = "alphabetic";
  lines.forEach((l, i) => ctx.fillText(l, bubbleX + inner, by + inner + fontPx + i * lineH - 8));

  ctx.fillStyle = "rgba(27,27,31,0.5)";
  ctx.font = `600 30px ${FONT}`;
  ctx.textAlign = "right";
  ctx.fillText(spec.time, bubbleX + bubbleW - inner, by + bubbleH - 28);
  ctx.textAlign = "left";

  // footer
  const fy = by + bubbleH + 70;
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fillRect(pad + 20, fy, W - (pad + 20) * 2, 2);
  ctx.fillStyle = "#fff";
  ctx.font = `800 40px ${FONT}`;
  ctx.textAlign = "center";
  ctx.fillText("Sent on KOTHRIX", W / 2, fy + 66);
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = `500 30px ${FONT}`;
  ctx.fillText(spec.footer, W / 2, fy + 112);
  ctx.textAlign = "left";
  return H;
}
