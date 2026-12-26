import { clamp, uid } from "./format";
import {
  clipSpeed,
  type BgRemovalConfig,
  type Clip,
  type TextKeyframe,
  type TransformKeyframe,
} from "./types";

const VISION_CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21";
const VISION_WASM = `${VISION_CDN}/wasm`;
const SELFIE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";
const FACE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite";

type VisionMask = {
  width: number;
  height: number;
  getAsFloat32Array: () => Float32Array;
  close?: () => void;
};

type SegmentationResult = {
  confidenceMasks?: VisionMask[];
  close?: () => void;
};

type SegmenterInstance = {
  segment: (source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement) => SegmentationResult;
  segmentForVideo: (
    source: HTMLVideoElement | HTMLCanvasElement,
    timestampMs: number,
  ) => SegmentationResult;
  setOptions?: (opts: { runningMode: "IMAGE" | "VIDEO" }) => Promise<void>;
  close?: () => void;
};

type FaceDetectionResult = {
  detections: Array<{
    categories?: Array<{ score?: number }>;
    boundingBox?: { originX: number; originY: number; width: number; height: number };
  }>;
};

type FaceDetectorInstance = {
  detect: (source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement) => FaceDetectionResult;
  close?: () => void;
};

type VisionModule = {
  FilesetResolver: { forVisionTasks: (wasmPath: string) => Promise<unknown> };
  ImageSegmenter: { createFromOptions: (vision: unknown, opts: unknown) => Promise<SegmenterInstance> };
  FaceDetector: { createFromOptions: (vision: unknown, opts: unknown) => Promise<FaceDetectorInstance> };
};

let visionPromise: Promise<VisionModule> | null = null;
let segmenterImagePromise: Promise<SegmenterInstance> | null = null;
let segmenterVideoPromise: Promise<SegmenterInstance> | null = null;
let segmenterVideoInstance: SegmenterInstance | null = null;
let faceDetectorPromise: Promise<FaceDetectorInstance> | null = null;

async function loadVisionModule(): Promise<VisionModule> {
  if (!visionPromise) {
    // Dynamic ESM CDN import keeps Next.js/Vercel builds free of heavy WASM binaries.
    visionPromise = (new Function("url", "return import(url)")(
      VISION_CDN,
    ) as Promise<VisionModule>).catch((err) => {
      visionPromise = null;
      throw err;
    });
  }
  return visionPromise;
}

export async function getImageSegmenter(): Promise<SegmenterInstance> {
  if (!segmenterImagePromise) {
    segmenterImagePromise = (async () => {
      const mod = await loadVisionModule();
      const vision = await mod.FilesetResolver.forVisionTasks(VISION_WASM);
      try {
        return await mod.ImageSegmenter.createFromOptions(vision, {
          baseOptions: { modelAssetPath: SELFIE_MODEL, delegate: "GPU" },
          runningMode: "IMAGE",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      } catch {
        return await mod.ImageSegmenter.createFromOptions(vision, {
          baseOptions: { modelAssetPath: SELFIE_MODEL, delegate: "CPU" },
          runningMode: "IMAGE",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      }
    })().catch((err) => {
      segmenterImagePromise = null;
      throw err;
    });
  }
  return segmenterImagePromise;
}

export async function getVideoSegmenter(): Promise<SegmenterInstance> {
  if (segmenterVideoInstance) return segmenterVideoInstance;
  if (!segmenterVideoPromise) {
    segmenterVideoPromise = (async () => {
      const mod = await loadVisionModule();
      const vision = await mod.FilesetResolver.forVisionTasks(VISION_WASM);
      let inst: SegmenterInstance;
      try {
        inst = await mod.ImageSegmenter.createFromOptions(vision, {
          baseOptions: { modelAssetPath: SELFIE_MODEL, delegate: "GPU" },
          runningMode: "VIDEO",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      } catch {
        inst = await mod.ImageSegmenter.createFromOptions(vision, {
          baseOptions: { modelAssetPath: SELFIE_MODEL, delegate: "CPU" },
          runningMode: "VIDEO",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      }
      segmenterVideoInstance = inst;
      return inst;
    })().catch((err) => {
      segmenterVideoPromise = null;
      throw err;
    });
  }
  return segmenterVideoPromise;
}

export function warmVideoSegmenter() {
  if (typeof window === "undefined") return;
  if (!segmenterVideoInstance && !segmenterVideoPromise) {
    void getVideoSegmenter().catch(() => {});
  }
}

export async function getFaceDetector(): Promise<FaceDetectorInstance> {
  if (!faceDetectorPromise) {
    faceDetectorPromise = (async () => {
      const mod = await loadVisionModule();
      const vision = await mod.FilesetResolver.forVisionTasks(VISION_WASM);
      try {
        return await mod.FaceDetector.createFromOptions(vision, {
          baseOptions: { modelAssetPath: FACE_MODEL, delegate: "GPU" },
          runningMode: "IMAGE",
          minDetectionConfidence: 0.45,
        });
      } catch {
        return await mod.FaceDetector.createFromOptions(vision, {
          baseOptions: { modelAssetPath: FACE_MODEL, delegate: "CPU" },
          runningMode: "IMAGE",
          minDetectionConfidence: 0.45,
        });
      }
    })().catch((err) => {
      faceDetectorPromise = null;
      throw err;
    });
  }
  return faceDetectorPromise;
}

// Reusable scratch canvases for live mask compositing (keeps GC minimal during playback).
let maskCanvas: HTMLCanvasElement | null = null;
let maskCtx: CanvasRenderingContext2D | null = null;
let fgCanvas: HTMLCanvasElement | null = null;
let fgCtx: CanvasRenderingContext2D | null = null;
let outCanvas: HTMLCanvasElement | null = null;
let outCtx: CanvasRenderingContext2D | null = null;
let lastVideoTs = 0;

function ensureScratch(w: number, h: number) {
  if (typeof document === "undefined") return null;
  if (!maskCanvas) {
    maskCanvas = document.createElement("canvas");
    maskCtx = maskCanvas.getContext("2d");
  }
  if (!fgCanvas) {
    fgCanvas = document.createElement("canvas");
    fgCtx = fgCanvas.getContext("2d");
  }
  if (!outCanvas) {
    outCanvas = document.createElement("canvas");
    outCtx = outCanvas.getContext("2d");
  }
  if (fgCanvas.width !== w || fgCanvas.height !== h) {
    fgCanvas.width = w;
    fgCanvas.height = h;
  }
  if (outCanvas.width !== w || outCanvas.height !== h) {
    outCanvas.width = w;
    outCanvas.height = h;
  }
  return { maskCanvas, maskCtx: maskCtx!, fgCanvas, fgCtx: fgCtx!, outCanvas, outCtx: outCtx! };
}

function paintConfidenceMask(
  targetCanvas: HTMLCanvasElement,
  targetCtx: CanvasRenderingContext2D,
  mask: VisionMask,
  threshold: number,
  feather: number,
  invert: boolean,
) {
  const mw = mask.width;
  const mh = mask.height;
  if (targetCanvas.width !== mw || targetCanvas.height !== mh) {
    targetCanvas.width = mw;
    targetCanvas.height = mh;
  }
  const data = mask.getAsFloat32Array();
  const img = targetCtx.createImageData(mw, mh);
  const out = img.data;
  const low = Math.max(0, threshold - Math.max(0.01, feather * 0.5));
  const high = Math.min(1, threshold + Math.max(0.01, feather * 0.5));
  const span = Math.max(0.001, high - low);

  for (let i = 0; i < data.length; i++) {
    const raw = invert ? 1 - data[i] : data[i];
    let alpha = 0;
    if (raw >= high) alpha = 255;
    else if (raw > low) {
      const t = (raw - low) / span;
      // Smoothstep curve for soft anti-aliased edges
      alpha = Math.round(t * t * (3 - 2 * t) * 255);
    }
    const p = i * 4;
    out[p] = 255;
    out[p + 1] = 255;
    out[p + 2] = 255;
    out[p + 3] = alpha;
  }
  targetCtx.putImageData(img, 0, 0);
}

function hexToRgb(hex: string): [number, number, number] {
  const raw = (hex || "#00b140").trim().replace(/^#/, "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw.padEnd(6, "0").slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return [0, 177, 64];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToCbCr(r: number, g: number, b: number): [number, number] {
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return [cb, cr];
}

/**
 * Pure non-AI pixel keying (zero downloads, zero ML models, runs at 60 fps).
 * Supports YCbCr Chroma Key with spill suppression and Luma Key (dark/bright).
 */
function applyChromaOrLumaKeyPixels(
  imgData: ImageData,
  cfg: Omit<BgRemovalConfig, "enabled">,
): void {
  const d = imgData.data;
  const engine = cfg.engine ?? "ai";
  const threshold = clamp(cfg.threshold, 0.05, 0.95);
  const feather = Math.max(0.015, clamp(cfg.feather, 0, 0.5));
  const invert = Boolean(cfg.invert);

  if (engine === "chroma") {
    const [kr, kg, kb] = hexToRgb(cfg.keyColor || "#00b140");
    const [kCb, kCr] = rgbToCbCr(kr, kg, kb);
    const keyIsGreen = kg > kr * 1.08 && kg > kb * 1.08;
    const keyIsBlue = kb > kr * 1.08 && kb > kg * 1.08;
    const spill = clamp(cfg.spill ?? 0.45, 0, 1);

    // Map threshold/feather into YCbCr color distance (0..180)
    const distLow = threshold * 110;
    const distHigh = distLow + feather * 110;
    const invSpan = 1 / Math.max(0.001, distHigh - distLow);

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const [cb, cr] = rgbToCbCr(r, g, b);
      const dc = cb - kCb;
      const dr = cr - kCr;
      const dist = Math.hypot(dc, dr);

      let keep: number;
      if (dist <= distLow) {
        keep = 0;
      } else if (dist >= distHigh) {
        keep = 1;
      } else {
        const t = (dist - distLow) * invSpan;
        keep = t * t * (3 - 2 * t);
      }

      if (invert) keep = 1 - keep;

      // Mild color-spill suppression along foreground edges
      if (spill > 0 && keep > 0 && keep < 1) {
        const s = spill * (1 - keep * 0.6);
        if (keyIsGreen) {
          const avg = (r + b) * 0.5;
          if (g > avg) d[i + 1] = Math.round(g - (g - avg) * s);
        } else if (keyIsBlue) {
          const avg = (r + g) * 0.5;
          if (b > avg) d[i + 2] = Math.round(b - (b - avg) * s);
        }
      } else if (spill > 0.25 && keep >= 1) {
        if (keyIsGreen) {
          const maxRB = Math.max(r, b);
          if (g > maxRB) d[i + 1] = Math.round(g - (g - maxRB) * spill * 0.55);
        } else if (keyIsBlue) {
          const maxRG = Math.max(r, g);
          if (b > maxRG) d[i + 2] = Math.round(b - (b - maxRG) * spill * 0.55);
        }
      }

      d[i + 3] = Math.round(d[i + 3] * keep);
    }
    return;
  }

  // Luma Key (remove dark/black or bright/white background)
  const targetBright = cfg.lumaTarget === "bright";
  const low = threshold - feather * 0.5;
  const high = threshold + feather * 0.5;
  const invSpan = 1 / Math.max(0.001, high - low);

  for (let i = 0; i < d.length; i += 4) {
    const luma = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    const score = targetBright ? 1 - luma : luma;

    let keep: number;
    if (score <= low) {
      keep = 0;
    } else if (score >= high) {
      keep = 1;
    } else {
      const t = (score - low) * invSpan;
      keep = t * t * (3 - 2 * t);
    }

    if (invert) keep = 1 - keep;
    d[i + 3] = Math.round(d[i + 3] * keep);
  }
}

/**
 * Composites a single video/image frame with background removal.
 * Supports non-AI Chroma Key / Luma Key (instant, zero downloads) AND MediaPipe AI Selfie Segmenter.
 */
export function compositeMediaWithBgRemoval(
  source: HTMLVideoElement | HTMLImageElement,
  outW: number,
  outH: number,
  cfg: BgRemovalConfig,
): HTMLCanvasElement | null {
  if (!cfg.enabled) return null;

  const isVideo = typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement;
  if (isVideo && (source.readyState < 2 || source.videoWidth < 2)) return null;
  if (!isVideo && !(source as HTMLImageElement).complete) return null;

  const engine = cfg.engine ?? "ai";
  const w = Math.max(2, Math.round(outW));
  const h = Math.max(2, Math.round(outH));
  const scratch = ensureScratch(w, h);
  if (!scratch) return null;

  // Fast non-AI path: Chroma Key or Luma Key (zero downloads, zero AI)
  if (engine === "chroma" || engine === "luma") {
    try {
      scratch.fgCtx.globalCompositeOperation = "source-over";
      scratch.fgCtx.clearRect(0, 0, w, h);
      scratch.fgCtx.drawImage(source, 0, 0, w, h);
      const imgData = scratch.fgCtx.getImageData(0, 0, w, h);
      applyChromaOrLumaKeyPixels(imgData, cfg);
      scratch.fgCtx.putImageData(imgData, 0, 0);

      scratch.outCtx.clearRect(0, 0, w, h);
      if (cfg.mode === "color") {
        scratch.outCtx.fillStyle = cfg.color || "#10b981";
        scratch.outCtx.fillRect(0, 0, w, h);
      } else if (cfg.mode === "blur") {
        const blurPx = Math.max(2, cfg.blur || 16);
        scratch.outCtx.save();
        scratch.outCtx.filter = `blur(${blurPx}px)`;
        scratch.outCtx.drawImage(source, -blurPx, -blurPx, w + blurPx * 2, h + blurPx * 2);
        scratch.outCtx.restore();
      }
      scratch.outCtx.drawImage(scratch.fgCanvas, 0, 0, w, h);
      return scratch.outCanvas;
    } catch {
      return null;
    }
  }

  // AI Selfie Segmenter path (MediaPipe)
  if (!segmenterVideoInstance) {
    warmVideoSegmenter();
    return null;
  }

  let result: SegmentationResult | null = null;
  try {
    if (isVideo) {
      const ts = Math.max(lastVideoTs + 1, Math.round(performance.now()));
      lastVideoTs = ts;
      result = segmenterVideoInstance.segmentForVideo(source, ts);
    } else {
      const ts = Math.max(lastVideoTs + 1, Math.round(performance.now()));
      lastVideoTs = ts;
      scratch.fgCtx.clearRect(0, 0, w, h);
      scratch.fgCtx.drawImage(source, 0, 0, w, h);
      result = segmenterVideoInstance.segmentForVideo(scratch.fgCanvas, ts);
    }

    const mask = result.confidenceMasks?.[0];
    if (!mask) return null;

    paintConfidenceMask(
      scratch.maskCanvas,
      scratch.maskCtx,
      mask,
      clamp(cfg.threshold, 0.05, 0.95),
      clamp(cfg.feather, 0, 0.5),
      Boolean(cfg.invert),
    );

    scratch.fgCtx.globalCompositeOperation = "source-over";
    scratch.fgCtx.clearRect(0, 0, w, h);
    scratch.fgCtx.drawImage(source, 0, 0, w, h);
    scratch.fgCtx.globalCompositeOperation = "destination-in";
    scratch.fgCtx.drawImage(scratch.maskCanvas, 0, 0, w, h);
    scratch.fgCtx.globalCompositeOperation = "source-over";

    scratch.outCtx.clearRect(0, 0, w, h);
    if (cfg.mode === "color") {
      scratch.outCtx.fillStyle = cfg.color || "#10b981";
      scratch.outCtx.fillRect(0, 0, w, h);
    } else if (cfg.mode === "blur") {
      const blurPx = Math.max(2, cfg.blur || 16);
      scratch.outCtx.save();
      scratch.outCtx.filter = `blur(${blurPx}px)`;
      scratch.outCtx.drawImage(source, -blurPx, -blurPx, w + blurPx * 2, h + blurPx * 2);
      scratch.outCtx.restore();
    }

    scratch.outCtx.drawImage(scratch.fgCanvas, 0, 0, w, h);
    return scratch.outCanvas;
  } catch {
    return null;
  } finally {
    try {
      result?.confidenceMasks?.forEach((m) => m.close?.());
      result?.close?.();
    } catch {
      // ignore close errors
    }
  }
}

/**
 * One-shot background removal for an image/overlay URL.
 * Produces a clean PNG object URL (transparent, solid color, or blurred background).
 * Uses pure non-AI pixel keying for Chroma/Luma modes, or MediaPipe AI for Selfie mode.
 */
export async function removeImageBackground(
  src: string,
  cfg: Omit<BgRemovalConfig, "enabled">,
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not load image for background removal."));
    el.src = src;
  });

  const w = Math.max(2, img.naturalWidth || 512);
  const h = Math.max(2, img.naturalHeight || 512);
  const engine = cfg.engine ?? "ai";

  const oCanvas = document.createElement("canvas");
  oCanvas.width = w;
  oCanvas.height = h;
  const oCtx = oCanvas.getContext("2d");
  if (!oCtx) throw new Error("Canvas 2D unavailable.");

  const fCanvas = document.createElement("canvas");
  fCanvas.width = w;
  fCanvas.height = h;
  const fCtx = fCanvas.getContext("2d");
  if (!fCtx) throw new Error("Canvas 2D unavailable.");

  if (engine === "chroma" || engine === "luma") {
    fCtx.drawImage(img, 0, 0, w, h);
    const imgData = fCtx.getImageData(0, 0, w, h);
    applyChromaOrLumaKeyPixels(imgData, cfg);
    fCtx.putImageData(imgData, 0, 0);

    if (cfg.mode === "color") {
      oCtx.fillStyle = cfg.color || "#10b981";
      oCtx.fillRect(0, 0, w, h);
    } else if (cfg.mode === "blur") {
      const blurPx = Math.max(2, cfg.blur || 16);
      oCtx.save();
      oCtx.filter = `blur(${blurPx}px)`;
      oCtx.drawImage(img, -blurPx, -blurPx, w + blurPx * 2, h + blurPx * 2);
      oCtx.restore();
    }
    oCtx.drawImage(fCanvas, 0, 0, w, h);

    const blob = await new Promise<Blob | null>((resolve) =>
      oCanvas.toBlob((b) => resolve(b), "image/png"),
    );
    if (!blob) throw new Error("Failed to encode cutout PNG.");
    return URL.createObjectURL(blob);
  }

  const segmenter = await getImageSegmenter();
  const result = segmenter.segment(img);

  try {
    const mask = result.confidenceMasks?.[0];
    if (!mask) throw new Error("No subject mask returned.");

    const mCanvas = document.createElement("canvas");
    const mCtx = mCanvas.getContext("2d");
    if (!mCtx) throw new Error("Canvas 2D unavailable.");
    paintConfidenceMask(
      mCanvas,
      mCtx,
      mask,
      clamp(cfg.threshold, 0.05, 0.95),
      clamp(cfg.feather, 0, 0.5),
      Boolean(cfg.invert),
    );

    fCtx.drawImage(img, 0, 0, w, h);
    fCtx.globalCompositeOperation = "destination-in";
    fCtx.drawImage(mCanvas, 0, 0, w, h);
    fCtx.globalCompositeOperation = "source-over";

    if (cfg.mode === "color") {
      oCtx.fillStyle = cfg.color || "#10b981";
      oCtx.fillRect(0, 0, w, h);
    } else if (cfg.mode === "blur") {
      const blurPx = Math.max(2, cfg.blur || 16);
      oCtx.save();
      oCtx.filter = `blur(${blurPx}px)`;
      oCtx.drawImage(img, -blurPx, -blurPx, w + blurPx * 2, h + blurPx * 2);
      oCtx.restore();
    }
    oCtx.drawImage(fCanvas, 0, 0, w, h);

    const blob = await new Promise<Blob | null>((resolve) =>
      oCanvas.toBlob((b) => resolve(b), "image/png"),
    );
    if (!blob) throw new Error("Failed to encode cutout PNG.");
    return URL.createObjectURL(blob);
  } finally {
    try {
      result.confidenceMasks?.forEach((m) => m.close?.());
      result.close?.();
    } catch {
      // ignore
    }
  }
}

export type FaceTrackSample = {
  /** Clip-local timeline time in seconds (0..clipLength). */
  time: number;
  /** Normalized center X (0..1) inside the frame. */
  x: number;
  /** Normalized center Y (0..1) inside the frame. */
  y: number;
  /** Normalized bounding-box width (0..1). */
  width: number;
  /** Normalized bounding-box height (0..1). */
  height: number;
  confidence: number;
};

function loadOffscreenVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.crossOrigin = "anonymous";
    v.playsInline = true;
    v.muted = true;
    v.preload = "auto";
    v.onloadeddata = () => resolve(v);
    v.onerror = () => reject(new Error("Could not load video for face tracking."));
    v.src = url;
    v.load();
  });
}

function seekVideo(v: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    const target = Math.max(0, Math.min(Number.isFinite(v.duration) ? v.duration - 0.02 : timeSec, timeSec));
    if (Math.abs(v.currentTime - target) < 0.015) {
      resolve();
      return;
    }
    const done = () => {
      v.removeEventListener("seeked", done);
      resolve();
    };
    v.addEventListener("seeked", done, { once: true });
    try {
      v.currentTime = target;
    } catch {
      v.removeEventListener("seeked", done);
      resolve();
    }
  });
}

export async function scanVideoForFaces(
  clip: Clip,
  opts: { sampleFps: number; smoothing: number },
  onProgress: (done: number, total: number, detected: number) => void,
  signal?: AbortSignal,
): Promise<FaceTrackSample[]> {
  if (clip.asset.kind !== "video") {
    throw new Error("Face tracking requires a video clip.");
  }

  const detector = await getFaceDetector();
  const video = await loadOffscreenVideo(clip.asset.url);

  const canvas = document.createElement("canvas");
  const maxDim = 480;
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 360;
  const scale = Math.min(1, maxDim / Math.max(vw, vh));
  canvas.width = Math.max(2, Math.round(vw * scale));
  canvas.height = Math.max(2, Math.round(vh * scale));
  const ctx = canvas.getContext("2d");

  try {
    if (!ctx) throw new Error("Canvas 2D unavailable.");
    const speed = clipSpeed(clip);
    const srcStart = Math.max(0, clip.trimStart);
    const srcEnd = Math.max(srcStart + 0.2, Math.min(clip.trimEnd, video.duration || clip.trimEnd));
    const clipLen = (srcEnd - srcStart) / speed;
    const step = 1 / clamp(opts.sampleFps, 2, 15);
    const localTimes: number[] = [];
    for (let lt = 0; lt <= clipLen - 0.02; lt += step) localTimes.push(lt);
    if (!localTimes.length || clipLen - localTimes[localTimes.length - 1] > step * 0.4) {
      localTimes.push(Math.max(0, clipLen - 0.02));
    }

    const raw: Array<FaceTrackSample | null> = [];
    let detectedCount = 0;

    for (let i = 0; i < localTimes.length; i++) {
      if (signal?.aborted) {
        const err = new Error("Face tracking cancelled.");
        err.name = "AbortError";
        throw err;
      }
      const lt = localTimes[i];
      const srcT = srcStart + lt * speed;
      await seekVideo(video, srcT);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const det = detector.detect(canvas);
      const best = det.detections
        ?.filter((d) => d.boundingBox && d.boundingBox.width > 0)
        .sort(
          (a, b) =>
            (b.boundingBox!.width * b.boundingBox!.height) -
            (a.boundingBox!.width * a.boundingBox!.height),
        )[0];

      if (best?.boundingBox) {
        detectedCount++;
        const bb = best.boundingBox;
        raw.push({
          time: Math.round(lt * 100) / 100,
          x: clamp((bb.originX + bb.width / 2) / canvas.width, 0, 1),
          y: clamp((bb.originY + bb.height / 2) / canvas.height, 0, 1),
          width: clamp(bb.width / canvas.width, 0.02, 1),
          height: clamp(bb.height / canvas.height, 0.02, 1),
          confidence: best.categories?.[0]?.score ?? 0.5,
        });
      } else {
        raw.push(null);
      }
      onProgress(i + 1, localTimes.length, detectedCount);
    }

    const valid = raw.filter((s): s is FaceTrackSample => Boolean(s));
    if (!valid.length) return [];

    // Smooth detected coordinates with exponential moving average
    const alpha = clamp(1 - opts.smoothing * 0.82, 0.12, 1);
    const smoothed: FaceTrackSample[] = [];
    let sx = valid[0].x;
    let sy = valid[0].y;
    let sw = valid[0].width;
    let sh = valid[0].height;

    for (const s of valid) {
      sx = sx + (s.x - sx) * alpha;
      sy = sy + (s.y - sy) * alpha;
      sw = sw + (s.width - sw) * alpha;
      sh = sh + (s.height - sh) * alpha;
      smoothed.push({
        time: s.time,
        x: Math.round(sx * 1000) / 1000,
        y: Math.round(sy * 1000) / 1000,
        width: Math.round(sw * 1000) / 1000,
        height: Math.round(sh * 1000) / 1000,
        confidence: s.confidence,
      });
    }
    return smoothed;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
}

/** Downsample face track to <= 24 clean keyframes so Graph Editor remains easy to edit. */
function thinSamples<T>(samples: T[], maxCount = 24): T[] {
  if (samples.length <= maxCount) return samples;
  const out: T[] = [];
  const step = (samples.length - 1) / (maxCount - 1);
  for (let i = 0; i < maxCount; i++) {
    out.push(samples[Math.round(i * step)]);
  }
  return out;
}

export function buildReframeKeyframes(
  samples: FaceTrackSample[],
  zoom = 1.25,
): TransformKeyframe[] {
  const safeZoom = clamp(zoom, 1.05, 2.5);
  // Maximum pan allowed before scaled frame edges would expose empty canvas
  const maxPan = Math.max(0, (safeZoom - 1) * 0.45);
  return thinSamples(samples, 24).map((s) => {
    const panX = clamp(0.5 - s.x, -maxPan, maxPan);
    const panY = clamp(0.45 - s.y, -maxPan, maxPan);
    return {
      id: uid("kf"),
      time: s.time,
      x: Math.round((0.5 + panX) * 1000) / 1000,
      y: Math.round((0.5 + panY) * 1000) / 1000,
      scale: safeZoom,
      rotation: 0,
      opacity: 1,
      easing: "ease-in-out",
    };
  });
}

export function buildFollowZoomKeyframes(
  samples: FaceTrackSample[],
  zoom = 1.5,
): TransformKeyframe[] {
  return buildReframeKeyframes(samples, clamp(zoom, 1.15, 2.5));
}

export function buildPinnedLayerKeyframes(
  samples: FaceTrackSample[],
  clipOffset: number,
  placement: "above" | "center" | "below",
  baseScale = 1,
  baseRotation = 0,
  baseOpacity = 1,
): TextKeyframe[] {
  return thinSamples(samples, 28).map((s) => {
    const yOffset =
      placement === "above"
        ? -Math.max(0.11, s.height * 0.78)
        : placement === "below"
          ? Math.max(0.12, s.height * 0.85)
          : 0;
    return {
      id: uid("kf"),
      time: Math.round((clipOffset + s.time) * 100) / 100,
      x: Math.round(clamp(s.x, 0.08, 0.92) * 1000) / 1000,
      y: Math.round(clamp(s.y + yOffset, 0.06, 0.94) * 1000) / 1000,
      scale: baseScale,
      rotation: baseRotation,
      opacity: baseOpacity,
      easing: "ease-in-out",
    };
  });
}
