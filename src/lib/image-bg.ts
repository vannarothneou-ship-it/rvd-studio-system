/**
 * Edge-seeded background knockout for reference artwork and screenshots.
 * Removes uniform grey, off-white, or solid perimeter backdrops without erasing
 * matching interior highlights inside logos or signage drawings.
 */

function median(values: number[]): number {
  if (values.length === 0) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 255;
}

export function knockoutEdgeBackground(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance = 28,
): boolean {
  if (width <= 0 || height <= 0 || pixels.length < width * height * 4) {
    return false;
  }

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  const sampleIdx = (x: number, y: number) => {
    const off = (y * width + x) * 4;
    if ((pixels[off + 3] ?? 0) < 20) return;
    rs.push(pixels[off] ?? 255);
    gs.push(pixels[off + 1] ?? 255);
    bs.push(pixels[off + 2] ?? 255);
  };

  const stepX = Math.max(1, Math.floor(width / 32));
  const stepY = Math.max(1, Math.floor(height / 32));
  for (let x = 0; x < width; x += stepX) {
    sampleIdx(x, 0);
    sampleIdx(x, height - 1);
  }
  for (let y = 0; y < height; y += stepY) {
    sampleIdx(0, y);
    sampleIdx(width - 1, y);
  }

  if (rs.length === 0) return false;

  const bgR = median(rs);
  const bgG = median(gs);
  const bgB = median(bs);

  const softDist = Math.max(4, tolerance * 0.65);
  const hardDist = Math.max(softDist + 4, tolerance * 1.25);
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const distAt = (idx: number) => {
    const off = idx * 4;
    const dr = (pixels[off] ?? 0) - bgR;
    const dg = (pixels[off + 1] ?? 0) - bgG;
    const db = (pixels[off + 2] ?? 0) - bgB;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  const enqueueIfBg = (x: number, y: number) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    const off = idx * 4;
    const alpha = pixels[off + 3] ?? 0;
    if (alpha === 0 || distAt(idx) <= hardDist) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueueIfBg(x, 0);
    enqueueIfBg(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueueIfBg(0, y);
    enqueueIfBg(width - 1, y);
  }

  let changed = false;

  while (head < tail) {
    const idx = queue[head++]!;
    const off = idx * 4;
    const origAlpha = pixels[off + 3] ?? 0;
    if (origAlpha > 0) {
      const d = distAt(idx);
      if (d <= softDist) {
        pixels[off + 3] = 0;
        changed = true;
      } else if (d <= hardDist) {
        const nextAlpha = Math.min(
          origAlpha,
          Math.round(255 * ((d - softDist) / (hardDist - softDist))),
        );
        if (nextAlpha !== origAlpha) {
          pixels[off + 3] = nextAlpha;
          changed = true;
        }
      }
    }

    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) enqueueIfBg(x - 1, y);
    if (x + 1 < width) enqueueIfBg(x + 1, y);
    if (y > 0) enqueueIfBg(x, y - 1);
    if (y + 1 < height) enqueueIfBg(x, y + 1);
  }

  return changed;
}

export async function removeImageBackgroundDataUrl(
  src: string,
  tolerance = 28,
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    if (!src.startsWith("data:")) {
      el.crossOrigin = "anonymous";
    }
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not decode image"));
    el.src = src;
  });

  const maxSide = 1400;
  const scale = Math.min(
    1,
    maxSide / Math.max(1, img.naturalWidth || img.width),
    maxSide / Math.max(1, img.naturalHeight || img.height),
  );
  const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");

  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  knockoutEdgeBackground(imageData.data, w, h, tolerance);
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL("image/png");
}
