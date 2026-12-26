import {
  DEFAULT_VIDEO_FRAME,
  PRIMARY_OVERLAY_TRACK_ID,
  PRIMARY_TEXT_TRACK_ID,
  PRIMARY_VIDEO_TRACK_ID,
  applyEasing,
  freeVideoClipLength,
  isOverlayLoopEffect,
  normalizeTracks,
  quantizeTime,
  sampleAdjustmentKeyframes,
  sampleBlurAt,
  sampleClipTransform,
  sampleEffectAt,
  sampleOverlayKeyframes,
  sampleTextKeyframes,
  type AdjustmentLayer,
  type BezierCurve,
  type BgRemovalConfig,
  type ColorGrade,
  type FreeVideoClip,
  type ImageOverlay,
  type KeyframeEasing,
  type LayerEffect,
  type OverlayAnimation,
  type PosterizeFps,
  type TextAnimation,
  type TextLayer,
  type TrackDescriptor,
  type VideoFrame,
} from "./types";
import { LOOP_EFFECTS, TICKER_EFFECTS, TYPE_EFFECTS } from "./text-animations";
import { applyRadialBlur, drawWithLayerEffects, hasActiveEffects } from "./effects";
import { compositeMediaWithBgRemoval } from "./vision-client";

export type Rect = { left: number; top: number; width: number; height: number };

export type ClipTransform = {
  flipH?: boolean;
  flipV?: boolean;
  rotate?: 0 | 90 | 180 | 270;
  zoom?: number;
  /** Keyframed horizontal center (0.5 = centered). */
  kfX?: number;
  /** Keyframed vertical center (0.5 = centered). */
  kfY?: number;
  /** Keyframed scale multiplier (1 = base). */
  kfScale?: number;
  /** Keyframed rotation in degrees (added to static rotate). */
  kfRotation?: number;
  /** Keyframed opacity (0..1). */
  kfOpacity?: number;
};

export type SelectionBox = {
  cx: number;
  cy: number;
  width: number;
  height: number;
  rotation: number; // degrees
};

export type ExtraVideoEntry = {
  clip: FreeVideoClip;
  video: HTMLVideoElement | null;
};

export type DrawableMedia = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;

function isMediaReady(media: DrawableMedia | null | undefined): media is DrawableMedia {
  if (!media) return false;
  if (typeof HTMLCanvasElement !== "undefined" && media instanceof HTMLCanvasElement) {
    return media.width > 0 && media.height > 0;
  }
  if (typeof HTMLImageElement !== "undefined" && media instanceof HTMLImageElement) {
    return media.complete && media.naturalWidth > 0;
  }
  const vid = media as HTMLVideoElement;
  return vid.readyState >= 2 && vid.videoWidth > 0;
}

function getMediaSize(media: DrawableMedia): { w: number; h: number } {
  if (typeof HTMLCanvasElement !== "undefined" && media instanceof HTMLCanvasElement) {
    return { w: media.width || 1, h: media.height || 1 };
  }
  if (typeof HTMLImageElement !== "undefined" && media instanceof HTMLImageElement) {
    return { w: media.naturalWidth || 1, h: media.naturalHeight || 1 };
  }
  const vid = media as HTMLVideoElement;
  return { w: vid.videoWidth || 1, h: vid.videoHeight || 1 };
}

export type FrameInput = {
  width: number;
  height: number;
  video: DrawableMedia | null;
  layers: TextLayer[];
  overlays?: ImageOverlay[];
  adjustmentLayers?: AdjustmentLayer[];
  /** Bottom-to-top track stack order. Defaults to [V1, IMG, T1]. */
  tracks?: TrackDescriptor[];
  /** Additional video clips placed on extra video tracks (video:1, video:2, ...). */
  extraVideos?: ExtraVideoEntry[];
  /** Optional override for painting the primary video:0 track (e.g. during transitions). */
  renderMainVideo?: (targetCtx: CanvasRenderingContext2D) => void;
  time: number;
  /** Optional clip-local time (0..clipLength) used to sample primary clip effects and posterize buckets. */
  clipTime?: number;
  videoFrame?: VideoFrame;
  clipTransform?: ClipTransform;
  /** Sampled blur radius (px at 1080 base) for the active primary video clip. */
  clipBlur?: number;
  /** Per-clip video effect stack applied to the video layer only. */
  clipEffects?: LayerEffect[];
  /** Per-clip posterize time / stop-motion fps (0/undefined = normal). */
  clipPosterizeFps?: PosterizeFps;
  /** Optional clip identity used to key the posterize frame hold cache during playback. */
  clipCacheKey?: string;
  /** Optional non-destructive background removal configuration for the active clip. */
  clipBgRemoval?: BgRemovalConfig;
  /** Preview-only: draw layers outside their time window faintly. */
  ghostInactive?: boolean;
};

function mergeBlurFilter(baseFilter: string | undefined, blurPx: number, width: number, height: number): string {
  const parts: string[] = [];
  if (baseFilter && baseFilter !== "none") parts.push(baseFilter);
  if (blurPx > 0.25) {
    const scaled = blurPx * (Math.min(width, height) / 1080);
    if (scaled > 0.2) parts.push(`blur(${scaled.toFixed(2)}px)`);
  }
  return parts.length ? parts.join(" ") : "none";
}

/** Paints the project background (solid color, blurred video copy, or custom image) once at the bottom of the track stack. */
export function drawBackgroundLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  frame?: VideoFrame,
  video?: DrawableMedia | null,
) {
  const settings = frame ?? DEFAULT_VIDEO_FRAME;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = "none";
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = settings.background === "solid" ? settings.backgroundColor || "#101012" : "#0b0b0c";
  ctx.fillRect(0, 0, width, height);

  const colorFilter = buildColorFilter(settings.color);

  if (settings.background === "image" && settings.backgroundImage) {
    const bgImg = getCachedOverlayImage(settings.backgroundImage);
    if (bgImg) {
      const iw = bgImg.naturalWidth || 1;
      const ih = bgImg.naturalHeight || 1;
      const fit = settings.backgroundFit ?? "cover";
      const scale =
        fit === "contain"
          ? Math.min(width / iw, height / ih)
          : Math.max(width / iw, height / ih) * (settings.blur > 0.5 ? 1.06 : 1);
      const dw = iw * scale;
      const dh = ih * scale;
      ctx.save();
      const filter = mergeBlurFilter(colorFilter, settings.blur, width, height);
      if (filter !== "none") ctx.filter = filter;
      ctx.drawImage(bgImg, (width - dw) / 2, (height - dh) / 2, dw, dh);
      ctx.restore();
    }
    const dim = Math.min(0.85, Math.max(0, settings.backgroundDim));
    if (dim > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${dim})`;
      ctx.fillRect(0, 0, width, height);
    }
  } else if (settings.background === "blur" && isMediaReady(video)) {
    const { w: vw, h: vh } = getMediaSize(video);
    const bgScale = Math.max(width / vw, height / vh) * 1.15;
    const bw = vw * bgScale;
    const bh = vh * bgScale;
    ctx.save();
    ctx.globalAlpha = 0.8;
    const filter = mergeBlurFilter(colorFilter, settings.blur, width, height);
    if (filter !== "none") ctx.filter = filter;
    ctx.drawImage(video, (width - bw) / 2, (height - bh) / 2, bw, bh);
    ctx.restore();
    const dim = Math.min(0.85, Math.max(0, settings.backgroundDim));
    if (dim > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${dim})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  ctx.restore();
}

function drawFreeVideoClip(
  ctx: CanvasRenderingContext2D,
  entry: ExtraVideoEntry,
  width: number,
  height: number,
  time: number,
  frame?: VideoFrame,
) {
  const { clip, video } = entry;
  if (!video || video.readyState < 2 || video.videoWidth <= 0) return;
  const len = freeVideoClipLength(clip);
  if (time < clip.start - 1e-3 || time > clip.start + len + 1e-3) return;
  const localTime = Math.max(0, Math.min(len, time - clip.start));
  const qTime = quantizeTime(localTime, clip.posterizeFps);
  const blurPx = sampleBlurAt(clip.blur, clip.blurKeyframes, qTime);
  const tr = sampleClipTransform(
    { x: 0.5, y: 0.5, scale: clip.zoom ?? 1, rotation: 0, opacity: clip.opacity ?? 1 },
    clip.transformKeyframes,
    qTime,
  );
  const opacity = Math.min(1, Math.max(0, tr.opacity));
  if (opacity <= 0.001) return;

  const paint = (vCtx: CanvasRenderingContext2D) => {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const baseRot = clip.rotate ?? 0;
    const totalRot = baseRot + tr.rotation;
    const rotated90 = baseRot === 90 || baseRot === 270;
    const effW = rotated90 ? vh : vw;
    const effH = rotated90 ? vw : vh;
    const contained = (frame?.background ?? "crop") !== "crop";
    const baseScale = contained
      ? Math.min(width / effW, height / effH)
      : Math.max(width / effW, height / effH);
    const scale = baseScale * Math.max(0.15, tr.scale);
    const drawW = vw * scale;
    const drawH = vh * scale;
    const cx = width / 2 + (tr.x - 0.5) * width;
    const cy = height / 2 + (tr.y - 0.5) * height;

    vCtx.save();
    vCtx.globalAlpha *= opacity;
    const filter = mergeBlurFilter(undefined, blurPx, width, height);
    if (filter !== "none") vCtx.filter = filter;
    vCtx.translate(cx, cy);
    if (totalRot) vCtx.rotate((totalRot * Math.PI) / 180);
    const sx = clip.flipH ? -1 : 1;
    const sy = clip.flipV ? -1 : 1;
    if (sx !== 1 || sy !== 1) vCtx.scale(sx, sy);
    vCtx.drawImage(video, -drawW / 2, -drawH / 2, drawW, drawH);
    vCtx.restore();
  };

  drawWithLayerEffects(ctx, width, height, clip.effects, qTime, paint, `extra:${clip.id}`);
}

// Lightweight in-memory image cache for overlays & stickers so preview + export stay synchronous after load.
const overlayImageCache = new Map<string, HTMLImageElement>();
const overlayImagePromises = new Map<string, Promise<HTMLImageElement | null>>();

export function getCachedOverlayImage(src: string): HTMLImageElement | null {
  if (typeof Image === "undefined" || !src) return null;
  const cached = overlayImageCache.get(src);
  if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = src;
  overlayImageCache.set(src, img);
  return null;
}

export function ensureOverlayImage(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === "undefined" || !src) return Promise.resolve(null);
  const existing = overlayImageCache.get(src);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  const inflight = overlayImagePromises.get(src);
  if (inflight) return inflight;
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = existing ?? new Image();
    img.crossOrigin = "anonymous";
    const done = (ok: boolean) => {
      overlayImagePromises.delete(src);
      resolve(ok && img.naturalWidth > 0 ? img : null);
    };
    img.onload = () => done(true);
    img.onerror = () => done(false);
    if (!existing) {
      img.src = src;
      overlayImageCache.set(src, img);
    }
  });
  overlayImagePromises.set(src, promise);
  return promise;
}

export function buildColorFilter(color?: ColorGrade): string {
  if (!color) return "none";
  const b = 1 + (color.brightness ?? 0) / 100;
  const c = 1 + (color.contrast ?? 0) / 100;
  const s = Math.max(0, 1 + (color.saturation ?? 0) / 100);
  if (Math.abs(b - 1) < 0.005 && Math.abs(c - 1) < 0.005 && Math.abs(s - 1) < 0.005) {
    return "none";
  }
  return `brightness(${b.toFixed(3)}) contrast(${c.toFixed(3)}) saturate(${s.toFixed(3)})`;
}

// Reusable offscreen scratch canvases for Adjustment Layer compositing (avoids per-frame GC churn).
let adjScratchA: HTMLCanvasElement | null = null;
let adjScratchB: HTMLCanvasElement | null = null;
let adjPosterizeCache: HTMLCanvasElement | null = null;
let clipPosterizeCache: HTMLCanvasElement | null = null;
let clipPosterizeKey = "";

function ensureScratchCanvas(existing: HTMLCanvasElement | null, width: number, height: number) {
  if (typeof document === "undefined") return null;
  const c = existing ?? document.createElement("canvas");
  if (c.width !== width || c.height !== height) {
    c.width = width;
    c.height = height;
  }
  return c;
}

/**
 * Renders the full lower stack (video, overlays, text) through any active Premiere-style
 * Adjustment Layers using offscreen compositing. When no adjustment layer is active at
 * `time`, renders directly onto `ctx` with zero extra allocations.
 */
export function renderWithAdjustmentLayers(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  adjustmentLayers: AdjustmentLayer[] | undefined,
  time: number,
  renderBase: (targetCtx: CanvasRenderingContext2D) => void,
) {
  const active = (adjustmentLayers ?? []).filter(
    (adj) => !adj.hidden && time >= adj.start - 1e-3 && time <= adj.end + 1e-3,
  );
  if (!active.length) {
    renderBase(ctx);
    return;
  }

  adjScratchA = ensureScratchCanvas(adjScratchA, width, height);
  adjScratchB = ensureScratchCanvas(adjScratchB, width, height);
  if (!adjScratchA || !adjScratchB) {
    renderBase(ctx);
    return;
  }

  const ctxA = adjScratchA.getContext("2d");
  const ctxB = adjScratchB.getContext("2d");
  if (!ctxA || !ctxB) {
    renderBase(ctx);
    return;
  }

  ctxA.save();
  ctxA.setTransform(1, 0, 0, 1, 0, 0);
  ctxA.globalAlpha = 1;
  ctxA.filter = "none";
  ctxA.clearRect(0, 0, width, height);
  renderBase(ctxA);
  ctxA.restore();

  let src = adjScratchA;
  let dst = adjScratchB;
  let dstCtx = ctxB;

  for (const layer of active) {
    const qTime = quantizeTime(time, layer.posterizeFps);
    const adj = sampleAdjustmentKeyframes(layer, qTime);
    const filterParts: string[] = [];
    if (adj.blur > 0.25) {
      const radius = adj.blur * (Math.min(width, height) / 1080);
      filterParts.push(`blur(${radius.toFixed(2)}px)`);
    }
    const colorFilter = buildColorFilter(adj.color);
    if (colorFilter !== "none") {
      filterParts.push(colorFilter);
    }

    dstCtx.save();
    dstCtx.setTransform(1, 0, 0, 1, 0, 0);
    dstCtx.globalAlpha = 1;
    dstCtx.filter = "none";
    dstCtx.clearRect(0, 0, width, height);
    dstCtx.fillStyle = "#0b0b0c";
    dstCtx.fillRect(0, 0, width, height);

    dstCtx.save();
    dstCtx.globalAlpha = Math.max(0, Math.min(1, adj.opacity));
    if (filterParts.length) {
      dstCtx.filter = filterParts.join(" ");
    }
    const cx = width / 2 + adj.offsetX * width;
    const cy = height / 2 + adj.offsetY * height;
    const scl = Math.max(0.1, adj.scale);
    dstCtx.translate(cx, cy);
    if (Math.abs(adj.rotation) > 0.05) {
      dstCtx.rotate((adj.rotation * Math.PI) / 180);
    }
    dstCtx.scale(scl, scl);
    dstCtx.drawImage(src, -width / 2, -height / 2, width, height);
    dstCtx.restore();

    // Temperature, matte fade, radial vignette, and animated film grain on top.
    drawColorOverlays(dstCtx, width, height, adj.color, qTime);

    // Keyframed Radial Blur (Zoom or Spin + Center X/Y) directly on the Adjustment Layer pass.
    if (adj.radialBlurAmount > 0.5) {
      const tempSwap = ensureScratchCanvas(adjPosterizeCache, width, height);
      if (tempSwap) {
        adjPosterizeCache = tempSwap;
        const pCtx = tempSwap.getContext("2d");
        if (pCtx) {
          pCtx.save();
          pCtx.setTransform(1, 0, 0, 1, 0, 0);
          pCtx.clearRect(0, 0, width, height);
          pCtx.drawImage(dst, 0, 0, width, height);
          pCtx.restore();
          applyRadialBlur(
            dstCtx,
            tempSwap,
            width,
            height,
            adj.radialBlurMode,
            adj.radialBlurAmount,
            adj.radialBlurCenterX,
            adj.radialBlurCenterY,
          );
        }
      }
    }

    // Optional Video Effect Library stack attached to the Adjustment Layer.
    if (hasActiveEffects(layer.effects, qTime)) {
      const tempSwap = ensureScratchCanvas(adjPosterizeCache, width, height);
      if (tempSwap) {
        adjPosterizeCache = tempSwap;
        const pCtx = tempSwap.getContext("2d");
        if (pCtx) {
          pCtx.save();
          pCtx.setTransform(1, 0, 0, 1, 0, 0);
          pCtx.clearRect(0, 0, width, height);
          pCtx.drawImage(dst, 0, 0, width, height);
          pCtx.restore();
          dstCtx.clearRect(0, 0, width, height);
          drawWithLayerEffects(
            dstCtx,
            width,
            height,
            layer.effects,
            qTime,
            (fxCtx) => {
              fxCtx.drawImage(tempSwap, 0, 0, width, height);
            },
            `adj:${layer.id}`,
          );
        }
      }
    }
    dstCtx.restore();

    const prevSrc = src;
    src = dst;
    dst = prevSrc;
    dstCtx = dst === adjScratchA ? ctxA : ctxB;
  }

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(src, 0, 0, width, height);
  ctx.restore();
}

export function drawFrame(ctx: CanvasRenderingContext2D, input: FrameInput) {
  renderWithAdjustmentLayers(
    ctx,
    input.width,
    input.height,
    input.adjustmentLayers,
    input.time,
    (targetCtx) => {
      // Paint project background (custom image / blurred video / solid) once underneath all tracks.
      drawBackgroundLayer(targetCtx, input.width, input.height, input.videoFrame, input.video);

      const orderedTracks = normalizeTracks(input.tracks);
      for (const track of orderedTracks) {
        if (track.hidden) continue;
        if (track.kind === "video") {
          if (track.id === PRIMARY_VIDEO_TRACK_ID) {
            if (input.renderMainVideo) {
              input.renderMainVideo(targetCtx);
            } else {
              drawVideoScene(
                targetCtx,
                input.video,
                input.width,
                input.height,
                input.videoFrame,
                input.clipTransform,
                input.clipTime ?? input.time,
                input.clipEffects,
                input.clipPosterizeFps,
                input.clipCacheKey,
                Boolean(input.ghostInactive),
                true,
                input.clipBlur ?? 0,
                input.clipBgRemoval,
              );
            }
          } else if (input.extraVideos?.length) {
            for (const entry of input.extraVideos) {
              if (entry.clip.trackId === track.id) {
                drawFreeVideoClip(targetCtx, entry, input.width, input.height, input.time, input.videoFrame);
              }
            }
          }
        } else if (track.kind === "overlay" && input.overlays?.length) {
          const trackOverlays = input.overlays.filter(
            (o) => (o.trackId ?? PRIMARY_OVERLAY_TRACK_ID) === track.id,
          );
          if (trackOverlays.length) {
            drawOverlays(targetCtx, trackOverlays, input.width, input.height, input.time, input.ghostInactive);
          }
        } else if (track.kind === "text" && input.layers.length) {
          const trackLayers = input.layers.filter(
            (l) => (l.trackId ?? PRIMARY_TEXT_TRACK_ID) === track.id,
          );
          if (trackLayers.length) {
            drawLayers(targetCtx, trackLayers, input.width, input.height, input.time, input.ghostInactive);
          }
        }
      }
    },
  );
}

/** Background + framed video + color grade + finishing FX only, without text/overlays. */
export function drawVideoScene(
  ctx: CanvasRenderingContext2D,
  video: DrawableMedia | null,
  width: number,
  height: number,
  frame?: VideoFrame,
  clipTransform?: ClipTransform,
  time = 0,
  clipEffects?: LayerEffect[],
  clipPosterizeFps?: PosterizeFps,
  clipCacheKey?: string,
  alwaysRefresh = false,
  skipBg = false,
  clipBlur = 0,
  clipBgRemoval?: BgRemovalConfig,
) {
  const qTime = quantizeTime(time, clipPosterizeFps);
  const paintVideo = (vCtx: CanvasRenderingContext2D) => {
    vCtx.save();
    if (!skipBg) {
      vCtx.clearRect(0, 0, width, height);
      vCtx.fillStyle = "#0b0b0c";
      vCtx.fillRect(0, 0, width, height);
    }

    if (isMediaReady(video)) {
      let sourceForDraw: DrawableMedia = video;
      if (
        clipBgRemoval?.enabled &&
        !(typeof HTMLCanvasElement !== "undefined" && video instanceof HTMLCanvasElement)
      ) {
        const size = getMediaSize(video);
        const cap = 720;
        const scale = Math.min(1, cap / Math.max(size.w, size.h));
        const cut = compositeMediaWithBgRemoval(
          video as HTMLVideoElement | HTMLImageElement,
          Math.max(2, Math.round(size.w * scale)),
          Math.max(2, Math.round(size.h * scale)),
          clipBgRemoval,
        );
        if (cut) sourceForDraw = cut;
      }
      drawVideo(vCtx, sourceForDraw, width, height, frame, clipTransform, { skipBg, blurPx: clipBlur });
    }
    if (frame?.color) {
      drawColorOverlays(vCtx, width, height, frame.color, qTime);
    }
    vCtx.restore();
  };

  // Hold the quantized frame when posterizeFps is active during live playback so video steps cleanly at 12/8/6 fps without seek jitter.
  if (
    !skipBg &&
    clipPosterizeFps &&
    clipPosterizeFps > 0 &&
    !alwaysRefresh &&
    isMediaReady(video)
  ) {
    const bucket = Math.floor(Math.max(0, time) * clipPosterizeFps);
    const trTag = clipTransform
      ? `${(clipTransform.kfX ?? 0.5).toFixed(2)},${(clipTransform.kfY ?? 0.5).toFixed(2)},${(clipTransform.kfScale ?? 1).toFixed(2)},${(clipTransform.kfRotation ?? 0).toFixed(1)},${(clipTransform.kfOpacity ?? 1).toFixed(2)}`
      : "";
    const fxTag = hasActiveEffects(clipEffects, qTime)
      ? clipEffects!
          .map((e) => {
            const s = sampleEffectAt(e, qTime);
            return `${s.type}:${s.enabled ? 1 : 0}:${Math.round(s.intensity)}:${(s.centerX ?? 0.5).toFixed(2)}:${(s.centerY ?? 0.5).toFixed(2)}:${Math.round(s.angle ?? 0)}:${s.trailLength ?? 4}:${(s.speed ?? 1).toFixed(1)}:${s.levels ?? 0}`;
          })
          .join(",")
      : "";
    const fallbackSrc =
      typeof HTMLImageElement !== "undefined" && video instanceof HTMLImageElement
        ? video.currentSrc || video.src
        : (video as HTMLVideoElement).currentSrc;
    const cacheKey = `${clipCacheKey ?? fallbackSrc}|${width}x${height}|${clipPosterizeFps}|${bucket}|${Math.round(clipBlur)}|${trTag}|${fxTag}`;
    clipPosterizeCache = ensureScratchCanvas(clipPosterizeCache, width, height);
    if (clipPosterizeCache) {
      if (clipPosterizeKey !== cacheKey) {
        const cCtx = clipPosterizeCache.getContext("2d");
        if (cCtx) {
          cCtx.save();
          cCtx.setTransform(1, 0, 0, 1, 0, 0);
          cCtx.globalAlpha = 1;
          cCtx.filter = "none";
          cCtx.clearRect(0, 0, width, height);
          drawWithLayerEffects(
            cCtx,
            width,
            height,
            clipEffects,
            qTime,
            paintVideo,
            `clip:${clipCacheKey ?? "main"}`,
          );
          cCtx.restore();
          clipPosterizeKey = cacheKey;
        }
      }
      ctx.save();
      ctx.drawImage(clipPosterizeCache, 0, 0, width, height);
      ctx.restore();
      return;
    }
  }

  // Keep key cleared when not posterizing so returning to a bucket refreshes cleanly.
  if (!clipPosterizeFps) {
    clipPosterizeKey = "";
  }

  drawWithLayerEffects(
    ctx,
    width,
    height,
    clipEffects,
    qTime,
    paintVideo,
    `clip:${clipCacheKey ?? "main"}`,
  );
}

type OverlayAnimTransform = {
  opacity: number;
  scale: number;
  dx: number;
  dy: number;
  rotation: number;
};

function applyOverlayOneShot(
  effect: OverlayAnimation,
  progress: number,
  width: number,
  height: number,
  isExit: boolean,
  easing?: KeyframeEasing,
  bezier?: BezierCurve,
): OverlayAnimTransform {
  const p = Math.max(0, Math.min(1, progress));
  const e = easing ? applyEasing(p, easing, bezier) : easeOutCubic(p);
  const alphaE = Math.max(0, Math.min(1, e));
  const inv = 1 - e;
  const dist = Math.min(width, height) * 0.18;
  const dir = isExit ? -1 : 1;

  switch (effect) {
    case "fade":
      return { opacity: alphaE, scale: 1, dx: 0, dy: 0, rotation: 0 };
    case "pop": {
      const curve = easing ? e : isExit ? e : easeOutBack(p);
      const s = isExit && !easing ? 0.35 + 0.65 * curve : 0.25 + 0.75 * curve;
      return { opacity: Math.min(1, p * 2.2), scale: Math.max(0.05, s), dx: 0, dy: 0, rotation: 0 };
    }
    case "bounce-in": {
      const b = easing ? e : isExit ? e : easeOutBounce(p);
      return { opacity: Math.min(1, p * 2.5), scale: Math.max(0.05, 0.4 + 0.6 * b), dx: 0, dy: -(1 - b) * dist * 0.7, rotation: 0 };
    }
    case "zoom-in":
      return { opacity: Math.min(1, p * 1.8), scale: Math.max(0.05, 0.4 + 0.6 * e), dx: 0, dy: 0, rotation: 0 };
    case "zoom-out":
      return { opacity: Math.min(1, p * 1.8), scale: Math.max(0.05, 1.7 - 0.7 * e), dx: 0, dy: 0, rotation: 0 };
    case "slide-up":
      return { opacity: Math.min(1, p * 1.9), scale: 1, dx: 0, dy: inv * dist * dir, rotation: 0 };
    case "slide-down":
      return { opacity: Math.min(1, p * 1.9), scale: 1, dx: 0, dy: -inv * dist * dir, rotation: 0 };
    case "slide-left":
      return { opacity: Math.min(1, p * 1.9), scale: 1, dx: inv * dist * dir, dy: 0, rotation: 0 };
    case "slide-right":
      return { opacity: Math.min(1, p * 1.9), scale: 1, dx: -inv * dist * dir, dy: 0, rotation: 0 };
    case "spin-in":
      return {
        opacity: Math.min(1, p * 2),
        scale: Math.max(0.05, 0.25 + 0.75 * e),
        dx: 0,
        dy: 0,
        rotation: -inv * 180 * dir,
      };
    case "drop-in": {
      const b = easing ? e : isExit ? e : easeOutBounce(p);
      return { opacity: Math.min(1, p * 2.4), scale: 1, dx: 0, dy: -(1 - b) * dist * 1.25 * dir, rotation: 0 };
    }
    default:
      return { opacity: 1, scale: 1, dx: 0, dy: 0, rotation: 0 };
  }
}

function overlayAnimationTransform(
  overlay: ImageOverlay,
  time: number,
  width: number,
  height: number,
): OverlayAnimTransform {
  const out: OverlayAnimTransform = { opacity: 1, scale: 1, dx: 0, dy: 0, rotation: 0 };
  const clipDur = Math.max(0.1, overlay.end - overlay.start);
  const animDur = Math.min(Math.max(0.12, overlay.animDuration ?? 0.4), clipDur * 0.48);
  const elapsed = Math.max(0, time - overlay.start);
  const remaining = Math.max(0, overlay.end - time);
  const enter = overlay.enter ?? "none";
  const exit = overlay.exit ?? "none";

  if (isOverlayLoopEffect(enter)) {
    const speed = Math.max(0.4, Math.min(3, overlay.loopSpeed ?? 1));
    const phase = elapsed * speed * Math.PI * 2;
    const minSide = Math.min(width, height);
    switch (enter) {
      case "pulse":
        out.scale *= 1 + Math.sin(phase * 0.9) * 0.09;
        break;
      case "float":
        out.dy += Math.sin(phase * 0.55) * minSide * 0.022;
        break;
      case "shake":
        out.dx += Math.sin(phase * 3.8) * minSide * 0.011;
        out.rotation += Math.cos(phase * 3.8) * 1.8;
        break;
      case "swing":
        out.rotation += Math.sin(phase * 0.7) * 9;
        break;
      case "blink": {
        const wave = Math.sin(phase * 1.1);
        out.opacity *= wave > -0.25 ? 1 : 0.25;
        break;
      }
      case "heartbeat": {
        const cyc = (elapsed * speed * 1.05) % 1;
        const beat =
          cyc < 0.14
            ? Math.sin((cyc / 0.14) * Math.PI) * 0.16
            : cyc >= 0.2 && cyc < 0.34
              ? Math.sin(((cyc - 0.2) / 0.14) * Math.PI) * 0.1
              : 0;
        out.scale *= 1 + beat;
        break;
      }
      case "jiggle":
        out.rotation += Math.sin(phase * 2.1) * 5.5;
        out.scale *= 1 + Math.abs(Math.sin(phase * 2.1)) * 0.04;
        break;
    }
  } else if (enter !== "none" && elapsed < animDur) {
    const tr = applyOverlayOneShot(
      enter,
      elapsed / animDur,
      width,
      height,
      false,
      overlay.enterEasing,
      overlay.enterBezier,
    );
    out.opacity *= tr.opacity;
    out.scale *= tr.scale;
    out.dx += tr.dx;
    out.dy += tr.dy;
    out.rotation += tr.rotation;
  }

  if (exit !== "none" && !isOverlayLoopEffect(exit) && remaining < animDur) {
    const tr = applyOverlayOneShot(
      exit,
      remaining / animDur,
      width,
      height,
      true,
      overlay.exitEasing,
      overlay.exitBezier,
    );
    out.opacity *= tr.opacity;
    out.scale *= tr.scale;
    out.dx += tr.dx;
    out.dy += tr.dy;
    out.rotation += tr.rotation;
  }

  return out;
}

/** Image, logo, and sticker overlays painted between video and text layers. */
export function drawOverlays(
  ctx: CanvasRenderingContext2D,
  overlays: ImageOverlay[],
  width: number,
  height: number,
  time: number,
  ghostInactive?: boolean,
) {
  ctx.save();
  for (const overlay of overlays) {
    if (overlay.hidden) continue;
    const active = time >= overlay.start - 1e-3 && time <= overlay.end + 1e-3;
    if (!active && !ghostInactive) continue;
    const img = getCachedOverlayImage(overlay.src);
    if (!img) continue;
    const qTime = quantizeTime(time, overlay.posterizeFps);
    const sampled = sampleOverlayKeyframes(overlay, qTime);
    const anim = active
      ? overlayAnimationTransform(overlay, qTime, width, height)
      : { opacity: 1, scale: 1, dx: 0, dy: 0, rotation: 0 };
    const alpha =
      Math.min(1, Math.max(0, sampled.opacity * anim.opacity)) * (active ? 1 : 0.28);
    if (alpha <= 0.001) continue;

    const minSide = Math.min(width, height);
    const aspect = overlay.aspect && overlay.aspect > 0 ? overlay.aspect : img.naturalWidth / Math.max(1, img.naturalHeight);
    const baseW = minSide * (overlay.baseSize ?? 0.28);
    const w = baseW * Math.max(0.05, sampled.scale * anim.scale);
    const h = w / Math.max(0.1, aspect);
    const cx = sampled.x * width + anim.dx;
    const cy = sampled.y * height + anim.dy;
    const rot = sampled.rotation + anim.rotation;

    const blurPx = sampleBlurAt(overlay.blur, overlay.blurKeyframes, qTime);
    const drawSingle = (oCtx: CanvasRenderingContext2D) => {
      oCtx.save();
      oCtx.globalAlpha *= alpha;
      const filter = mergeBlurFilter(undefined, blurPx, width, height);
      if (filter !== "none") oCtx.filter = filter;
      oCtx.translate(cx, cy);
      if (rot) oCtx.rotate((rot * Math.PI) / 180);
      oCtx.drawImage(img, -w / 2, -h / 2, w, h);
      oCtx.restore();
    };
    drawWithLayerEffects(ctx, width, height, overlay.effects, qTime, drawSingle, `ov:${overlay.id}`);
  }
  ctx.restore();
}

/** Text layers only, painted over whatever is already on the canvas. */
export function drawLayers(
  ctx: CanvasRenderingContext2D,
  layers: TextLayer[],
  width: number,
  height: number,
  time: number,
  ghostInactive?: boolean,
) {
  ctx.save();
  for (const layer of layers) {
    if (layer.hidden) continue;
    const active = isLayerActive(layer, time);
    if (!active && !ghostInactive) continue;
    const qTime = quantizeTime(time, layer.posterizeFps);
    const kf = sampleTextKeyframes(layer, qTime);
    const blurPx = sampleBlurAt(layer.blur, layer.blurKeyframes, qTime);
    const filter = mergeBlurFilter(undefined, blurPx, width, height);
    const positioned: TextLayer =
      layer.keyframes && layer.keyframes.length > 0
        ? { ...layer, x: kf.x, y: kf.y }
        : layer;
    const kfOpacity = Math.min(1, Math.max(0, kf.opacity));
    const kfScale = Math.max(0.1, kf.scale);
    const kfRotation = kf.rotation ?? layer.rotation ?? 0;

    if (!active) {
      drawWithLayerEffects(
        ctx,
        width,
        height,
        layer.effects,
        qTime,
        (tCtx) => {
          tCtx.save();
          if (filter !== "none") tCtx.filter = filter;
          drawTextLayer(tCtx, positioned, width, height, 0.32 * kfOpacity, {
            alpha: 1,
            scale: kfScale,
            offsetY: 0,
            rotation: kfRotation,
          });
          tCtx.restore();
        },
        `txt:${layer.id}`,
      );
      continue;
    }
    const animation = layerAnimation(layer, qTime, height);
    const combinedAlpha = animation.alpha * kfOpacity;
    if (combinedAlpha <= 0.001) continue;
    drawWithLayerEffects(
      ctx,
      width,
      height,
      layer.effects,
      qTime,
      (tCtx) => {
        tCtx.save();
        if (filter !== "none") tCtx.filter = filter;
        drawTextLayer(tCtx, positioned, width, height, 1, {
          ...animation,
          alpha: combinedAlpha,
          scale: animation.scale * kfScale,
          rotation: kfRotation,
        });
        tCtx.restore();
      },
      `txt:${layer.id}`,
    );
  }
  ctx.restore();
}

// Reusable grain tile canvas to avoid per-frame allocations.
let grainCanvas: HTMLCanvasElement | null = null;
function getGrainCanvas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (grainCanvas) return grainCanvas;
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
  grainCanvas = c;
  return c;
}

export function drawColorOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  color: ColorGrade,
  time: number,
) {
  // Temperature wash (warm orange / cool blue)
  const temp = color.temperature ?? 0;
  if (Math.abs(temp) > 1) {
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    const strength = Math.min(0.45, Math.abs(temp) / 220);
    ctx.fillStyle = temp > 0 ? `rgba(255, 164, 68, ${strength})` : `rgba(80, 170, 255, ${strength})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Matte fade lift
  const fade = color.fade ?? 0;
  if (fade > 1) {
    ctx.save();
    ctx.globalCompositeOperation = "lighten";
    ctx.fillStyle = `rgba(38, 36, 42, ${Math.min(0.65, fade / 120)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Radial vignette
  const vignette = color.vignette ?? 0;
  if (vignette > 1) {
    ctx.save();
    const cx = width / 2;
    const cy = height / 2;
    const outerR = Math.hypot(cx, cy);
    const innerR = outerR * (0.35 + (1 - vignette / 100) * 0.28);
    const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, (vignette / 100) * 0.85)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Animated film grain (shifts offset deterministically per frame)
  const grain = color.grain ?? 0;
  if (grain > 1) {
    const tile = getGrainCanvas();
    if (tile) {
      ctx.save();
      ctx.globalCompositeOperation = "overlay";
      ctx.globalAlpha = Math.min(0.38, (grain / 100) * 0.34);
      const step = Math.floor(time * 24);
      const ox = Math.floor(hash01(step * 17.3) * tile.width);
      const oy = Math.floor(hash01(step * 31.7) * tile.height);
      for (let y = -oy; y < height; y += tile.height) {
        for (let x = -ox; x < width; x += tile.width) {
          ctx.drawImage(tile, x, y);
        }
      }
      ctx.restore();
    }
  }
}

function drawVideo(
  ctx: CanvasRenderingContext2D,
  video: DrawableMedia,
  width: number,
  height: number,
  frame?: VideoFrame,
  clipTransform?: ClipTransform,
  options?: { skipBg?: boolean; blurPx?: number },
) {
  const settings = frame ?? DEFAULT_VIDEO_FRAME;
  const { w: vw, h: vh } = getMediaSize(video);
  const blurry = settings.background === "blur";
  const contained = settings.background !== "crop";
  const filterStr = buildColorFilter(settings.color);
  const skipBg = Boolean(options?.skipBg);
  const blurPx = options?.blurPx ?? 0;

  if (!skipBg && settings.background === "solid") {
    ctx.fillStyle = settings.backgroundColor || "#101012";
    ctx.fillRect(0, 0, width, height);
  }

  if (!skipBg && settings.background === "image" && settings.backgroundImage) {
    const bgImg = getCachedOverlayImage(settings.backgroundImage);
    if (bgImg) {
      const iw = bgImg.naturalWidth || 1;
      const ih = bgImg.naturalHeight || 1;
      const fit = settings.backgroundFit ?? "cover";
      const bgScale =
        fit === "contain"
          ? Math.min(width / iw, height / ih)
          : Math.max(width / iw, height / ih) * (settings.blur > 0.5 ? 1.06 : 1);
      const dw = iw * bgScale;
      const dh = ih * bgScale;
      ctx.save();
      const bgFilter = mergeBlurFilter(filterStr, settings.blur, width, height);
      if (bgFilter !== "none") ctx.filter = bgFilter;
      ctx.drawImage(bgImg, (width - dw) / 2, (height - dh) / 2, dw, dh);
      ctx.restore();
    }
    const dim = Math.min(0.85, Math.max(0, settings.backgroundDim));
    if (dim > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${dim})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  if (!skipBg && blurry) {
    // Blurred, slightly oversized cover copy fills the empty space behind.
    const bgScale = Math.max(width / vw, height / vh) * 1.15;
    const bw = vw * bgScale;
    const bh = vh * bgScale;
    ctx.save();
    ctx.globalAlpha = 0.8;
    const bgFilter = mergeBlurFilter(filterStr, settings.blur, width, height);
    if (bgFilter !== "none") ctx.filter = bgFilter;
    ctx.drawImage(video, (width - bw) / 2, (height - bh) / 2, bw, bh);
    ctx.restore();

    const dim = Math.min(0.85, Math.max(0, settings.backgroundDim));
    if (dim > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${dim})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  const rot = clipTransform?.rotate ?? 0;
  const totalRot = rot + (clipTransform?.kfRotation ?? 0);
  const rotated90 = rot === 90 || rot === 270;
  const effW = rotated90 ? vh : vw;
  const effH = rotated90 ? vw : vh;

  const baseScale = contained
    ? Math.min(width / effW, height / effH)
    : Math.max(width / effW, height / effH);
  const scale =
    baseScale *
    Math.max(1, settings.zoom) *
    Math.max(0.15, clipTransform?.kfScale ?? clipTransform?.zoom ?? 1);
  const drawW = vw * scale;
  const drawH = vh * scale;
  const boxW = effW * scale;
  const boxH = effH * scale;

  const panX =
    ((width - boxW) / 2) * clampUnit(settings.offsetX) +
    ((clipTransform?.kfX ?? 0.5) - 0.5) * width;
  const panY =
    ((height - boxH) / 2) * clampUnit(settings.offsetY) +
    ((clipTransform?.kfY ?? 0.5) - 0.5) * height;
  const opacity = Math.min(1, Math.max(0, clipTransform?.kfOpacity ?? 1));
  if (opacity <= 0.001) return;

  ctx.save();
  ctx.globalAlpha *= opacity;
  const fgFilter = mergeBlurFilter(filterStr, blurPx, width, height);
  if (fgFilter !== "none") ctx.filter = fgFilter;
  ctx.translate(width / 2 + panX, height / 2 + panY);
  if (totalRot) ctx.rotate((totalRot * Math.PI) / 180);
  const sx = clipTransform?.flipH ? -1 : 1;
  const sy = clipTransform?.flipV ? -1 : 1;
  if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
  ctx.drawImage(video, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

function clampUnit(value: number) {
  return Math.min(1, Math.max(-1, value));
}

export function isLayerActive(layer: TextLayer, time: number) {
  return time >= layer.start - 1e-3 && time <= layer.end + 1e-3;
}

export type LayerAnimationState = {
  alpha: number;
  scale: number;
  offsetY: number;
  rotation?: number;
  /** Set while a typeframes-style entrance is playing. */
  effect?: TextAnimation;
  enter?: number;
  elapsed?: number;
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const easeOutCubic = (progress: number) => 1 - Math.pow(1 - progress, 3);
const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const easeOutElastic = (t: number) => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c4 = (2 * Math.PI) / 3;
  return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
};
const easeOutBounce = (t: number) => {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
  return n1 * (t -= 2.625 / d1) * t + 0.984375;
};

function hash01(value: number) {
  const n = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function isBrightHex(hex: string) {
  const clean = (hex || "#ffffff").replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55;
}

/** Split a line into characters or word/space tokens with their string offsets. */
function splitLineWithOffsets(line: string, mode: "char" | "word") {
  const units: { text: string; start: number; isSpace: boolean }[] = [];
  if (mode === "char") {
    let idx = 0;
    for (const ch of Array.from(line)) {
      units.push({ text: ch, start: idx, isSpace: !ch.trim() });
      idx += ch.length;
    }
    return units;
  }
  const regex = /(\S+|\s+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    units.push({ text: match[0], start: match.index, isSpace: !match[0].trim() });
  }
  return units;
}

/**
 * Compute exact glyph/word x-offset relative to line start so animated text lands
 * at the exact sub-pixel coordinates of ctx.fillText(line) with kerning & letterSpacing intact.
 */
function unitOffsetInLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  fullWidth: number,
  start: number,
) {
  if (start <= 0) return 0;
  return fullWidth - ctx.measureText(line.slice(start)).width;
}

/** Enter/exit/loop animation state for a layer at a given timeline time. */
export function layerAnimation(
  layer: TextLayer,
  time: number,
  height: number,
): LayerAnimationState {
  const duration = Math.max(0.05, layer.animDuration || 0.45);
  // Gracefully map removed legacy effect names to fade so old drafts remain intact.
  const rawEnter = (layer.enter as string) === "track-tighten" ? "fade" : layer.enter;
  const rawExit = (layer.exit as string) === "track-tighten" ? "fade" : layer.exit;

  const enterRaw = rawEnter === "none" ? 1 : clamp01((time - layer.start) / duration);
  const exitRaw = rawExit === "none" ? 1 : clamp01((layer.end - time) / duration);
  const progress = Math.min(enterRaw, exitRaw);

  // Continuous loops run for the whole layer life; exits fade them out cleanly.
  if (LOOP_EFFECTS.has(rawEnter)) {
    const exitAlpha =
      rawExit === "none"
        ? 1
        : Math.max(0, Math.min(1, applyEasing(exitRaw, layer.exitEasing ?? "easeInCubic", layer.exitBezier)));
    return {
      alpha: exitAlpha,
      scale: 1,
      offsetY: 0,
      effect: rawEnter,
      enter: 1,
      elapsed: Math.max(0, time - layer.start),
    };
  }

  // Creative entrance animations.
  if (TYPE_EFFECTS.has(rawEnter) && enterRaw < 1 && enterRaw <= exitRaw) {
    const easedEnter = layer.enterEasing
      ? applyEasing(enterRaw, layer.enterEasing, layer.enterBezier)
      : enterRaw;
    return {
      alpha: 1,
      scale: 1,
      offsetY: 0,
      effect: rawEnter,
      enter: easedEnter,
      elapsed: Math.max(0, time - layer.start),
    };
  }

  // Creative exit animations play smoothly in reverse (duration -> 0).
  if (
    TYPE_EFFECTS.has(rawExit) &&
    !LOOP_EFFECTS.has(rawExit) &&
    exitRaw < 1 &&
    exitRaw < enterRaw
  ) {
    const easedExit = layer.exitEasing
      ? applyEasing(exitRaw, layer.exitEasing, layer.exitBezier)
      : exitRaw;
    return {
      alpha: 1,
      scale: 1,
      offsetY: 0,
      effect: rawExit,
      enter: easedExit,
      elapsed: exitRaw * duration,
    };
  }

  if (progress >= 1) return { alpha: 1, scale: 1, offsetY: 0 };

  const isEnterActive = enterRaw <= exitRaw;
  const active = isEnterActive ? rawEnter : rawExit;
  const activeEasing = isEnterActive ? layer.enterEasing : layer.exitEasing;
  const activeBezier = isEnterActive ? layer.enterBezier : layer.exitBezier;
  const eased = activeEasing
    ? applyEasing(progress, activeEasing, activeBezier)
    : easeOutCubic(progress);
  const alpha = Math.max(0, Math.min(1, eased));

  if (active === "pop") {
    return { alpha, scale: Math.max(0.05, 0.86 + 0.14 * eased), offsetY: 0 };
  }
  if (active === "slide") {
    return { alpha, scale: 1, offsetY: (1 - eased) * height * 0.06 };
  }
  return { alpha, scale: 1, offsetY: 0 };
}

export function textScale(width: number, height: number) {
  return Math.min(width, height) / 1080;
}

function applyTransform(text: string, mode: TextLayer["transform"]) {
  if (mode === "uppercase") return text.toUpperCase();
  if (mode === "lowercase") return text.toLowerCase();
  return text;
}

function fontString(layer: TextLayer, size: number) {
  return `${layer.fontWeight} ${size}px "${layer.fontFamily}", "Inter", sans-serif`;
}

export type TextLayout = {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  widest: number;
  bounds: Rect;
  align: TextLayer["align"];
  anchorX: number;
  blockLeft: number;
  top: number;
};

/** Lay out a layer the same way it is painted, so dragging matches pixels. */
export function layoutTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  width: number,
  height: number,
): TextLayout {
  const scale = textScale(width, height);
  const fontSize = Math.max(6, layer.fontSize * scale);
  const letterSpacing = layer.letterSpacing * scale;
  const lineHeight = Math.max(1, fontSize * layer.lineHeight);
  const maxWidth = Math.max(fontSize, layer.maxWidth * width);

  const prevFont = ctx.font;
  const prevSpacing = (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing;
  ctx.font = fontString(layer, fontSize);
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${letterSpacing}px`;

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  const text = applyTransform(layer.text, layer.transform);
  const lines = wrapText(ctx, text, maxWidth);

  let widest = 0;
  for (const line of lines) widest = Math.max(widest, ctx.measureText(line).width);

  ctx.font = prevFont;
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing =
    prevSpacing ?? "0px";

  const anchorX = layer.x * width;
  const anchorY = layer.y * height;
  const totalHeight = Math.max(lineHeight, lines.length * lineHeight);
  const blockLeft = anchorX - widest / 2;
  const top = anchorY - totalHeight / 2;

  return {
    lines,
    fontSize,
    lineHeight,
    widest,
    bounds: { left: blockLeft, top, width: widest, height: totalHeight },
    align: layer.align,
    anchorX,
    blockLeft,
    top,
  };
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const paragraphs = text.split("\n");
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }

  return lines;
}

function hexToRgba(hex: string, alpha: number) {
  const clean = (hex || "#000000").replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, alpha))})`;
}

function traceRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function paintTextBackground(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  layout: TextLayout,
  scale: number,
) {
  const opacity = layer.bgOpacity ?? 0;
  if (opacity <= 0.01) return;
  const padX = (layer.bgPadding ?? 24) * scale;
  const padY = (layer.bgPadding ?? 24) * 0.58 * scale;
  const radius = (layer.bgRadius ?? 18) * scale;
  const x = layout.bounds.left - padX;
  const y = layout.bounds.top - padY;
  const w = layout.bounds.width + padX * 2;
  const h = layout.bounds.height + padY * 2;
  ctx.save();
  ctx.fillStyle = hexToRgba(layer.bgColor || "#000000", opacity);
  traceRoundRect(ctx, x, y, w, h, radius);
  ctx.fill();
  ctx.restore();
}

export function drawTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  width: number,
  height: number,
  alpha = 1,
  animation?: LayerAnimationState,
) {
  const layout = layoutTextLayer(ctx, layer, width, height);
  if (layout.lines.length === 0) return;
  if (!layout.lines.some((line) => line.trim().length > 0)) return;

  if (animation?.effect && animation.elapsed !== undefined) {
    drawTypeText(ctx, layer, layout, width, height, animation);
    return;
  }

  const scale = textScale(width, height);
  const letterSpacing = layer.letterSpacing * scale;

  const rotDeg = animation?.rotation ?? layer.rotation ?? 0;
  ctx.save();
  ctx.globalAlpha *= alpha * (animation?.alpha ?? 1);
  if (animation && (animation.scale !== 1 || animation.offsetY !== 0 || rotDeg !== 0)) {
    const centerX = layout.anchorX;
    const centerY = layout.top + (layout.lines.length * layout.lineHeight) / 2;
    ctx.translate(0, animation.offsetY);
    ctx.translate(centerX, centerY);
    if (rotDeg) ctx.rotate((rotDeg * Math.PI) / 180);
    ctx.scale(animation.scale, animation.scale);
    ctx.translate(-centerX, -centerY);
  }
  paintTextBackground(ctx, layer, layout, scale);
  ctx.font = fontString(layer, layout.fontSize);
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${letterSpacing}px`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = layer.color;

  const shadowBlur = (layer.shadowBlur ?? 0) * scale;
  const shadowOpacity = layer.shadowOpacity ?? 0.65;
  if (shadowBlur > 0.2 && shadowOpacity > 0.01) {
    ctx.shadowColor = hexToRgba(layer.shadowColor || "#000000", shadowOpacity);
    ctx.shadowBlur = shadowBlur;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(1, shadowBlur * 0.18);
  }

  if (layer.outlineWidth > 0) {
    ctx.strokeStyle = layer.outlineColor;
    ctx.lineWidth = layer.outlineWidth * scale * 2;
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
  }

  layout.lines.forEach((line, index) => {
    const lineWidth = ctx.measureText(line).width;
    let x = layout.blockLeft;
    if (layout.align === "center") x = layout.anchorX - lineWidth / 2;
    if (layout.align === "right") x = layout.blockLeft + layout.widest - lineWidth;
    const y = layout.top + index * layout.lineHeight + layout.lineHeight / 2;

    if (layer.outlineWidth > 0) ctx.strokeText(line, x, y);
    ctx.fillText(line, x, y);
  });

  ctx.restore();
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = "0px";
}

function drawTypeText(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  layout: TextLayout,
  width: number,
  height: number,
  animation: LayerAnimationState,
) {
  const effect = animation.effect;
  if (!effect) return;

  const scale = textScale(width, height);
  const fontSize = layout.fontSize;
  const spacing = layer.letterSpacing * scale;
  const duration = Math.max(0.05, layer.animDuration || 0.45);
  const elapsed = Math.max(0, animation.elapsed ?? 0);
  const baseAlpha = animation.alpha;
  const setSpacing = (value: string) => {
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = value;
  };

  const unitProgress = (delay: number) =>
    Math.min(1, Math.max(0, (elapsed - delay) / Math.max(0.05, duration - delay)));

  const lineY = (index: number) =>
    layout.top + index * layout.lineHeight + layout.lineHeight / 2;

  const alignX = (lineWidth: number) => {
    if (layer.align === "center") return layout.anchorX - lineWidth / 2;
    if (layer.align === "right") return layout.blockLeft + layout.widest - lineWidth;
    return layout.blockLeft;
  };

  const paint = (
    text: string,
    x: number,
    y: number,
    alpha: number,
    options?: {
      scale?: number;
      scaleX?: number;
      scaleY?: number;
      rotate?: number;
      dx?: number;
      dy?: number;
    },
  ) => {
    if (!text) return;
    const textWidth = ctx.measureText(text).width;
    const unitScale = options?.scale ?? 1;
    const sx = unitScale * (options?.scaleX ?? 1);
    const sy = unitScale * (options?.scaleY ?? 1);
    ctx.save();
    ctx.globalAlpha = baseAlpha * alpha;
    ctx.translate(x + textWidth / 2 + (options?.dx ?? 0), y + (options?.dy ?? 0));
    if (options?.rotate) ctx.rotate(options.rotate);
    ctx.scale(sx, sy);
    ctx.translate(-textWidth / 2, 0);
    if (layer.outlineWidth > 0) ctx.strokeText(text, 0, 0);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  const drawLine = (line: string, x: number, y: number, alpha = 1) => {
    if (!line.trim()) return;
    ctx.save();
    ctx.globalAlpha = baseAlpha * alpha;
    if (layer.outlineWidth > 0) ctx.strokeText(line, x, y);
    ctx.fillText(line, x, y);
    ctx.restore();
  };

  const rotDeg = animation.rotation ?? layer.rotation ?? 0;
  const centerX = layout.anchorX;
  const centerY = layout.top + (layout.lines.length * layout.lineHeight) / 2;
  const loopSpeed = layer.loopSpeed ?? 1;
  const isTicker = TICKER_EFFECTS.has(effect);

  // Compute block-level transforms for continuous loop effects and motion entrances.
  let blockAlpha = 1;
  let blockDx = 0;
  let blockDy = animation.offsetY ?? 0;
  let blockScaleX = animation.scale;
  let blockScaleY = animation.scale;
  let blockRot = (rotDeg * Math.PI) / 180;
  let blockPivotY = centerY;

  const tNorm = clamp01(elapsed / duration);

  if (effect === "pulse") {
    const s = 1 + 0.08 * Math.sin(elapsed * Math.PI * 2.4 * loopSpeed);
    blockScaleX *= s;
    blockScaleY *= s;
  } else if (effect === "float") {
    blockDy += Math.sin(elapsed * Math.PI * 1.6 * loopSpeed) * fontSize * 0.14;
  } else if (effect === "shake") {
    const step = Math.floor(elapsed * 22 * loopSpeed);
    blockDx += (hash01(step * 1.7 + 3) * 2 - 1) * fontSize * 0.075;
    blockDy += (hash01(step * 2.3 + 9) * 2 - 1) * fontSize * 0.055;
    blockRot += (hash01(step * 3.1 + 5) * 2 - 1) * 0.04;
  } else if (effect === "swing") {
    blockPivotY = layout.top - fontSize * 0.1;
    blockRot += Math.sin(elapsed * Math.PI * 1.7 * loopSpeed) * 0.14;
  } else if (effect === "blink") {
    const wave = Math.sin(elapsed * Math.PI * 3.2 * loopSpeed);
    blockAlpha = wave > -0.15 ? 1 : 0.15;
  } else if (effect === "heartbeat") {
    const cyc = (elapsed * 1.25 * loopSpeed) % 1;
    let beat = 0;
    if (cyc < 0.14) beat = Math.sin((cyc / 0.14) * Math.PI) * 0.15;
    else if (cyc >= 0.2 && cyc < 0.36) beat = Math.sin(((cyc - 0.2) / 0.16) * Math.PI) * 0.1;
    blockScaleX *= 1 + beat;
    blockScaleY *= 1 + beat;
  } else if (effect === "jiggle") {
    const w = elapsed * Math.PI * 4.5 * loopSpeed;
    blockRot += Math.sin(w) * 0.055;
    blockDy += Math.abs(Math.cos(w)) * -fontSize * 0.04;
  } else if (effect === "bounce-in") {
    const b = easeOutBounce(tNorm);
    blockAlpha = clamp01(tNorm * 3.2);
    const s = 0.48 + 0.52 * b;
    blockScaleX *= s;
    blockScaleY *= s;
    blockDy += (1 - b) * -fontSize * 0.45;
  } else if (effect === "elastic-pop") {
    const e = easeOutElastic(tNorm);
    blockAlpha = clamp01(tNorm * 4);
    const s = 0.45 + 0.55 * e;
    blockScaleX *= s;
    blockScaleY *= s;
  } else if (effect === "zoom-in") {
    const p = easeOutCubic(tNorm);
    blockAlpha = p;
    const s = 0.52 + 0.48 * p;
    blockScaleX *= s;
    blockScaleY *= s;
  } else if (effect === "zoom-out") {
    const p = easeOutCubic(tNorm);
    blockAlpha = p;
    const s = 1.62 - 0.62 * p;
    blockScaleX *= s;
    blockScaleY *= s;
  } else if (effect === "spin-in") {
    const p = easeOutBack(tNorm);
    blockAlpha = clamp01(tNorm * 2.6);
    const s = 0.58 + 0.42 * clamp01(p);
    blockScaleX *= s;
    blockScaleY *= s;
    blockRot += (1 - easeOutCubic(tNorm)) * -0.45;
  } else if (effect === "swing-in") {
    blockPivotY = layout.top - fontSize * 0.15;
    blockAlpha = clamp01(tNorm * 2.8);
    const damp = Math.exp(-tNorm * 4.5);
    blockRot += Math.cos(tNorm * Math.PI * 3.2) * 0.48 * damp;
  } else if (effect === "drop-in") {
    const b = easeOutBounce(tNorm);
    blockAlpha = clamp01(tNorm * 3.5);
    blockDy += (1 - b) * -fontSize * 1.45;
    // Subtle squash on landing impact around tNorm ~ 0.36..0.52
    const squash = tNorm > 0.25 && tNorm < 0.6 ? Math.sin(((tNorm - 0.25) / 0.35) * Math.PI) * 0.1 : 0;
    blockScaleX *= 1 + squash;
    blockScaleY *= 1 - squash * 0.7;
  } else if (effect === "slide-left") {
    const p = easeOutCubic(tNorm);
    blockAlpha = p;
    blockDx += (1 - p) * width * 0.24;
  } else if (effect === "slide-right") {
    const p = easeOutCubic(tNorm);
    blockAlpha = p;
    blockDx += (1 - p) * -width * 0.24;
  } else if (effect === "slide-down") {
    const p = easeOutCubic(tNorm);
    blockAlpha = p;
    blockDy += (1 - p) * -fontSize * 1.25;
  }

  ctx.save();
  if (
    blockDx !== 0 ||
    blockDy !== 0 ||
    blockRot !== 0 ||
    blockScaleX !== 1 ||
    blockScaleY !== 1
  ) {
    ctx.translate(blockDx, blockDy);
    ctx.translate(centerX, blockPivotY);
    if (blockRot) ctx.rotate(blockRot);
    if (blockScaleX !== 1 || blockScaleY !== 1) ctx.scale(blockScaleX, blockScaleY);
    ctx.translate(-centerX, -blockPivotY);
  }

  if (effect === "blur-in") {
    const p = easeOutCubic(tNorm);
    const blurPx = (1 - p) * Math.max(4, fontSize * 0.22);
    blockAlpha = p;
    const s = 1.08 - 0.08 * p;
    if (s !== 1) {
      ctx.translate(centerX, centerY);
      ctx.scale(s, s);
      ctx.translate(-centerX, -centerY);
    }
    if (blurPx > 0.25) {
      try {
        const extra = `blur(${blurPx.toFixed(1)}px)`;
        const existing = ctx.filter && ctx.filter !== "none" ? ctx.filter : "";
        ctx.filter = existing ? `${existing} ${extra}` : extra;
      } catch {
        // Ignore if browser canvas lacks ctx.filter support.
      }
    }
  }

  if (!isTicker) {
    ctx.save();
    ctx.globalAlpha *= baseAlpha * blockAlpha;
    paintTextBackground(ctx, layer, layout, scale);
    ctx.restore();
  }

  ctx.font = fontString(layer, fontSize);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = layer.color;
  ctx.strokeStyle = layer.outlineColor;
  ctx.lineWidth = layer.outlineWidth * scale * 2;
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  const shadowBlur = (layer.shadowBlur ?? 0) * scale;
  const shadowOpacity = layer.shadowOpacity ?? 0.65;
  if (shadowBlur > 0.2 && shadowOpacity > 0.01) {
    ctx.shadowColor = hexToRgba(layer.shadowColor || "#000000", shadowOpacity);
    ctx.shadowBlur = shadowBlur;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(1, shadowBlur * 0.18);
  }
  setSpacing(`${spacing}px`);

  // Helper to paint all lines with current transform/clip settings.
  const drawAllLines = (alphaMul = 1) => {
    layout.lines.forEach((line, index) => {
      if (!line.trim()) return;
      const lineWidth = ctx.measureText(line).width;
      drawLine(line, alignX(lineWidth), lineY(index), alphaMul);
    });
  };

  if (
    effect === "pulse" ||
    effect === "float" ||
    effect === "shake" ||
    effect === "swing" ||
    effect === "blink" ||
    effect === "heartbeat" ||
    effect === "jiggle" ||
    effect === "bounce-in" ||
    effect === "elastic-pop" ||
    effect === "zoom-in" ||
    effect === "zoom-out" ||
    effect === "blur-in" ||
    effect === "spin-in" ||
    effect === "swing-in" ||
    effect === "drop-in" ||
    effect === "slide-left" ||
    effect === "slide-right" ||
    effect === "slide-down"
  ) {
    drawAllLines(blockAlpha);
  } else if (effect === "wipe-left" || effect === "wipe-right") {
    const p = easeInOutCubic(tNorm);
    const padX = fontSize * 0.15;
    const totalW = layout.widest + padX * 2;
    const left = layout.blockLeft - padX;
    const top = layout.top - fontSize * 0.25;
    const boxH = layout.lines.length * layout.lineHeight + fontSize * 0.5;
    const clipW = totalW * p;
    ctx.save();
    ctx.beginPath();
    if (effect === "wipe-left") {
      ctx.rect(left, top, clipW, boxH);
    } else {
      ctx.rect(left + totalW - clipW, top, clipW, boxH);
    }
    ctx.clip();
    drawAllLines(1);
    ctx.restore();
  } else if (effect === "split-open") {
    const p = easeOutCubic(tNorm);
    const padX = fontSize * 0.15;
    const halfW = (layout.widest / 2 + padX) * p;
    const top = layout.top - fontSize * 0.25;
    const boxH = layout.lines.length * layout.lineHeight + fontSize * 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.rect(centerX - halfW, top, halfW * 2, boxH);
    ctx.clip();
    drawAllLines(1);
    ctx.restore();
  } else if (effect === "karaoke-highlight") {
    const p = clamp01(tNorm);
    const totalWords = Math.max(
      1,
      layout.lines.reduce(
        (sum, line) => sum + splitLineWithOffsets(line, "word").filter((u) => !u.isSpace).length,
        0,
      ),
    );
    const fillWords = p * totalWords;
    let wordCursor = 0;
    layout.lines.forEach((line, lineIndex) => {
      if (!line.trim()) return;
      const lineWidth = ctx.measureText(line).width;
      const lineX = alignX(lineWidth);
      const y = lineY(lineIndex);
      // Dim unrevealed base line
      drawLine(line, lineX, y, 0.34);

      const units = splitLineWithOffsets(line, "word");
      units.forEach((unit) => {
        if (unit.isSpace) return;
        const unitFill = clamp01(fillWords - wordCursor);
        wordCursor += 1;
        if (unitFill <= 0) return;
        const ux = lineX + unitOffsetInLine(ctx, line, lineWidth, unit.start);
        const uw = ctx.measureText(unit.text).width;
        ctx.save();
        ctx.beginPath();
        ctx.rect(
          ux - fontSize * 0.04,
          layout.top + lineIndex * layout.lineHeight - fontSize * 0.1,
          (uw + fontSize * 0.08) * unitFill,
          layout.lineHeight + fontSize * 0.2,
        );
        ctx.clip();
        drawLine(unit.text, ux, y, 1);
        ctx.restore();
      });
    });
  } else if (effect === "highlight-box") {
    const p = clamp01(tNorm);
    const padX = fontSize * 0.16;
    const padY = fontSize * 0.04;
    const boxColor = isBrightHex(layer.color) ? "#c3f36b" : layer.color;
    // Bar sweeps open (0..0.48), holds (0.48..0.68), then collapses rightward (0.68..1.0)
    const sweepIn = easeOutCubic(clamp01(p / 0.48));
    const revealText = p >= 0.42;
    const sweepOut = easeInOutCubic(clamp01((p - 0.62) / 0.38));
    if (revealText) drawAllLines(1);
    layout.lines.forEach((line, index) => {
      if (!line.trim()) return;
      const lineWidth = ctx.measureText(line).width;
      const x = alignX(lineWidth) - padX;
      const y = layout.top + index * layout.lineHeight + padY;
      const fullW = lineWidth + padX * 2;
      const h = layout.lineHeight - padY * 2;
      const startX = x + fullW * sweepOut;
      const w = Math.max(0, fullW * (sweepIn - sweepOut));
      if (w > 1) {
        ctx.save();
        ctx.globalAlpha = baseAlpha;
        ctx.fillStyle = boxColor;
        traceRoundRect(ctx, startX, y, w, h, Math.max(4, fontSize * 0.1));
        ctx.fill();
        ctx.restore();
      }
    });
  } else if (effect === "line-mask") {
    const count = Math.max(1, layout.lines.length);
    const stagger = Math.min(0.16, (duration * 0.6) / Math.max(1, count - 1));
    layout.lines.forEach((line, index) => {
      if (!line.trim()) return;
      const progress = easeOutCubic(unitProgress(index * stagger));
      const lineWidth = ctx.measureText(line).width;
      const x = alignX(lineWidth);
      const y = lineY(index);
      ctx.save();
      ctx.beginPath();
      ctx.rect(
        layout.blockLeft - fontSize * 0.08,
        layout.top + index * layout.lineHeight - 1,
        layout.widest + fontSize * 0.16,
        layout.lineHeight + 2,
      );
      ctx.clip();
      drawLine(line, x, y + (1 - progress) * layout.lineHeight * 1.05);
      ctx.restore();
    });
  } else if (effect === "word-pop") {
    const lineUnits = layout.lines.map((line) => splitLineWithOffsets(line, "word"));
    const total = lineUnits.reduce(
      (sum, units) => sum + units.filter((u) => !u.isSpace).length,
      0,
    );
    const stagger = Math.min(0.12, (duration * 0.6) / Math.max(1, total - 1));
    let wordIndex = 0;
    layout.lines.forEach((line, lineIndex) => {
      const fullWidth = ctx.measureText(line).width;
      const lineX = alignX(fullWidth);
      lineUnits[lineIndex].forEach((unit) => {
        if (unit.isSpace) return;
        const ux = lineX + unitOffsetInLine(ctx, line, fullWidth, unit.start);
        const progress = easeOutCubic(unitProgress(wordIndex * stagger));
        const pop = 0.82 + 0.18 * progress + 0.12 * Math.sin(Math.PI * progress);
        paint(unit.text, ux, lineY(lineIndex), progress, { scale: pop });
        wordIndex += 1;
      });
    });
  } else if (
    effect === "char-stagger" ||
    effect === "letter-wave" ||
    effect === "flip"
  ) {
    const lineUnits = layout.lines.map((line) => splitLineWithOffsets(line, "char"));
    const total = lineUnits.reduce(
      (sum, units) => sum + units.filter((u) => !u.isSpace).length,
      0,
    );
    const stagger = Math.min(0.05, (duration * 0.6) / Math.max(1, total - 1));
    let charIndex = 0;
    layout.lines.forEach((line, lineIndex) => {
      const fullWidth = ctx.measureText(line).width;
      const lineX = alignX(fullWidth);
      lineUnits[lineIndex].forEach((unit, charInLine) => {
        if (unit.isSpace) return;
        const cx = lineX + unitOffsetInLine(ctx, line, fullWidth, unit.start);
        const progress = easeOutCubic(unitProgress(charIndex * stagger));
        if (effect === "char-stagger") {
          paint(unit.text, cx, lineY(lineIndex), progress, {
            dy: (1 - progress) * fontSize * 0.4,
            rotate: (1 - progress) * 0.05,
          });
        } else if (effect === "letter-wave") {
          const wave =
            Math.sin(charInLine * 0.7 - elapsed * 6) * fontSize * 0.14 * (1 - progress);
          paint(unit.text, cx, lineY(lineIndex), progress, { dy: wave });
        } else {
          // Fixed horizontal flip axis (scaleX).
          paint(unit.text, cx, lineY(lineIndex), progress, {
            scaleX: 0.06 + 0.94 * progress,
          });
        }
        charIndex += 1;
      });
    });
  } else if (effect === "typewriter") {
    const totalChars = layout.lines.reduce((sum, line) => sum + Array.from(line).length, 0);
    const progress = easeOutCubic(Math.min(1, elapsed / duration));
    let remaining = Math.floor(totalChars * progress);
    let caretX = -1;
    let caretY = 0;
    layout.lines.forEach((line, index) => {
      const chars = Array.from(line);
      const count = Math.min(chars.length, remaining);
      remaining -= count;
      const fullWidth = ctx.measureText(line).width;
      const x = alignX(fullWidth);
      const y = lineY(index);
      const visible = chars.slice(0, count).join("");
      if (visible) {
        drawLine(visible, x, y);
        const visibleWidth = ctx.measureText(visible).width;
        caretX = x + visibleWidth;
        caretY = y;
      } else if (caretX < 0 && count === 0) {
        caretX = x;
        caretY = y;
      }
    });
    if (caretX >= 0 && Math.floor(elapsed * 3) % 2 === 0 && tNorm < 0.99) {
      const caretHeight = fontSize * 0.9;
      ctx.fillRect(
        caretX + Math.max(1, fontSize * 0.03),
        caretY - caretHeight / 2,
        Math.max(1.5, fontSize * 0.045),
        caretHeight,
      );
    }
  } else if (effect === "neon") {
    const seed = Math.floor(elapsed * 24);
    const noise = Math.sin(seed * 127.1) * 43758.5453;
    const flicker = 0.45 + 0.55 * (noise - Math.floor(noise));
    ctx.save();
    ctx.shadowColor = layer.color;
    ctx.shadowBlur = fontSize * 0.32;
    drawAllLines(Math.max(0.35, flicker));
    ctx.restore();
  } else if (effect === "echo") {
    const progress = easeOutCubic(Math.min(1, elapsed / duration));
    for (let copy = 2; copy >= 1; copy--) {
      const dy = fontSize * 0.07 * copy * (1 - progress);
      layout.lines.forEach((line, index) => {
        if (!line.trim()) return;
        const lineWidth = ctx.measureText(line).width;
        drawLine(line, alignX(lineWidth), lineY(index) + dy, 0.16 * progress);
      });
    }
    drawAllLines(0.55 + 0.45 * progress);
  } else if (effect === "gradient-sheen") {
    const progress = Math.min(1, elapsed / duration);
    const span = Math.max(1, layout.widest);
    const center = layout.blockLeft + (progress * 2.2 - 0.6) * span;
    const gradient = ctx.createLinearGradient(
      center - span * 0.4,
      0,
      center + span * 0.4,
      0,
    );
    gradient.addColorStop(0, layer.color);
    gradient.addColorStop(0.5, "#ffffff");
    gradient.addColorStop(1, layer.color);
    ctx.fillStyle = gradient;
    drawAllLines(1);
  } else if (effect === "word-mask") {
    const lineUnits = layout.lines.map((line) => splitLineWithOffsets(line, "word"));
    const total = lineUnits.reduce(
      (sum, units) => sum + units.filter((u) => !u.isSpace).length,
      0,
    );
    const stagger = Math.min(0.09, (duration * 0.65) / Math.max(1, total - 1));
    let wordIndex = 0;
    layout.lines.forEach((line, lineIndex) => {
      const fullWidth = ctx.measureText(line).width;
      const lineX = alignX(fullWidth);
      lineUnits[lineIndex].forEach((unit) => {
        if (unit.isSpace) return;
        const ux = lineX + unitOffsetInLine(ctx, line, fullWidth, unit.start);
        const unitWidth = ctx.measureText(unit.text).width;
        const progress = easeOutCubic(unitProgress(wordIndex * stagger));
        ctx.save();
        ctx.beginPath();
        ctx.rect(
          ux - fontSize * 0.06,
          layout.top + lineIndex * layout.lineHeight - fontSize * 0.05,
          unitWidth + fontSize * 0.12,
          layout.lineHeight + fontSize * 0.1,
        );
        ctx.clip();
        drawLine(unit.text, ux, lineY(lineIndex) + (1 - progress) * layout.lineHeight * 1.1);
        ctx.restore();
        wordIndex += 1;
      });
    });
  } else if (effect === "glow-pulse") {
    const progress = Math.min(1, elapsed / duration);
    const pulse = 0.5 - 0.5 * Math.cos(progress * Math.PI * 2);
    ctx.save();
    ctx.shadowColor = layer.color;
    ctx.shadowBlur = fontSize * (0.12 + 0.34 * pulse);
    drawAllLines(1);
    ctx.restore();
  } else if (effect === "rgb-split") {
    const progress = Math.min(1, elapsed / duration);
    const envelope = Math.max(0, Math.sin(progress * Math.PI * 3)) * (1 - progress * 0.55);
    const offset = fontSize * 0.26 * envelope;
    const jitter = Math.sin(elapsed * 57) * fontSize * 0.07 * envelope;
    layout.lines.forEach((line, index) => {
      if (!line.trim()) return;
      const lineWidth = ctx.measureText(line).width;
      const x = alignX(lineWidth) + jitter;
      const y = lineY(index);
      if (envelope > 0.01) {
        ctx.save();
        ctx.globalAlpha = baseAlpha * 0.85 * envelope;
        ctx.fillStyle = "#ff2d55";
        ctx.fillText(line, x + offset, y);
        ctx.fillStyle = "#00e5ff";
        ctx.fillText(line, x - offset, y);
        ctx.restore();
      }
      drawLine(line, x, y);
    });
  } else if (effect === "vhs") {
    const progress = Math.min(1, elapsed / duration);
    const settle = 1 - progress;
    const burst = Math.max(0, Math.sin(progress * Math.PI * 2)) * settle;
    const step = Math.floor(elapsed * 18);
    const angle = (hash01(step) * 2 - 1) * 0.14 * burst;
    const shift = (hash01(step + 7) * 2 - 1) * fontSize * 0.09 * burst;
    ctx.save();
    ctx.translate(0, centerY);
    ctx.transform(1, 0, Math.tan(angle), 1, 0, 0);
    ctx.translate(0, -centerY);
    layout.lines.forEach((line, index) => {
      if (!line.trim()) return;
      const lineWidth = ctx.measureText(line).width;
      const x = alignX(lineWidth) + shift;
      const y = lineY(index);
      if (burst > 0.01) {
        ctx.save();
        ctx.globalAlpha = baseAlpha * 0.6 * burst;
        ctx.fillStyle = "#ff2d55";
        ctx.fillText(line, x + fontSize * 0.02, y);
        ctx.fillStyle = "#00e5ff";
        ctx.fillText(line, x - fontSize * 0.02, y);
        ctx.restore();
      }
      drawLine(line, x, y);
    });
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(layout.bounds.left - fontSize * 0.2, layout.bounds.top, layout.bounds.width + fontSize * 0.4, layout.bounds.height);
    ctx.clip();
    ctx.fillStyle = "#000000";
    ctx.globalAlpha = baseAlpha * 0.3 * burst;
    const gap = Math.max(2, fontSize * 0.045);
    for (let y = layout.bounds.top; y < layout.bounds.top + layout.bounds.height; y += gap) {
      ctx.fillRect(layout.bounds.left - fontSize * 0.2, y, layout.bounds.width + fontSize * 0.4, 1);
    }
    ctx.restore();
  } else if (effect === "shatter") {
    const lineUnits = layout.lines.map((line) => splitLineWithOffsets(line, "char"));
    const total = lineUnits.reduce(
      (sum, units) => sum + units.filter((u) => !u.isSpace).length,
      0,
    );
    const stagger = Math.min(0.045, (duration * 0.55) / Math.max(1, total - 1));
    let charIndex = 0;
    layout.lines.forEach((line, lineIndex) => {
      const fullWidth = ctx.measureText(line).width;
      const lineX = alignX(fullWidth);
      lineUnits[lineIndex].forEach((unit) => {
        if (unit.isSpace) return;
        const cx = lineX + unitOffsetInLine(ctx, line, fullWidth, unit.start);
        const progress = easeOutCubic(unitProgress(charIndex * stagger));
        const dx = (hash01(charIndex * 3 + 1) * 2 - 1) * fontSize * 0.9 * (1 - progress);
        const dy = (hash01(charIndex * 3 + 2) * 2 - 1) * fontSize * 0.7 * (1 - progress);
        const rotate = (hash01(charIndex * 3 + 3) * 2 - 1) * 0.5 * (1 - progress);
        paint(unit.text, cx, lineY(lineIndex), progress, {
          dx,
          dy,
          rotate,
          scale: 1.25 - 0.25 * progress,
        });
        charIndex += 1;
      });
    });
  } else if (effect === "slice-shift") {
    const progress = Math.min(1, elapsed / duration);
    const settle = 1 - progress;
    const slices = 6;
    const blockTop = layout.top - fontSize * 0.15;
    const blockHeight = layout.lines.length * layout.lineHeight + fontSize * 0.3;
    drawAllLines(1);
    for (let slice = 0; slice < slices; slice++) {
      const shift =
        Math.sin(progress * Math.PI * 2 + slice * 0.9) *
        fontSize *
        0.18 *
        settle *
        (slice % 2 === 0 ? 1 : -1);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, blockTop + (slice * blockHeight) / slices, width, blockHeight / slices + 1);
      ctx.clip();
      ctx.translate(shift, 0);
      drawAllLines(1);
      ctx.restore();
    }
  } else if (effect === "scramble") {
    const progress = Math.min(1, elapsed / duration);
    const frame = Math.floor(elapsed * 24);
    const charset = "ABCDEFGHIJKLMNOPQRSTUVWXYZ!<>-_/[]{}=+*^?#";
    const total = layout.lines.reduce((sum, line) => sum + Array.from(line).length, 0);
    const revealed = Math.floor(progress * total);
    let charIndex = 0;
    layout.lines.forEach((line, index) => {
      if (!line.trim()) return;
      const fullWidth = ctx.measureText(line).width;
      const lineX = alignX(fullWidth);
      const y = lineY(index);
      const units = splitLineWithOffsets(line, "char");
      units.forEach((unit) => {
        const current = charIndex;
        charIndex += 1;
        if (unit.isSpace) return;
        const cx = lineX + unitOffsetInLine(ctx, line, fullWidth, unit.start);
        const charToDraw =
          current < revealed
            ? unit.text
            : (charset[Math.floor(hash01(frame * 97 + current * 13) * charset.length)] ?? "?");
        drawLine(charToDraw, cx, y);
      });
    });
  } else if (effect === "caret-sweep") {
    const progress = easeOutCubic(Math.min(1, elapsed / duration));
    const reveal = layout.widest * progress;
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      layout.blockLeft - fontSize * 0.1,
      layout.top - fontSize * 0.35,
      reveal + fontSize * 0.2,
      layout.lines.length * layout.lineHeight + fontSize * 0.7,
    );
    ctx.clip();
    drawAllLines(1);
    ctx.restore();
    if (progress < 0.99) {
      ctx.fillStyle = layer.color;
      ctx.fillRect(
        layout.blockLeft + reveal,
        layout.top - fontSize * 0.2,
        Math.max(1.5, fontSize * 0.045),
        layout.lines.length * layout.lineHeight + fontSize * 0.4,
      );
    }
  } else if (isTicker) {
    const rows = layout.lines.length ? layout.lines : [" "];
    const gap = fontSize * 0.75;
    const speed = fontSize * (effect === "vertical-ticker" ? 1.6 : 2.1) * loopSpeed;

    if (effect === "vertical-ticker") {
      const lineStep = layout.lineHeight + gap * 0.8;
      const cycle = lineStep * rows.length;
      const offset = (elapsed * speed) % cycle;
      const count = Math.ceil(height / lineStep) + 3;
      for (let index = -1; index < count; index++) {
        const row = rows[((index % rows.length) + rows.length) % rows.length];
        const rowWidth = ctx.measureText(row).width;
        const y = index * lineStep - offset + layout.lineHeight / 2;
        if (y < -lineStep || y > height + lineStep) continue;
        drawLine(row, alignX(rowWidth), y);
      }
    } else if (effect === "marquee") {
      const widest = Math.max(...rows.map((row) => ctx.measureText(row).width));
      const group = widest + gap;
      const offset = (elapsed * speed) % group;
      const blockHeight = rows.length * layout.lineHeight;
      const startY = centerY - blockHeight / 2 + layout.lineHeight / 2;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, startY - layout.lineHeight / 2, width, blockHeight + layout.lineHeight);
      ctx.clip();
      rows.forEach((row, index) => {
        const y = startY + index * layout.lineHeight;
        for (let x = -offset - group; x < width + group; x += group) {
          drawLine(row, x, y);
        }
      });
      ctx.restore();
    } else {
      const widest = Math.max(...rows.map((row) => ctx.measureText(row).width));
      const group = widest + gap;
      const span = width * 1.6;
      const offset = (elapsed * speed) % group;
      ctx.save();
      ctx.translate(width / 2, centerY);
      ctx.rotate((-8 * Math.PI) / 180);
      rows.forEach((row, index) => {
        const y = (index - (rows.length - 1) / 2) * layout.lineHeight;
        for (let x = -span / 2 - offset; x < span / 2; x += group) {
          drawLine(row, x, y);
        }
      });
      ctx.restore();
    }
  }

  ctx.restore();
  setSpacing("0px");
}

function pointInRotatedBox(px: number, py: number, box: SelectionBox, pad: number) {
  const dx = px - box.cx;
  const dy = py - box.cy;
  const rad = (-box.rotation * Math.PI) / 180;
  const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
  return Math.abs(rx) <= box.width / 2 + pad && Math.abs(ry) <= box.height / 2 + pad;
}

export function getTextSelectionBox(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  width: number,
  height: number,
  time?: number,
): SelectionBox {
  const sampled =
    time !== undefined ? sampleTextKeyframes(layer, time) : null;
  const hitLayer = sampled && layer.keyframes?.length ? { ...layer, x: sampled.x, y: sampled.y } : layer;
  const { bounds } = layoutTextLayer(ctx, hitLayer, width, height);
  const scale = sampled ? Math.max(0.2, sampled.scale) : 1;
  const rotation = sampled ? sampled.rotation : layer.rotation ?? 0;
  const padScale = (layer.bgOpacity ?? 0) > 0.01 ? (layer.bgPadding ?? 24) * textScale(width, height) : 0;
  return {
    cx: bounds.left + bounds.width / 2,
    cy: bounds.top + bounds.height / 2,
    width: (bounds.width + padScale * 2) * scale,
    height: (bounds.height + padScale * 1.16) * scale,
    rotation,
  };
}

export function getOverlaySelectionBox(
  overlay: ImageOverlay,
  width: number,
  height: number,
  time?: number,
): SelectionBox {
  const sampled = time !== undefined ? sampleOverlayKeyframes(overlay, time) : overlay;
  const minSide = Math.min(width, height);
  const img = getCachedOverlayImage(overlay.src);
  const aspect =
    overlay.aspect && overlay.aspect > 0
      ? overlay.aspect
      : img && img.naturalHeight > 0
        ? img.naturalWidth / img.naturalHeight
        : 1;
  const w = minSide * (overlay.baseSize ?? 0.28) * Math.max(0.1, sampled.scale);
  const h = w / Math.max(0.1, aspect);
  return {
    cx: sampled.x * width,
    cy: sampled.y * height,
    width: w,
    height: h,
    rotation: sampled.rotation,
  };
}

/** Topmost visible overlay under a canvas-space point. */
export function hitTestOverlays(
  overlays: ImageOverlay[],
  width: number,
  height: number,
  px: number,
  py: number,
  time?: number,
): ImageOverlay | null {
  const pad = 10;
  for (let i = overlays.length - 1; i >= 0; i--) {
    const ov = overlays[i];
    if (ov.hidden) continue;
    const box = getOverlaySelectionBox(ov, width, height, time);
    if (pointInRotatedBox(px, py, box, pad)) return ov;
  }
  return null;
}

/** Topmost visible text layer under a canvas-space point. */
export function hitTestLayers(
  ctx: CanvasRenderingContext2D,
  layers: TextLayer[],
  width: number,
  height: number,
  px: number,
  py: number,
  time?: number,
): TextLayer | null {
  const pad = 12;
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    if (layer.hidden) continue;
    const box = getTextSelectionBox(ctx, layer, width, height, time);
    if (pointInRotatedBox(px, py, box, pad)) {
      return layer;
    }
  }
  return null;
}
