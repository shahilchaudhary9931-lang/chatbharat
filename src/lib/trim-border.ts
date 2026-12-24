// Finds a solid black frame around a picture (e.g. a screenshot of a dark editor screen) so it can be cut off.

export interface TrimBox { x: number; y: number; w: number; h: number }

const DARK = 14;          // luminance (0-255) that still counts as "black"
const SOLID = 0.97;       // a row/column must be at least this black to be part of the frame
const DETECT_EDGE = 640;  // work on a small copy so it's fast

/** Returns the area to keep (in the picture's real pixels), or null when there's no real black frame. */
export async function detectBlackBorder(file: File): Promise<TrimBox | null> {
  if (!file.type.startsWith("image/") || typeof createImageBitmap !== "function") return null;
  let bmp: ImageBitmap | null = null;
  try {
    bmp = await createImageBitmap(file);
    const sc = Math.min(1, DETECT_EDGE / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * sc)), h = Math.max(1, Math.round(bmp.height * sc));
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    if (!x) return null;
    x.drawImage(bmp, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;
    const dark = (px: number, py: number) => {
      const i = (py * w + px) * 4;
      return d[i + 3] < 16 || 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] <= DARK;
    };
    const rowDark = (py: number) => { let n = 0; for (let px = 0; px < w; px++) if (dark(px, py)) n++; return n / w >= SOLID; };
    const colDark = (px: number) => { let n = 0; for (let py = 0; py < h; py++) if (dark(px, py)) n++; return n / h >= SOLID; };

    let top = 0, bottom = h - 1, left = 0, right = w - 1;
    while (top < bottom && rowDark(top)) top++;
    while (bottom > top && rowDark(bottom)) bottom--;
    while (left < right && colDark(left)) left++;
    while (right > left && colDark(right)) right--;
    // the frame may have rounded inner corners: columns/rows that are only mostly dark are checked again after trimming
    const cw = right - left + 1, ch = bottom - top + 1;
    const trimmed = (w - cw) + (h - ch);
    if (trimmed < 6 || cw * ch < w * h * 0.4) return null; // nothing there, or it would eat most of the picture
    const k = 1 / sc;
    return {
      x: Math.round(left * k), y: Math.round(top * k),
      w: Math.min(bmp.width - Math.round(left * k), Math.round(cw * k)),
      h: Math.min(bmp.height - Math.round(top * k), Math.round(ch * k)),
    };
  } catch {
    return null;
  } finally {
    bmp?.close();
  }
}

export async function cropToBox(file: File, box: TrimBox): Promise<File> {
  const bmp = await createImageBitmap(file);
  try {
    const c = document.createElement("canvas");
    c.width = box.w; c.height = box.h;
    c.getContext("2d")!.drawImage(bmp, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92));
    if (!blob) return file;
    const base = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${base}-trimmed.jpg`, { type: "image/jpeg" });
  } finally {
    bmp.close();
  }
}
