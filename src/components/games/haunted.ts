import { act, freshRun, step, type Run, type ItemKind } from "./haunted-sim";
import { engineSound as _unused, sfx } from "./sfx";
void _unused;

export interface HEngine { stop: () => void; key: (k: string) => void; swipe: (dx: number, dy: number) => void }

const CW = 360, CH = 640;

function rngAt(seed: number, i: number) {
  let a = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  a = (a + 0x6d2b79f5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Haunted Escape – rules from the haunted-heist-escape repo, drawn with a dependency-free 2.5D canvas renderer. */
export function startHaunted(cv: HTMLCanvasElement, seed: number, report: (d: number, done: boolean, s: number) => void): HEngine {
  const ctx = cv.getContext("2d")!;
  const run: Run = freshRun("running");
  let n = 0;
  const rnd = () => rngAt(seed, 100000 + n++);
  const HZ = CH * 0.33, GY = CH * 0.84, K = CW * 0.115;
  const proj = (dz: number) => 1 / (1 + dz * 0.085);
  const yAt = (dz: number) => HZ + (GY - HZ) * proj(dz);
  const xAt = (wx: number, dz: number) => CW / 2 + wx * K * proj(dz);
  let raf = 0, last = performance.now(), acc = 0, lastRep = 0, stepT = 0, flash = 0, doneSent = false;
  const STEP = 1 / 60;
  const SPD = 1.4; // game speed multiplier

  const process = () => {
    while (run.events.length) {
      const e = run.events.shift();
      if (e === "coin") sfx.coin();
      else if (e === "gift") sfx.home();
      else if (e === "jump") sfx.jump();
      else if (e === "slide") sfx.slide();
      else if (e === "shield") sfx.hit(0.6);
      else if (e === "hit") { sfx.wall(0.9); flash = 1; }
      else if (e === "caught") sfx.crash();
    }
  };

  const drawItem = (kind: ItemKind, wx: number, dz: number, t: number) => {
    const s = proj(dz), x = xAt(wx, dz), y = yAt(dz), u = K * s;
    ctx.globalAlpha = Math.max(0.08, Math.min(1, 1.15 - dz / 80));
    if (kind === "coin") {
      const w = Math.abs(Math.cos(t * 4 + wx)) * 0.32 + 0.06;
      ctx.fillStyle = "#fbbf24"; ctx.beginPath(); ctx.ellipse(x, y - u * 1.1, u * w, u * 0.32, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#b45309"; ctx.lineWidth = Math.max(1, u * 0.05); ctx.stroke();
    } else if (kind === "gift") {
      const gl = ctx.createRadialGradient(x, y - u * 0.6, 0, x, y - u * 0.6, u * 1.1);
      gl.addColorStop(0, "#5eead4aa"); gl.addColorStop(1, "#5eead400");
      ctx.fillStyle = gl; ctx.fillRect(x - u * 1.2, y - u * 1.8, u * 2.4, u * 2.4);
      ctx.fillStyle = "#0f766e"; ctx.fillRect(x - u * 0.35, y - u * 0.95, u * 0.7, u * 0.7);
      ctx.fillStyle = "#fcd34d"; ctx.fillRect(x - u * 0.06, y - u * 0.95, u * 0.12, u * 0.7); ctx.fillRect(x - u * 0.35, y - u * 0.65, u * 0.7, u * 0.1);
    } else if (kind === "log") {
      ctx.fillStyle = "#00000055"; ctx.beginPath(); ctx.ellipse(x, y, u * 1.2, u * 0.15, 0, 0, Math.PI * 2); ctx.fill();
      const g = ctx.createLinearGradient(0, y - u * 0.9, 0, y);
      g.addColorStop(0, "#5b4636"); g.addColorStop(1, "#2a1f17");
      ctx.fillStyle = g; rrect(ctx, x - u * 1.1, y - u * 0.85, u * 2.2, u * 0.85, u * 0.35); ctx.fill();
      ctx.strokeStyle = "#1c1410"; ctx.lineWidth = Math.max(1, u * 0.05);
      for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(x + i * u * 0.4, y - u * 0.8); ctx.lineTo(x + i * u * 0.4, y - u * 0.05); ctx.stroke(); }
    } else if (kind === "cart") {
      ctx.fillStyle = "#00000055"; ctx.beginPath(); ctx.ellipse(x, y, u * 1.1, u * 0.18, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#4a3a2c"; ctx.fillRect(x - u * 0.9, y - u * 1.45, u * 1.8, u * 1.0);
      ctx.fillStyle = "#6b5a4a"; ctx.fillRect(x - u * 0.95, y - u * 1.5, u * 1.9, u * 0.14);
      ctx.strokeStyle = "#1f1a16"; ctx.lineWidth = Math.max(1, u * 0.08);
      for (const sx of [-0.55, 0.55]) { ctx.beginPath(); ctx.arc(x + sx * u, y - u * 0.4, u * 0.4, 0, Math.PI * 2); ctx.stroke(); }
    } else if (kind === "stone") {
      ctx.fillStyle = "#00000055"; ctx.beginPath(); ctx.ellipse(x, y, u * 0.8, u * 0.14, 0, 0, Math.PI * 2); ctx.fill();
      const g = ctx.createLinearGradient(x - u * 0.7, 0, x + u * 0.7, 0);
      g.addColorStop(0, "#56656b"); g.addColorStop(1, "#2f3b40");
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - u * 0.7, y); ctx.lineTo(x - u * 0.7, y - u * 1.7); ctx.arc(x, y - u * 1.7, u * 0.7, Math.PI, 0); ctx.lineTo(x + u * 0.7, y); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#1c2529"; ctx.lineWidth = Math.max(1, u * 0.06);
      ctx.beginPath(); ctx.moveTo(x, y - u * 2.1); ctx.lineTo(x, y - u * 1.3); ctx.moveTo(x - u * 0.28, y - u * 1.85); ctx.lineTo(x + u * 0.28, y - u * 1.85); ctx.stroke();
    } else if (kind === "gate") {
      ctx.fillStyle = "#475058";
      ctx.fillRect(x - u * 1.25, y - u * 2.7, u * 0.28, u * 2.7); ctx.fillRect(x + u * 0.97, y - u * 2.7, u * 0.28, u * 2.7);
      ctx.fillStyle = "#3b2f27"; ctx.fillRect(x - u * 1.3, y - u * 2.7, u * 2.6, u * 0.8);
      ctx.fillStyle = "#8b9aa3";
      for (let i = -2; i <= 2; i++) ctx.fillRect(x + i * u * 0.45 - u * 0.05, y - u * 1.9, u * 0.1, u * 0.45);
    } else if (kind === "pit") {
      const s2 = proj(dz + 2.8), y2 = yAt(dz + 2.8);
      ctx.fillStyle = "#02080a";
      ctx.beginPath(); ctx.moveTo(xAt(wx - 1.1, dz), y); ctx.lineTo(xAt(wx + 1.1, dz), y); ctx.lineTo(xAt(wx + 1.1, dz + 2.8), y2); ctx.lineTo(xAt(wx - 1.1, dz + 2.8), y2); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#6b7a80"; ctx.lineWidth = Math.max(1, u * 0.08); ctx.stroke();
      void s2;
    }
    ctx.globalAlpha = 1;
  };

  const drawGhost = (t: number) => {
    const d = run.danger, caught = run.phase === "caught" || run.phase === "over";
    const gs = 1 + d * 1.5 + (caught ? 0.4 : 0);
    const gx = CW / 2 + run.x * K * 0.7 + Math.sin(t * 2) * 6;
    const gy = GY - 190 + d * 95 + Math.sin(t * 3) * 7 - (caught ? Math.min(run.time, 2) * 40 : 0);
    ctx.save(); ctx.translate(gx, gy); ctx.scale(gs, gs);
    ctx.globalAlpha = Math.min(0.95, 0.28 + d * 0.7);
    ctx.shadowColor = "#5eead4"; ctx.shadowBlur = 24;
    const g = ctx.createLinearGradient(0, -40, 0, 70);
    g.addColorStop(0, "#d7fff6"); g.addColorStop(1, "#4b8a80");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, -10, 28, Math.PI, 0);
    ctx.lineTo(30, 55);
    for (let i = 0; i < 5; i++) ctx.quadraticCurveTo(24 - i * 12 - 6, 70 + Math.sin(t * 5 + i) * 8, 24 - (i + 1) * 12, 55);
    ctx.lineTo(-30, 55); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(-26, 5); ctx.quadraticCurveTo(-52, 20 + Math.sin(t * 4) * 8, -50, 45); ctx.lineTo(-40, 40); ctx.quadraticCurveTo(-38, 20, -22, 12); ctx.fill();
    ctx.beginPath(); ctx.moveTo(26, 5); ctx.quadraticCurveTo(52, 20 + Math.sin(t * 4 + 1) * 8, 50, 45); ctx.lineTo(40, 40); ctx.quadraticCurveTo(38, 20, 22, 12); ctx.fill();
    ctx.fillStyle = "#04100f"; ctx.beginPath(); ctx.ellipse(-10, -12, 8, 11, 0, 0, Math.PI * 2); ctx.ellipse(10, -12, 8, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, 12, 6, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#99ffe9"; ctx.beginPath(); ctx.arc(-10, -12, 2.6, 0, Math.PI * 2); ctx.arc(10, -12, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore(); ctx.globalAlpha = 1;
  };

  const drawPlayer = (t: number) => {
    const caught = run.phase === "caught" || run.phase === "over";
    const px = CW / 2 + run.x * K;
    const lift = caught ? Math.min(run.time, 2) * 85 : 0;
    const base = GY - run.y * K * 0.9 - lift;
    const sl = run.slide > 0 ? 0.55 : 1;
    ctx.save(); ctx.translate(px, base);
    ctx.fillStyle = "#0006"; ctx.beginPath(); ctx.ellipse(0, lift + run.y * K * 0.9 + 3, 24, 7, 0, 0, Math.PI * 2); ctx.fill();
    if (caught) ctx.rotate(Math.min(run.time * 0.3, 0.6));
    ctx.scale(1, sl);
    const sw = run.phase === "running" ? Math.sin(t * 15) * 9 : 0;
    ctx.fillStyle = "#1f2937"; // legs
    ctx.fillRect(-12 + sw * 0.4, -26, 11, 26); ctx.fillRect(1 - sw * 0.4, -26, 11, 26);
    ctx.fillStyle = "#3b2f27"; ctx.fillRect(-13 + sw * 0.4, -5, 13, 6); ctx.fillRect(0 - sw * 0.4, -5, 13, 6);
    ctx.fillStyle = "#4b3a2b"; rrect(ctx, -11, -66, 22, 28, 5); ctx.fill(); // backpack
    ctx.fillStyle = "#365d75"; rrect(ctx, -15, -62, 30, 38, 8); ctx.fill(); // jacket
    ctx.fillStyle = "#d8a453"; ctx.fillRect(-9, -62, 3, 36); ctx.fillRect(6, -62, 3, 36);
    ctx.fillStyle = "#365d75"; ctx.fillRect(-21, -60 + sw * 0.5, 7, 22); ctx.fillRect(14, -60 - sw * 0.5, 7, 22);
    ctx.fillStyle = "#bc9276"; ctx.beginPath(); ctx.arc(0, -73, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#261d1b"; ctx.beginPath(); ctx.arc(0, -77, 11.5, Math.PI, 0); ctx.fill();
    ctx.fillStyle = "#e5e7eb"; ctx.beginPath(); ctx.moveTo(-14, -62); ctx.lineTo(14, -62); ctx.lineTo(10, -57); ctx.lineTo(-10, -57); ctx.fill();
    ctx.restore();
    if (run.power === "shield") { ctx.strokeStyle = "#7dd3fcaa"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px, base - 38, 48, 0, Math.PI * 2); ctx.stroke(); }
    if (run.power === "magnet") { ctx.strokeStyle = "#f87171aa"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px, base - 38, 56 + Math.sin(t * 8) * 4, 0, Math.PI * 2); ctx.stroke(); }
    if (run.power === "boost") { ctx.fillStyle = "#fde04788"; for (let i = 0; i < 6; i++) ctx.fillRect(px - 26 + i * 9, base - 20 + (i % 2) * 10, 3, 24 + (i % 3) * 8); }
  };

  const draw = (now: number) => {
    const t = run.time + (now % 1000) / 1000 * 0; // run.time resets per phase; use ticks below
    void t;
    const T = stepT;
    ctx.save();
    // zoom in toward the runner
    ctx.translate(CW / 2, CH * 0.9); ctx.scale(1.17, 1.17); ctx.translate(-CW / 2, -CH * 0.9);
    if (run.shake > 0) ctx.translate((Math.random() - 0.5) * 18 * run.shake, (Math.random() - 0.5) * 18 * run.shake);
    // sky
    const sky = ctx.createLinearGradient(0, 0, 0, HZ);
    sky.addColorStop(0, "#050d14"); sky.addColorStop(1, "#1c3d45");
    ctx.fillStyle = sky; ctx.fillRect(-10, -10, CW + 20, HZ + 10);
    ctx.fillStyle = "#ffffffaa";
    for (let i = 0; i < 40; i++) ctx.fillRect(rngAt(seed, i) * CW, rngAt(seed, i + 50) * HZ * 0.8, 1.5, 1.5);
    const mg = ctx.createRadialGradient(285, 70, 4, 285, 70, 70);
    mg.addColorStop(0, "#e6f4f1"); mg.addColorStop(0.18, "#c2d7d5"); mg.addColorStop(0.2, "#7fa5a655"); mg.addColorStop(1, "#7fa5a600");
    ctx.fillStyle = mg; ctx.fillRect(200, 0, 160, 150);
    // mansion silhouette
    ctx.fillStyle = "#0b161b";
    ctx.fillRect(110, HZ - 62, 140, 62); ctx.fillRect(100, HZ - 96, 30, 96); ctx.fillRect(230, HZ - 96, 30, 96);
    ctx.beginPath(); ctx.moveTo(96, HZ - 96); ctx.lineTo(115, HZ - 124); ctx.lineTo(134, HZ - 96); ctx.moveTo(226, HZ - 96); ctx.lineTo(245, HZ - 124); ctx.lineTo(264, HZ - 96); ctx.fill();
    ctx.beginPath(); ctx.moveTo(108, HZ - 62); ctx.lineTo(180, HZ - 100); ctx.lineTo(252, HZ - 62); ctx.fill();
    ctx.fillStyle = "#f0b45a";
    for (const [wx, wy] of [[122, 44], [150, 44], [200, 44], [226, 44], [108, 78], [243, 78], [175, 30]] as const) if (Math.sin(T * 0.7 + wx) > -0.3) ctx.fillRect(wx, HZ - wy, 7, 10);
    // ground
    ctx.fillStyle = "#0c1a1d"; ctx.fillRect(-10, HZ, CW + 20, CH - HZ + 10);
    // road
    ctx.fillStyle = "#2b373c";
    ctx.beginPath(); ctx.moveTo(xAt(-4.3, 95), yAt(95)); ctx.lineTo(xAt(4.3, 95), yAt(95)); ctx.lineTo(xAt(4.3, -4), yAt(-4)); ctx.lineTo(xAt(-4.3, -4), yAt(-4)); ctx.closePath(); ctx.fill();
    const band = 3, d0 = Math.floor(run.distance / band) * band;
    for (let k = 0; k < 32; k++) {
      const z0 = d0 + k * band - run.distance;
      if ((Math.floor(run.distance / band) + k) % 2 === 0) continue;
      ctx.fillStyle = "#34444a";
      ctx.beginPath(); ctx.moveTo(xAt(-4.3, z0), yAt(z0)); ctx.lineTo(xAt(4.3, z0), yAt(z0)); ctx.lineTo(xAt(4.3, z0 + band), yAt(z0 + band)); ctx.lineTo(xAt(-4.3, z0 + band), yAt(z0 + band)); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = "#5b6e75"; ctx.lineWidth = 2;
    for (const lx of [-1.25, 1.25]) { ctx.beginPath(); ctx.moveTo(xAt(lx * 2 / 2 * 1, 95), yAt(95)); ctx.lineTo(xAt(lx, -4), yAt(-4)); ctx.stroke(); }
    // scenery (deterministic by world index)
    const i0 = Math.floor(run.distance / 9);
    const scen: { dz: number; k: number }[] = [];
    for (let k = i0 - 1; k < i0 + 11; k++) scen.push({ dz: k * 9 - run.distance, k });
    scen.sort((a, b) => b.dz - a.dz);
    for (const { dz, k } of scen) {
      if (dz < -3) continue;
      const s = proj(dz), y = yAt(dz), u = K * s;
      ctx.globalAlpha = Math.max(0.1, Math.min(1, 1.1 - dz / 90));
      for (const side of [-1, 1]) {
        const r = rngAt(seed, k * 2 + (side > 0 ? 1 : 0) + 5000);
        const x = CW / 2 + side * (5.6 + r * 7) * K * s;
        if (r < 0.62) {
          const h = (4 + r * 7) * u;
          ctx.strokeStyle = "#0a1215"; ctx.lineCap = "round"; ctx.lineWidth = Math.max(1.5, u * 0.5);
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + side * u * 0.3, y - h); ctx.stroke();
          ctx.lineWidth = Math.max(1, u * 0.16);
          for (let b = 0; b < 3; b++) { ctx.beginPath(); ctx.moveTo(x + side * u * 0.2, y - h * (0.5 + b * 0.16)); ctx.lineTo(x - side * u * (1.4 + b * 0.3), y - h * (0.7 + b * 0.18)); ctx.stroke(); }
        } else {
          ctx.fillStyle = "#1f2b30"; ctx.beginPath(); ctx.moveTo(x - u * 0.45, y); ctx.lineTo(x - u * 0.45, y - u * 1.1); ctx.arc(x, y - u * 1.1, u * 0.45, Math.PI, 0); ctx.lineTo(x + u * 0.45, y); ctx.fill();
        }
      }
      if (k % 2 === 0) {
        for (const side of [-1, 1]) {
          const lx = CW / 2 + side * 4.9 * K * s;
          ctx.fillStyle = "#1a2327"; ctx.fillRect(lx - u * 0.05, y - u * 3.2, u * 0.1, u * 3.2);
          const gl = ctx.createRadialGradient(lx, y - u * 3.4, 0, lx, y - u * 3.4, u * 2.4);
          gl.addColorStop(0, "#fbbf24aa"); gl.addColorStop(1, "#fbbf2400");
          ctx.fillStyle = gl; ctx.fillRect(lx - u * 2.4, y - u * 5.8, u * 4.8, u * 4.8);
          ctx.fillStyle = "#ffd898"; ctx.fillRect(lx - u * 0.14, y - u * 3.55, u * 0.28, u * 0.4);
        }
      }
      ctx.globalAlpha = 1;
    }
    // items far → near
    const vis = run.items.filter((i) => !i.taken && i.z - run.distance > -2 && i.z - run.distance < 95).sort((a, b) => b.z - a.z);
    for (const it of vis) drawItem(it.kind, it.lane * 2.5, it.z - run.distance, T);
    drawPlayer(T);
    drawGhost(T);
    // fog on the horizon
    const fg = ctx.createLinearGradient(0, HZ - 10, 0, HZ + 150);
    fg.addColorStop(0, "#1d3a40e6"); fg.addColorStop(1, "#1d3a4000");
    ctx.fillStyle = fg; ctx.fillRect(0, HZ - 10, CW, 160);
    // drifting motes
    ctx.fillStyle = "#9cd0c455";
    for (let i = 0; i < 26; i++) ctx.fillRect(((rngAt(seed, i + 900) * CW + T * 8 * (1 + (i % 3))) % CW), (rngAt(seed, i + 950) * CH + T * 12) % CH, 2, 2);
    ctx.restore();
    // vignette + hit flash
    const vg = ctx.createRadialGradient(CW / 2, CH / 2, CH * 0.3, CW / 2, CH / 2, CH * 0.72);
    vg.addColorStop(0, "#00000000"); vg.addColorStop(1, `rgba(${flash > 0 ? "120,0,0" : "0,0,0"},${0.6 + flash * 0.25})`);
    ctx.fillStyle = vg; ctx.fillRect(0, 0, CW, CH);
    // HUD
    ctx.fillStyle = "#000a"; rrect(ctx, 8, 8, CW - 16, 46, 12); ctx.fill();
    ctx.textAlign = "left"; ctx.fillStyle = "#9eafc2"; ctx.font = "10px system-ui"; ctx.fillText("SCORE", 18, 24);
    ctx.fillStyle = "#ffd898"; ctx.font = "bold 20px system-ui"; ctx.fillText(String(run.score).padStart(5, "0"), 18, 46);
    ctx.textAlign = "center"; ctx.fillStyle = "#9eafc2"; ctx.font = "10px system-ui"; ctx.fillText("DISTANCE", CW / 2, 24);
    ctx.fillStyle = "#e5e7eb"; ctx.font = "bold 16px system-ui"; ctx.fillText(`${Math.floor(run.distance)} m`, CW / 2, 45);
    ctx.textAlign = "right"; ctx.fillStyle = "#fbbf24"; ctx.font = "bold 18px system-ui"; ctx.fillText(`🪙 ${run.coins}`, CW - 18, 40);
    // danger bar
    ctx.fillStyle = "#000a"; rrect(ctx, 8, 60, CW - 16, 22, 11); ctx.fill();
    ctx.fillStyle = run.danger > 0.4 ? "#f87171" : "#9cd0c4"; ctx.font = "bold 10px system-ui"; ctx.textAlign = "left";
    ctx.fillText(run.danger > 0.4 ? "💀 IT'S GETTING CLOSER" : "💀 DON'T LOOK BACK", 18, 75);
    ctx.fillStyle = "#ffffff22"; rrect(ctx, CW - 118, 67, 100, 8, 4); ctx.fill();
    ctx.fillStyle = run.danger > 0.4 ? "#ef4444" : "#5eead4"; rrect(ctx, CW - 118, 67, Math.max(8, 100 * Math.min(1, 0.22 + run.danger * 0.78)), 8, 4); ctx.fill();
    if (run.power) {
      ctx.fillStyle = "#000b"; rrect(ctx, CW / 2 - 70, 90, 140, 28, 14); ctx.fill();
      ctx.fillStyle = "#ffd898"; ctx.textAlign = "center"; ctx.font = "bold 12px system-ui";
      ctx.fillText(`${run.power === "magnet" ? "🧲" : run.power === "shield" ? "🛡️" : "⚡"} ${run.power.toUpperCase()} ${Math.ceil(run.powerTime)}s`, CW / 2, 109);
    }
    if (run.phase === "over" || run.phase === "caught") {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(0.7, run.time * 0.4)})`; ctx.fillRect(0, 0, CW, CH);
      if (run.phase === "over") {
        ctx.fillStyle = "#e5e7eb"; ctx.textAlign = "center"; ctx.font = "bold 28px system-ui"; ctx.fillText("Claimed by the darkness", CW / 2, CH / 2 - 8);
        ctx.fillStyle = "#ffd898"; ctx.font = "bold 20px system-ui"; ctx.fillText(`Score ${run.score}`, CW / 2, CH / 2 + 28);
      }
    }
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    acc += Math.min(0.1, (now - last) / 1000); last = now;
    while (acc >= STEP) {
      step(run, STEP * SPD, rnd);
      stepT += STEP; flash = Math.max(0, flash - STEP * 2);
      if (run.phase === "running" && stepT - lastStepSound > 0.32) { lastStepSound = stepT; sfx.step(); }
      process();
      acc -= STEP;
    }
    draw(now);
    if (!doneSent && run.phase === "over") { doneSent = true; report(Math.floor(run.distance), true, run.score); }
    else if (!doneSent && now - lastRep > 400) { lastRep = now; report(Math.floor(run.distance), false, run.score); }
  };
  let lastStepSound = 0;
  raf = requestAnimationFrame(frame);

  const doAct = (a: "left" | "right" | "jump" | "slide") => {
    const l = run.lane;
    act(run, a);
    if ((a === "left" || a === "right") && l !== run.lane) sfx.lane();
  };
  return {
    stop: () => cancelAnimationFrame(raf),
    key: (k) => { if (k === "ArrowLeft") doAct("left"); else if (k === "ArrowRight") doAct("right"); else if (k === "ArrowUp" || k === " ") doAct("jump"); else if (k === "ArrowDown") doAct("slide"); },
    swipe: (dx, dy) => {
      if (Math.abs(dx) > Math.abs(dy)) doAct(dx < 0 ? "left" : "right");
      else if (dy < 0) doAct("jump"); else if (dy > 0) doAct("slide");
    },
  };
}
