import { sampleEffectAt, type LayerEffect, type RadialBlurMode } from "./types";

let fxCanvasA: HTMLCanvasElement | null = null;
let fxCanvasB: HTMLCanvasElement | null = null;
let fxTiny: HTMLCanvasElement | null = null;
let fxChannel: HTMLCanvasElement | null = null;
let fxGrainTile: HTMLCanvasElement | null = null;

type TrailBufferEntry = {
  frames: HTMLCanvasElement[];
  width: number;
  height: number;
  lastTime: number;
};

const motionTrailCache = new Map<string, TrailBufferEntry>();
const MAX_TRAIL_CACHE_ENTRIES = 12;

export function clearMotionBlurTrails(prefix?: string): void {
  if (!prefix) {
    motionTrailCache.clear();
    return;
  }
  for (const key of motionTrailCache.keys()) {
    if (key.startsWith(prefix)) motionTrailCache.delete(key);
  }
}

function getOrCreateTrailEntry(key: string, width: number, height: number, time: number): TrailBufferEntry {
  const rw = Math.max(1, Math.round(width));
  const rh = Math.max(1, Math.round(height));
  let entry = motionTrailCache.get(key);
  if (!entry || entry.width !== rw || entry.height !== rh || Math.abs(time - entry.lastTime) > 0.35 || time < entry.lastTime - 0.02) {
    entry = { frames: [], width: rw, height: rh, lastTime: time };
    if (motionTrailCache.size >= MAX_TRAIL_CACHE_ENTRIES) {
      const oldest = motionTrailCache.keys().next().value;
      if (oldest !== undefined) motionTrailCache.delete(oldest);
    }
    motionTrailCache.set(key, entry);
  }
  return entry;
}

export function applyDirectionalMotionBlur(
  dstCtx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  width: number,
  height: number,
  intensity: number,
  angleDeg = 0,
): void {
  const s = Math.max(0, Math.min(100, intensity)) / 100;
  if (s <= 0.005) {
    dstCtx.drawImage(src, 0, 0, width, height);
    return;
  }

  const rad = ((Number.isFinite(angleDeg) ? angleDeg : 0) * Math.PI) / 180;
  const maxDist = s * 0.065 * Math.min(width, height);
  const dx = Math.cos(rad) * maxDist;
  const dy = Math.sin(rad) * maxDist;
  const passes = width >= 900 ? 10 : 7;

  dstCtx.save();
  dstCtx.setTransform(1, 0, 0, 1, 0, 0);
  dstCtx.globalCompositeOperation = "source-over";
  dstCtx.filter = "none";
  dstCtx.clearRect(0, 0, width, height);
  dstCtx.globalAlpha = 1;
  dstCtx.drawImage(src, 0, 0, width, height);

  for (let i = 1; i <= passes; i++) {
    const f = i / passes;
    const falloff = 1 - f * 0.65;
    const alpha = Math.max(0.03, Math.min(0.28, (0.28 * falloff) / (passes / 3.5)));
    dstCtx.globalAlpha = alpha;
    dstCtx.drawImage(src, dx * f, dy * f, width, height);
    dstCtx.drawImage(src, -dx * f, -dy * f, width, height);
  }
  dstCtx.restore();
}

function applyFrameTrailMotionBlur(
  dstCtx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  width: number,
  height: number,
  intensity: number,
  trailLength: number,
  trailDecay: number,
  time: number,
  cacheKey: string,
): void {
  const s = Math.max(0, Math.min(100, intensity)) / 100;
  const maxLen = Math.max(2, Math.min(8, Math.round(Number.isFinite(trailLength) ? trailLength : 4)));
  const decay = Math.max(0.2, Math.min(0.9, Number.isFinite(trailDecay) ? trailDecay : 0.62));
  if (s <= 0.005 || typeof document === "undefined") {
    dstCtx.drawImage(src, 0, 0, width, height);
    return;
  }

  const entry = getOrCreateTrailEntry(cacheKey, width, height, time);
  const dt = Math.abs(time - entry.lastTime);

  dstCtx.save();
  dstCtx.setTransform(1, 0, 0, 1, 0, 0);
  dstCtx.globalCompositeOperation = "source-over";
  dstCtx.filter = "none";
  dstCtx.clearRect(0, 0, width, height);

  // Paint historical frames oldest -> newest with exponential decay.
  const count = entry.frames.length;
  for (let i = 0; i < count; i++) {
    const age = count - i; // 1 = immediately previous frame
    const alpha = Math.max(0.02, Math.min(0.85, s * Math.pow(decay, age) * 0.92));
    dstCtx.globalAlpha = alpha;
    dstCtx.drawImage(entry.frames[i], 0, 0, width, height);
  }

  // Paint current frame sharply on top (slightly translucent mix so trail reads cleanly).
  dstCtx.globalAlpha = Math.max(0.55, 1 - s * 0.28);
  dstCtx.drawImage(src, 0, 0, width, height);
  dstCtx.restore();

  // Record a new snapshot into the ring buffer only when time actually advanced.
  if (count === 0 || dt >= 0.012) {
    let snap: HTMLCanvasElement;
    if (entry.frames.length >= maxLen) {
      snap = entry.frames.shift()!;
    } else {
      snap = document.createElement("canvas");
      snap.width = entry.width;
      snap.height = entry.height;
    }
    const sctx = snap.getContext("2d");
    if (sctx) {
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.globalAlpha = 1;
      sctx.filter = "none";
      sctx.clearRect(0, 0, entry.width, entry.height);
      sctx.drawImage(src, 0, 0, entry.width, entry.height);
      entry.frames.push(snap);
    }
    while (entry.frames.length > maxLen) {
      entry.frames.shift();
    }
    entry.lastTime = time;
  }
}

function ensureCanvas(existing: HTMLCanvasElement | null, w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const c = existing ?? document.createElement("canvas");
  const rw = Math.max(1, Math.round(w));
  const rh = Math.max(1, Math.round(h));
  if (c.width !== rw || c.height !== rh) {
    c.width = rw;
    c.height = rh;
  }
  return c;
}

function getGrainTile(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (fxGrainTile) return fxGrainTile;
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 160;
  const gctx = c.getContext("2d");
  if (!gctx) return null;
  const img = gctx.createImageData(c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(Math.random() * 255);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  gctx.putImageData(img, 0, 0);
  fxGrainTile = c;
  return c;
}

function hash01(value: number): number {
  const n = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function parseHexRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = (hex || "").replace("#", "").trim();
  if (!clean) return fallback;
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return fallback;
  return [r, g, b];
}

export function hasActiveEffects(effects?: LayerEffect[], time?: number): boolean {
  if (!effects?.length) return false;
  return effects.some((fx) => {
    if (!fx.enabled) return false;
    if (time !== undefined) return sampleEffectAt(fx, time).intensity > 0.5;
    return fx.intensity > 0.5 || Boolean(fx.keyframes?.some((k) => k.intensity > 0.5));
  });
}

/**
 * High-speed multi-pass Canvas 2D Radial Blur (Zoom or Spin) centered at normalized (centerX, centerY).
 * Draws the blurred result from `src` into `dstCtx`.
 */
export function applyRadialBlur(
  dstCtx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  width: number,
  height: number,
  mode: RadialBlurMode,
  amount: number,
  centerX = 0.5,
  centerY = 0.5,
): void {
  const strength = Math.max(0, Math.min(100, amount)) / 100;
  if (strength <= 0.005) {
    dstCtx.drawImage(src, 0, 0, width, height);
    return;
  }

  const cx = Math.max(0, Math.min(1, centerX)) * width;
  const cy = Math.max(0, Math.min(1, centerY)) * height;
  const passes = width >= 900 ? 12 : 8;

  dstCtx.save();
  dstCtx.setTransform(1, 0, 0, 1, 0, 0);
  dstCtx.globalAlpha = 1;
  dstCtx.filter = "none";
  dstCtx.clearRect(0, 0, width, height);
  dstCtx.drawImage(src, 0, 0, width, height);

  if (mode === "spin") {
    const maxAngle = strength * 0.24; // radians (~14° full spin blur)
    for (let i = 1; i <= passes; i++) {
      const f = i / passes;
      const weight = (1 - f * 0.6) * (0.28 + strength * 0.22) * (6 / passes);
      for (const dir of [-1, 1]) {
        dstCtx.save();
        dstCtx.globalAlpha = Math.max(0.03, Math.min(0.32, weight * 0.55));
        dstCtx.translate(cx, cy);
        dstCtx.rotate(dir * maxAngle * f);
        dstCtx.drawImage(src, -cx, -cy, width, height);
        dstCtx.restore();
      }
    }
  } else {
    const maxZoom = strength * 0.28;
    for (let i = 1; i <= passes; i++) {
      const f = i / passes;
      const scl = 1 + maxZoom * f;
      const weight = (1 - f * 0.55) * (0.36 + strength * 0.28) * (7 / passes);
      dstCtx.save();
      dstCtx.globalAlpha = Math.max(0.04, Math.min(0.42, weight));
      dstCtx.translate(cx, cy);
      dstCtx.scale(scl, scl);
      dstCtx.drawImage(src, -cx, -cy, width, height);
      dstCtx.restore();
    }
  }
  dstCtx.restore();
}

function drawTintedChannel(
  dstCtx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  width: number,
  height: number,
  color: string,
  offsetX: number,
  offsetY: number,
  alpha: number,
) {
  fxChannel = ensureCanvas(fxChannel, width, height);
  if (!fxChannel) return;
  const cctx = fxChannel.getContext("2d");
  if (!cctx) return;

  cctx.save();
  cctx.setTransform(1, 0, 0, 1, 0, 0);
  cctx.globalCompositeOperation = "source-over";
  cctx.clearRect(0, 0, width, height);
  cctx.drawImage(src, 0, 0, width, height);
  cctx.globalCompositeOperation = "multiply";
  cctx.fillStyle = color;
  cctx.fillRect(0, 0, width, height);
  cctx.globalCompositeOperation = "destination-in";
  cctx.drawImage(src, 0, 0, width, height);
  cctx.restore();

  dstCtx.save();
  dstCtx.globalCompositeOperation = "screen";
  dstCtx.globalAlpha = alpha;
  dstCtx.drawImage(fxChannel, offsetX, offsetY, width, height);
  dstCtx.restore();
}

function applySingleEffect(
  dstCtx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  width: number,
  height: number,
  fx: LayerEffect,
  time: number,
  cacheKey?: string,
): void {
  const s = Math.max(0, Math.min(100, fx.intensity)) / 100;
  const minSide = Math.min(width, height);
  const scaleBase = minSide / 1080;
  const speed = Math.max(0.2, Math.min(3, fx.speed ?? 1));

  dstCtx.save();
  dstCtx.setTransform(1, 0, 0, 1, 0, 0);
  dstCtx.globalCompositeOperation = "source-over";
  dstCtx.globalAlpha = 1;
  dstCtx.filter = "none";
  dstCtx.clearRect(0, 0, width, height);

  switch (fx.type) {
    case "radial-blur": {
      applyRadialBlur(
        dstCtx,
        src,
        width,
        height,
        fx.mode ?? "zoom",
        fx.intensity,
        fx.centerX ?? 0.5,
        fx.centerY ?? 0.5,
      );
      break;
    }

    case "motion-blur": {
      if ((fx.motionBlurMode ?? "directional") === "trail") {
        applyFrameTrailMotionBlur(
          dstCtx,
          src,
          width,
          height,
          fx.intensity,
          fx.trailLength ?? 4,
          fx.trailDecay ?? 0.62,
          time,
          `${cacheKey ?? "global"}:${fx.id}`,
        );
      } else {
        applyDirectionalMotionBlur(dstCtx, src, width, height, fx.intensity, fx.angle ?? 0);
      }
      break;
    }

    case "gaussian-blur": {
      const px = Math.max(0.5, s * 36 * scaleBase);
      dstCtx.filter = `blur(${px.toFixed(2)}px)`;
      dstCtx.drawImage(src, 0, 0, width, height);
      break;
    }

    case "glow": {
      dstCtx.drawImage(src, 0, 0, width, height);
      const radius = Math.max(2, s * 32 * scaleBase);
      dstCtx.save();
      dstCtx.globalCompositeOperation = "screen";
      dstCtx.globalAlpha = 0.25 + s * 0.55;
      dstCtx.filter = `blur(${radius.toFixed(2)}px) brightness(${(1.05 + s * 0.35).toFixed(2)})`;
      dstCtx.drawImage(src, 0, 0, width, height);
      dstCtx.restore();
      break;
    }

    case "rgb-split": {
      const offset = Math.max(1, s * 22 * scaleBase);
      const jitter = Math.sin(time * 9 * speed) * offset * 0.16;
      const dx = offset + jitter;
      dstCtx.drawImage(src, 0, 0, width, height);
      drawTintedChannel(dstCtx, src, width, height, "#ff2a55", -dx, 0, 0.35 + s * 0.45);
      drawTintedChannel(dstCtx, src, width, height, "#00e5ff", dx, 0, 0.35 + s * 0.45);
      break;
    }

    case "shake": {
      const step = Math.floor(time * 24 * speed);
      const amp = s * 28 * scaleBase;
      const dx = (hash01(step * 1.9 + 2.3) * 2 - 1) * amp;
      const dy = (hash01(step * 3.1 + 7.7) * 2 - 1) * amp;
      const rot = (hash01(step * 4.7 + 1.1) * 2 - 1) * s * 0.04;
      const safeZoom = 1 + s * 0.08;
      dstCtx.translate(width / 2 + dx, height / 2 + dy);
      dstCtx.rotate(rot);
      dstCtx.scale(safeZoom, safeZoom);
      dstCtx.drawImage(src, -width / 2, -height / 2, width, height);
      break;
    }

    case "vhs": {
      const tStep = Math.floor(time * 18 * speed);
      const drift = (hash01(tStep * 2.1) * 2 - 1) * s * 10 * scaleBase;
      dstCtx.drawImage(src, 0, 0, width, height);

      // Horizontal tear bands
      const bandCount = Math.max(2, Math.floor(3 + s * 6));
      for (let i = 0; i < bandCount; i++) {
        const seed = tStep * 13.7 + i * 7.3;
        if (hash01(seed) > 0.35 + s * 0.45) continue;
        const by = Math.floor(hash01(seed + 1.1) * height);
        const bh = Math.max(2, Math.floor((0.01 + hash01(seed + 2.2) * 0.035) * height));
        const shift = (hash01(seed + 3.3) * 2 - 1) * s * 28 * scaleBase;
        dstCtx.drawImage(src, 0, by, width, bh, shift, by, width, bh);
      }

      // Subtle red/cyan tape bleed
      drawTintedChannel(dstCtx, src, width, height, "#ff3b6b", drift - 3 * s * scaleBase, 0, 0.16 + s * 0.22);
      drawTintedChannel(dstCtx, src, width, height, "#32e8ff", drift + 3 * s * scaleBase, 0, 0.16 + s * 0.22);

      // Scanlines
      dstCtx.save();
      dstCtx.fillStyle = `rgba(0,0,0,${(0.08 + s * 0.24).toFixed(3)})`;
      const gap = Math.max(3, Math.round(5 * Math.max(0.6, scaleBase)));
      for (let y = 0; y < height; y += gap) {
        dstCtx.fillRect(0, y, width, Math.max(1, Math.floor(gap * 0.38)));
      }
      dstCtx.restore();

      // Moving tracking bar
      const barY = ((time * 90 * speed) % (height + 40)) - 20;
      const barH = Math.max(4, Math.round(14 * scaleBase));
      dstCtx.save();
      dstCtx.fillStyle = `rgba(255,255,255,${(0.04 + s * 0.1).toFixed(3)})`;
      dstCtx.fillRect(0, barY, width, barH);
      dstCtx.restore();
      break;
    }

    case "pixelate": {
      const pixelSize = Math.max(2, Math.round(2 + s * 28 * scaleBase));
      const tw = Math.max(4, Math.floor(width / pixelSize));
      const th = Math.max(4, Math.floor(height / pixelSize));
      fxTiny = ensureCanvas(fxTiny, tw, th);
      if (fxTiny) {
        const tctx = fxTiny.getContext("2d");
        if (tctx) {
          tctx.save();
          tctx.clearRect(0, 0, tw, th);
          tctx.imageSmoothingEnabled = true;
          tctx.drawImage(src, 0, 0, tw, th);
          tctx.restore();
          dstCtx.imageSmoothingEnabled = false;
          dstCtx.drawImage(fxTiny, 0, 0, tw, th, 0, 0, width, height);
          dstCtx.imageSmoothingEnabled = true;
        }
      } else {
        dstCtx.drawImage(src, 0, 0, width, height);
      }
      break;
    }

    case "duotone": {
      const [r1, g1, b1] = parseHexRgb(fx.colorA ?? "#1e1b4b", [30, 27, 75]);
      const [r2, g2, b2] = parseHexRgb(fx.colorB ?? "#f59e0b", [245, 158, 11]);
      dstCtx.drawImage(src, 0, 0, width, height);
      try {
        const img = dstCtx.getImageData(0, 0, width, height);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] === 0) continue;
          const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
          const dr = r1 + (r2 - r1) * lum;
          const dg = g1 + (g2 - g1) * lum;
          const db = b1 + (b2 - b1) * lum;
          d[i] = d[i] + (dr - d[i]) * s;
          d[i + 1] = d[i + 1] + (dg - d[i + 1]) * s;
          d[i + 2] = d[i + 2] + (db - d[i + 2]) * s;
        }
        dstCtx.putImageData(img, 0, 0);
      } catch {
        // Fallback if canvas is tainted
      }
      break;
    }

    case "posterize": {
      const levels = Math.max(2, Math.min(12, Math.round(fx.levels ?? Math.max(2, 9 - s * 7))));
      const stepVal = 255 / Math.max(1, levels - 1);
      dstCtx.drawImage(src, 0, 0, width, height);
      try {
        const img = dstCtx.getImageData(0, 0, width, height);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] === 0) continue;
          const pr = Math.round(d[i] / stepVal) * stepVal;
          const pg = Math.round(d[i + 1] / stepVal) * stepVal;
          const pb = Math.round(d[i + 2] / stepVal) * stepVal;
          d[i] = d[i] + (pr - d[i]) * s;
          d[i + 1] = d[i + 1] + (pg - d[i + 1]) * s;
          d[i + 2] = d[i + 2] + (pb - d[i + 2]) * s;
        }
        dstCtx.putImageData(img, 0, 0);
      } catch {
        // Fallback if canvas is tainted
      }
      break;
    }

    case "vignette": {
      dstCtx.drawImage(src, 0, 0, width, height);
      const cx = width / 2;
      const cy = height / 2;
      const outerR = Math.hypot(cx, cy);
      const innerR = outerR * (0.28 + (1 - s) * 0.34);
      const grad = dstCtx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.92, s * 0.92).toFixed(3)})`);
      dstCtx.save();
      dstCtx.globalCompositeOperation = "source-atop";
      dstCtx.fillStyle = grad;
      dstCtx.fillRect(0, 0, width, height);
      dstCtx.restore();
      break;
    }

    case "grain": {
      dstCtx.drawImage(src, 0, 0, width, height);
      const tile = getGrainTile();
      if (tile) {
        dstCtx.save();
        dstCtx.globalCompositeOperation = "overlay";
        dstCtx.globalAlpha = Math.min(0.45, s * 0.42);
        const step = Math.floor(time * 24);
        const ox = Math.floor(hash01(step * 19.3) * tile.width);
        const oy = Math.floor(hash01(step * 37.1) * tile.height);
        for (let y = -oy; y < height; y += tile.height) {
          for (let x = -ox; x < width; x += tile.width) {
            dstCtx.drawImage(tile, x, y);
          }
        }
        dstCtx.restore();
      }
      break;
    }

    case "flicker": {
      const step = Math.floor(time * 20 * speed);
      const dip = hash01(step * 9.3 + 4.1) > 0.55 ? 0.25 + hash01(step * 4.7) * 0.75 : 1;
      const brightness = 1 - s * 0.55 * (1 - dip);
      dstCtx.filter = `brightness(${Math.max(0.25, brightness).toFixed(3)})`;
      dstCtx.drawImage(src, 0, 0, width, height);
      break;
    }

    case "flash": {
      dstCtx.drawImage(src, 0, 0, width, height);
      const cycle = (time * 1.4 * speed) % 1;
      const pulse = cycle < 0.22 ? Math.pow(1 - cycle / 0.22, 2) : 0;
      const alpha = pulse * s * 0.85;
      if (alpha > 0.01) {
        dstCtx.save();
        dstCtx.globalCompositeOperation = "source-atop";
        dstCtx.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
        dstCtx.fillRect(0, 0, width, height);
        dstCtx.restore();
      }
      break;
    }

    default:
      dstCtx.drawImage(src, 0, 0, width, height);
      break;
  }

  dstCtx.restore();
}

/**
 * Renders an arbitrary draw function onto an offscreen scratch canvas, runs all enabled
 * LayerEffects sequentially (ping-ponging two reusable canvases), and paints back onto `ctx`.
 * Zero extra allocations when no effects are enabled.
 */
export function drawWithLayerEffects(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  effects: LayerEffect[] | undefined,
  time: number,
  drawContent: (targetCtx: CanvasRenderingContext2D) => void,
  cacheKey?: string,
): void {
  const active = (effects ?? [])
    .filter((fx) => fx.enabled)
    .map((fx) => sampleEffectAt(fx, time))
    .filter((fx) => fx.intensity > 0.5);
  if (!active.length) {
    drawContent(ctx);
    return;
  }

  fxCanvasA = ensureCanvas(fxCanvasA, width, height);
  fxCanvasB = ensureCanvas(fxCanvasB, width, height);
  if (!fxCanvasA || !fxCanvasB) {
    drawContent(ctx);
    return;
  }

  const ctxA = fxCanvasA.getContext("2d");
  const ctxB = fxCanvasB.getContext("2d");
  if (!ctxA || !ctxB) {
    drawContent(ctx);
    return;
  }

  ctxA.save();
  ctxA.setTransform(1, 0, 0, 1, 0, 0);
  ctxA.globalAlpha = 1;
  ctxA.filter = "none";
  ctxA.globalCompositeOperation = "source-over";
  ctxA.clearRect(0, 0, width, height);
  drawContent(ctxA);
  ctxA.restore();

  let src = fxCanvasA;
  let dst = fxCanvasB;
  let dstCtx = ctxB;

  for (const fx of active) {
    applySingleEffect(dstCtx, src, width, height, fx, time, cacheKey);
    const prev = src;
    src = dst;
    dst = prev;
    dstCtx = dst === fxCanvasA ? ctxA : ctxB;
  }

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = "none";
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(src, 0, 0, width, height);
  ctx.restore();
}
