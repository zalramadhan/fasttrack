import {
  drawFrame,
  ensureOverlayImage,
  type ClipTransform,
  type DrawableMedia,
  type ExtraVideoEntry,
} from "./render";
import { clearMotionBlurTrails } from "./effects";
import { ensureLayerFonts } from "./fonts";
import { AnimatedGifEncoder } from "./gif-encoder";
import { TransitionCompositor } from "./transition-compositor";
import {
  buildTimeline,
  clipEffectiveVolume,
  clipSpeed,
  freeVideoClipLength,
  quantizeTime,
  resolveNestedClipAt,
  sampleBlurAt,
  sampleClipTransform,
  sfxClipEffectiveVolume,
  sfxClipLength,
  timelineDuration,
  timelineIndexAt,
  transitionAt,
  type AdjustmentLayer,
  type Clip,
  type FreeVideoClip,
  type ImageOverlay,
  type MediaAsset,
  type NestedSequence,
  type SfxClip,
  type TextLayer,
  type TrackDescriptor,
  type VideoFrame,
} from "./types";

export type ExportProgressUpdate = {
  stage: "preparing" | "frames" | "encoding" | "done";
  frame: number;
  totalFrames: number;
  encode: number;
  message?: string;
};

export type ExportFormat = "auto" | "mp4" | "webm" | "gif" | "wav";
export type ExportCodec = "auto" | "h264" | "vp9" | "vp8";
export type GifExportOptions = {
  width: 320 | 480 | 640;
  fps: 8 | 12 | 15;
};

export type ExportArgs = {
  clips: Clip[];
  music: MediaAsset | null;
  layers: TextLayer[];
  overlays?: ImageOverlay[];
  adjustmentLayers?: AdjustmentLayer[];
  nestedSequences?: Record<string, NestedSequence>;
  tracks?: TrackDescriptor[];
  extraVideoClips?: FreeVideoClip[];
  width: number;
  height: number;
  fps: number;
  fileName?: string;
  format?: ExportFormat;
  codec?: ExportCodec;
  gifOptions?: GifExportOptions;
  sourceVolume: number;
  musicVolume: number;
  musicOffset: number;
  musicFadeIn?: number;
  musicFadeOut?: number;
  sfxClips?: SfxClip[];
  sfxVolume?: number;
  sfxMuted?: boolean;
  bitrateMbps: number;
  videoFrame: VideoFrame;
};

function clipTransformOf(clip: Clip | undefined, localTime = 0): ClipTransform | undefined {
  if (!clip) return undefined;
  const hasKfs = Boolean(clip.transformKeyframes?.length);
  if (!hasKfs && !clip.flipH && !clip.flipV && !clip.rotate && (!clip.zoom || clip.zoom <= 1.001)) {
    return undefined;
  }
  const qTime = quantizeTime(Math.max(0, localTime), clip.posterizeFps);
  const tr = hasKfs
    ? sampleClipTransform(
        { x: 0.5, y: 0.5, scale: clip.zoom ?? 1, rotation: 0, opacity: 1 },
        clip.transformKeyframes,
        qTime,
      )
    : null;
  return {
    flipH: clip.flipH,
    flipV: clip.flipV,
    rotate: clip.rotate,
    zoom: clip.zoom,
    ...(tr
      ? {
          kfX: tr.x,
          kfY: tr.y,
          kfScale: tr.scale,
          kfRotation: tr.rotation,
          kfOpacity: tr.opacity,
        }
      : {}),
  };
}

function isDrawableReady(media: DrawableMedia | null | undefined): media is DrawableMedia {
  if (!media) return false;
  if (typeof HTMLImageElement !== "undefined" && media instanceof HTMLImageElement) {
    return media.complete && media.naturalWidth > 0;
  }
  const vid = media as HTMLVideoElement;
  return vid.readyState >= 2;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gambar gagal dimuat untuk export."));
    img.src = url;
  });
}

function loadVideoElement(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.playsInline = true;
    video.preload = "auto";
    video.muted = true;

    const cleanup = () => {
      video.onloadeddata = null;
      video.onerror = null;
    };
    video.onloadeddata = () => {
      cleanup();
      resolve(video);
    };
    video.onerror = () => {
      cleanup();
      reject(new Error("Video gagal dimuat untuk export."));
    };
    video.src = url;
    video.load();
  });
}

function loadAudioBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
  return fetch(url)
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((buf) => (buf ? ctx.decodeAudioData(buf) : null))
    .catch(() => null);
}

export function getExportFormatSupport(): {
  mp4: boolean;
  webm: boolean;
  wav: boolean;
  gif: boolean;
  codecs: { h264: boolean; vp9: boolean; vp8: boolean };
} {
  const hasMR = typeof MediaRecorder !== "undefined";
  const h264 =
    hasMR &&
    (MediaRecorder.isTypeSupported("video/mp4;codecs=avc1.42E01E,mp4a.40.2") ||
      MediaRecorder.isTypeSupported("video/mp4;codecs=avc1") ||
      MediaRecorder.isTypeSupported("video/mp4"));
  const vp9 = hasMR && MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus");
  const vp8 = hasMR && MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus");
  const webm = hasMR && (vp9 || vp8 || MediaRecorder.isTypeSupported("video/webm"));
  const wav =
    typeof OfflineAudioContext !== "undefined" ||
    typeof (window as unknown as { webkitOfflineAudioContext?: unknown }).webkitOfflineAudioContext !== "undefined";
  return { mp4: h264, webm, wav, gif: true, codecs: { h264, vp9, vp8 } };
}

function pickRecorderMime(
  preferred: ExportFormat = "auto",
  codec: ExportCodec = "auto",
): { mimeType: string; ext: "mp4" | "webm" } {
  const h264List: Array<{ mimeType: string; ext: "mp4" | "webm" }> = [
    { mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", ext: "mp4" },
    { mimeType: "video/mp4", ext: "mp4" },
  ];
  const vp9List: Array<{ mimeType: string; ext: "mp4" | "webm" }> = [
    { mimeType: "video/webm;codecs=vp9,opus", ext: "webm" },
    { mimeType: "video/webm;codecs=vp9", ext: "webm" },
  ];
  const vp8List: Array<{ mimeType: string; ext: "mp4" | "webm" }> = [
    { mimeType: "video/webm;codecs=vp8,opus", ext: "webm" },
    { mimeType: "video/webm;codecs=vp8", ext: "webm" },
  ];
  const webmFallback: Array<{ mimeType: string; ext: "mp4" | "webm" }> = [
    { mimeType: "video/webm", ext: "webm" },
  ];

  let candidates: Array<{ mimeType: string; ext: "mp4" | "webm" }>;
  if (codec === "h264") {
    candidates = [...h264List, ...vp9List, ...vp8List, ...webmFallback];
  } else if (codec === "vp9") {
    candidates = [...vp9List, ...vp8List, ...webmFallback, ...h264List];
  } else if (codec === "vp8") {
    candidates = [...vp8List, ...vp9List, ...webmFallback, ...h264List];
  } else if (preferred === "webm") {
    candidates = [...vp9List, ...vp8List, ...webmFallback, ...h264List];
  } else {
    candidates = [...h264List, ...vp9List, ...vp8List, ...webmFallback];
  }

  if (typeof MediaRecorder === "undefined") {
    throw new Error("Browser ini belum mendukung perekaman video (MediaRecorder). Gunakan Chrome/Edge terbaru.");
  }
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
  }
  return { mimeType: "", ext: "webm" };
}

function seekVideoOnce(video: HTMLVideoElement, targetSec: number, timeoutMs = 600): Promise<void> {
  const clamped = Math.max(0, Number.isFinite(targetSec) ? targetSec : 0);
  if (Math.abs(video.currentTime - clamped) < 0.025 && video.readyState >= 2) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener("seeked", done);
      video.removeEventListener("error", done);
      resolve();
    };
    const timer = window.setTimeout(done, timeoutMs);
    video.addEventListener("seeked", done, { once: true });
    video.addEventListener("error", done, { once: true });
    try {
      video.currentTime = clamped;
    } catch {
      done();
    }
  });
}

async function exportAnimatedGif(
  args: ExportArgs,
  onProgress: (update: ExportProgressUpdate) => void,
  signal: AbortSignal,
): Promise<{ downloadUrl: string; fileName: string; jobId: string }> {
  const timeline = buildTimeline(args.clips);
  const totalDuration = timelineDuration(timeline);
  if (!timeline.length || totalDuration <= 0.05) {
    throw new Error("Add a video or image clip before exporting a GIF.");
  }

  const gifW = args.gifOptions?.width ?? 480;
  const gifFps = args.gifOptions?.fps ?? 12;
  const aspect = Math.max(0.25, args.height / Math.max(1, args.width));
  const outW = Math.max(2, Math.round(gifW / 2) * 2);
  const outH = Math.max(2, Math.round((outW * aspect) / 2) * 2);
  const totalFrames = Math.max(1, Math.round(totalDuration * gifFps));
  const delayCs = Math.max(2, Math.round(100 / gifFps));

  onProgress({ stage: "preparing", frame: 0, totalFrames, encode: 0 });
  await Promise.all([
    ...args.layers.map((layer) => ensureLayerFonts(layer.fontFamily, layer.fontWeight).catch(() => {})),
    ...(args.overlays ?? []).map((ov) => ensureOverlayImage(ov.src).catch(() => null)),
  ]);

  const mediaMap = new Map<string, DrawableMedia>();
  const videoElements: HTMLVideoElement[] = [];
  const uniqueUrls = new Map<string, "video" | "image">();
  const registerAsset = (asset: MediaAsset | undefined) => {
    if (!asset?.url || uniqueUrls.has(asset.url)) return;
    uniqueUrls.set(asset.url, asset.kind === "image" ? "image" : "video");
  };
  for (const clip of args.clips) {
    registerAsset(clip.asset);
    if (clip.nestedId && args.nestedSequences?.[clip.nestedId]) {
      for (const inner of args.nestedSequences[clip.nestedId].clips) registerAsset(inner.asset);
    }
  }
  for (const fclip of args.extraVideoClips ?? []) registerAsset(fclip.asset);

  await Promise.all(
    Array.from(uniqueUrls.entries()).map(async ([url, kind]) => {
      if (signal.aborted) throw abortError();
      try {
        if (kind === "image") {
          mediaMap.set(url, await loadImageElement(url));
        } else {
          const vid = await loadVideoElement(url);
          videoElements.push(vid);
          mediaMap.set(url, vid);
        }
      } catch {
        // skip unreadable asset
      }
    }),
  );

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D unavailable.");

  const compositor = new TransitionCompositor();
  const encoder = new AnimatedGifEncoder(outW, outH);
  clearMotionBlurTrails();

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw abortError();
      const t = Math.min(totalDuration, i / gifFps);
      const idx = timelineIndexAt(timeline, t);
      const item = timeline[idx];
      if (!item) continue;

      const localTime = Math.max(0, t - item.offset);
      const activeClip = item.clip;
      let mainMedia: DrawableMedia | null = mediaMap.get(activeClip.asset.url) ?? null;
      let activeKey = activeClip.key;
      let activeLocalTime = localTime;
      let activeBlur = sampleBlurAt(activeClip.blur ?? 0, activeClip.blurKeyframes, localTime);
      let activeEffects = activeClip.effects;
      let activePosterize = activeClip.posterizeFps;
      let activeBgRemoval = activeClip.bgRemoval;
      let mainTransform = clipTransformOf(activeClip, localTime);

      if (activeClip.nestedId && args.nestedSequences?.[activeClip.nestedId]) {
        const inner = resolveNestedClipAt(args.nestedSequences[activeClip.nestedId], localTime);
        if (inner) {
          const innerClip = inner.item.clip;
          const innerLocalTime = Math.max(0, localTime - inner.item.offset);
          mainMedia = mediaMap.get(innerClip.asset.url) ?? null;
          activeKey = innerClip.key;
          activeLocalTime = innerLocalTime;
          activeBlur = sampleBlurAt(innerClip.blur ?? 0, innerClip.blurKeyframes, innerLocalTime);
          activeEffects = innerClip.effects;
          activePosterize = innerClip.posterizeFps;
          mainTransform = clipTransformOf(innerClip, innerLocalTime);
          if (mainMedia && !(typeof HTMLImageElement !== "undefined" && mainMedia instanceof HTMLImageElement)) {
            await seekVideoOnce(mainMedia as HTMLVideoElement, inner.innerSourceTime);
          }
        }
      } else if (mainMedia && !(typeof HTMLImageElement !== "undefined" && mainMedia instanceof HTMLImageElement)) {
        await seekVideoOnce(mainMedia as HTMLVideoElement, activeClip.trimStart + localTime * clipSpeed(activeClip));
      }

      const trans = transitionAt(timeline, t);
      let incomingMedia: DrawableMedia | null = null;
      let incomingTransform: ClipTransform | undefined;
      if (trans) {
        const toItem = trans.to;
        const toLocal = Math.max(0, t - toItem.offset);
        incomingMedia = mediaMap.get(toItem.clip.asset.url) ?? null;
        incomingTransform = clipTransformOf(toItem.clip, toLocal);
        if (incomingMedia && !(typeof HTMLImageElement !== "undefined" && incomingMedia instanceof HTMLImageElement)) {
          await seekVideoOnce(incomingMedia as HTMLVideoElement, toItem.clip.trimStart + toLocal * clipSpeed(toItem.clip));
        }
      }

      const extraVideos: ExtraVideoEntry[] = [];
      for (const fclip of args.extraVideoClips ?? []) {
        const fLen = freeVideoClipLength(fclip);
        if (t < fclip.start - 0.02 || t > fclip.start + fLen + 0.02) continue;
        const fMedia = mediaMap.get(fclip.asset.url);
        if (!fMedia || (typeof HTMLImageElement !== "undefined" && fMedia instanceof HTMLImageElement)) continue;
        await seekVideoOnce(fMedia as HTMLVideoElement, fclip.trimStart + Math.max(0, t - fclip.start));
        if (isDrawableReady(fMedia)) {
          extraVideos.push({ clip: fclip, video: fMedia as HTMLVideoElement });
        }
      }

      const fromReady = isDrawableReady(mainMedia) ? mainMedia : null;
      const toReady = isDrawableReady(incomingMedia) ? incomingMedia : null;
      drawFrame(ctx, {
        width: outW,
        height: outH,
        video: fromReady,
        layers: args.layers,
        overlays: args.overlays ?? [],
        adjustmentLayers: args.adjustmentLayers ?? [],
        tracks: args.tracks,
        extraVideos,
        time: t,
        clipTime: activeLocalTime,
        videoFrame: args.videoFrame,
        clipTransform: mainTransform,
        clipBlur: activeBlur,
        clipEffects: activeEffects,
        clipPosterizeFps: activePosterize,
        clipCacheKey: activeKey,
        clipBgRemoval: activeBgRemoval,
        ghostInactive: false,
        renderMainVideo:
          trans && toReady
            ? (targetCtx) => {
                compositor.draw(targetCtx, outW, outH, {
                  from: fromReady,
                  to: toReady,
                  videoFrame: args.videoFrame,
                  fromTransform: mainTransform,
                  toTransform: incomingTransform,
                  time: t,
                  type: trans.to.clip.transition.type,
                  progress: trans.progress,
                });
              }
            : undefined,
      });

      const imgData = ctx.getImageData(0, 0, outW, outH);
      encoder.addFrame(imgData.data, delayCs);
      onProgress({
        stage: "frames",
        frame: i + 1,
        totalFrames,
        encode: 0,
      });
      if (i % 2 === 1) {
        await new Promise((r) => window.setTimeout(r, 0));
      }
    }

    onProgress({ stage: "encoding", frame: totalFrames, totalFrames, encode: 0.7 });
    const blob = encoder.finish();
    onProgress({ stage: "done", frame: totalFrames, totalFrames, encode: 1 });
    return {
      downloadUrl: URL.createObjectURL(blob),
      fileName: `${sanitizeFileBase(args.fileName)}.gif`,
      jobId: `gif-${Date.now()}`,
    };
  } finally {
    for (const v of videoElements) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
    compositor.dispose();
  }
}

function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels || 1);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([arrayBuffer], { type: "audio/wav" });
}

async function exportAudioWav(
  args: ExportArgs,
  onProgress: (update: ExportProgressUpdate) => void,
  signal: AbortSignal,
): Promise<{ downloadUrl: string; fileName: string; jobId: string }> {
  const timeline = buildTimeline(args.clips);
  const totalDuration = timelineDuration(timeline);
  const totalFrames = Math.max(1, Math.round(totalDuration * args.fps));
  if (!timeline.length || totalDuration <= 0.05) {
    throw new Error("Tambahkan video atau audio dulu sebelum export.");
  }
  if (signal.aborted) throw abortError();

  onProgress({ stage: "preparing", frame: 0, totalFrames, encode: 0 });
  const sampleRate = 44100;
  const offline = new OfflineAudioContext(2, Math.max(1, Math.ceil(totalDuration * sampleRate)), sampleRate);

  const bufCache = new Map<string, AudioBuffer | null>();
  const getBuf = async (url: string) => {
    if (!bufCache.has(url)) {
      try {
        const res = await fetch(url);
        const ab = res.ok ? await res.arrayBuffer() : null;
        bufCache.set(url, ab ? await offline.decodeAudioData(ab) : null);
      } catch {
        bufCache.set(url, null);
      }
    }
    return bufCache.get(url) ?? null;
  };

  if (args.sourceVolume > 0.001) {
    for (const item of timeline) {
      if (signal.aborted) throw abortError();
      const clip = item.clip;
      if (clip.nestedId || clip.asset.kind !== "video") continue;
      const vol = clipEffectiveVolume(clip) * args.sourceVolume;
      if (vol <= 0.001) continue;
      const buf = await getBuf(clip.asset.url);
      if (!buf) continue;
      const src = offline.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = clipSpeed(clip);
      const gain = offline.createGain();
      gain.gain.value = vol;
      src.connect(gain);
      gain.connect(offline.destination);
      const dur = Math.max(0.05, item.end - item.offset);
      try {
        src.start(item.offset, Math.max(0, clip.trimStart), dur * clipSpeed(clip));
      } catch {
        // ignore out-of-range
      }
    }
  }

  if (args.music?.url && args.musicVolume > 0.001) {
    const buf = await getBuf(args.music.url);
    if (buf) {
      const src = offline.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = offline.createGain();
      const fadeIn = Math.max(0, Math.min(totalDuration / 2, args.musicFadeIn || 0));
      const fadeOut = Math.max(0, Math.min(totalDuration / 2, args.musicFadeOut || 0));
      if (fadeIn > 0.01) {
        gain.gain.setValueAtTime(0, 0);
        gain.gain.linearRampToValueAtTime(args.musicVolume, fadeIn);
      } else {
        gain.gain.setValueAtTime(args.musicVolume, 0);
      }
      if (fadeOut > 0.01) {
        gain.gain.setValueAtTime(args.musicVolume, Math.max(fadeIn, totalDuration - fadeOut));
        gain.gain.linearRampToValueAtTime(0, totalDuration);
      }
      src.connect(gain);
      gain.connect(offline.destination);
      try {
        src.start(0, Math.max(0, args.musicOffset % buf.duration), totalDuration);
      } catch {
        // ignore
      }
    }
  }

  const sfxMasterVol = args.sfxVolume ?? 1;
  if (!args.sfxMuted && sfxMasterVol > 0.001 && args.sfxClips?.length) {
    for (const sfx of args.sfxClips) {
      if (signal.aborted) throw abortError();
      const vol = sfxClipEffectiveVolume(sfx) * sfxMasterVol;
      if (vol <= 0.001 || !sfx.asset?.url) continue;
      const buf = await getBuf(sfx.asset.url);
      if (!buf) continue;
      const src = offline.createBufferSource();
      src.buffer = buf;
      const gain = offline.createGain();
      const dur = sfxClipLength(sfx);
      const startAt = Math.max(0, sfx.start);
      const fadeIn = Math.max(0, Math.min(dur / 2, sfx.fadeIn ?? 0));
      const fadeOut = Math.max(0, Math.min(dur / 2, sfx.fadeOut ?? 0));
      if (fadeIn > 0.01) {
        gain.gain.setValueAtTime(0, startAt);
        gain.gain.linearRampToValueAtTime(vol, startAt + fadeIn);
      } else {
        gain.gain.setValueAtTime(vol, startAt);
      }
      if (fadeOut > 0.01) {
        gain.gain.setValueAtTime(vol, Math.max(startAt + fadeIn, startAt + dur - fadeOut));
        gain.gain.linearRampToValueAtTime(0, startAt + dur);
      }
      src.connect(gain);
      gain.connect(offline.destination);
      try {
        src.start(startAt, Math.max(0, sfx.trimStart), Math.max(0.05, dur));
      } catch {
        // ignore
      }
    }
  }

  onProgress({ stage: "encoding", frame: totalFrames, totalFrames, encode: 0.5 });
  const rendered = await offline.startRendering();
  if (signal.aborted) throw abortError();

  const wavBlob = encodeAudioBufferToWav(rendered);
  onProgress({ stage: "done", frame: totalFrames, totalFrames, encode: 1 });
  return {
    downloadUrl: URL.createObjectURL(wavBlob),
    fileName: `${sanitizeFileBase(args.fileName)}.wav`,
    jobId: `wav-${Date.now()}`,
  };
}

function sanitizeFileBase(name?: string): string {
  const raw = (name ?? "fasttrack-video").trim().replace(/\.(mp4|webm|wav|gif|srt|vtt)$/i, "");
  const clean = raw.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return clean || "fasttrack-video";
}

function abortError(): Error {
  const err = new Error("Export dibatalkan.");
  err.name = "AbortError";
  return err;
}

/**
 * 100% browser-based export powered by Canvas + Web Audio API + MediaRecorder.
 * Works directly on Vercel with zero FFmpeg server or secrets.
 */
export async function exportVideo(
  args: ExportArgs,
  onProgress: (update: ExportProgressUpdate) => void,
  signal: AbortSignal,
): Promise<{ downloadUrl: string; fileName: string; jobId: string }> {
  const { width, height, fps } = args;
  if (args.format === "wav") {
    return exportAudioWav(args, onProgress, signal);
  }
  if (args.format === "gif") {
    return exportAnimatedGif(args, onProgress, signal);
  }
  const timeline = buildTimeline(args.clips);
  const totalDuration = timelineDuration(timeline);
  const totalFrames = Math.max(1, Math.round(totalDuration * fps));

  if (!timeline.length || totalDuration <= 0.05) {
    throw new Error("Tambahkan video atau gambar dulu sebelum export.");
  }
  if (signal.aborted) throw abortError();

  onProgress({ stage: "preparing", frame: 0, totalFrames, encode: 0 });

  await Promise.all([
    ...args.layers.map((layer) => ensureLayerFonts(layer.fontFamily, layer.fontWeight).catch(() => {})),
    ...(args.overlays ?? []).map((ov) => ensureOverlayImage(ov.src).catch(() => null)),
  ]);

  const mediaMap = new Map<string, DrawableMedia>();
  const videoElements: HTMLVideoElement[] = [];
  const uniqueUrls = new Map<string, "video" | "image">();

  const registerAsset = (asset: MediaAsset | undefined) => {
    if (!asset?.url) return;
    if (!uniqueUrls.has(asset.url)) {
      uniqueUrls.set(asset.url, asset.kind === "image" ? "image" : "video");
    }
  };

  for (const clip of args.clips) {
    registerAsset(clip.asset);
    if (clip.nestedId && args.nestedSequences?.[clip.nestedId]) {
      for (const inner of args.nestedSequences[clip.nestedId].clips) {
        registerAsset(inner.asset);
      }
    }
  }
  for (const fclip of args.extraVideoClips ?? []) {
    registerAsset(fclip.asset);
  }

  await Promise.all(
    Array.from(uniqueUrls.entries()).map(async ([url, kind]) => {
      if (signal.aborted) throw abortError();
      try {
        if (kind === "image") {
          const img = await loadImageElement(url);
          mediaMap.set(url, img);
        } else {
          const vid = await loadVideoElement(url);
          videoElements.push(vid);
          mediaMap.set(url, vid);
        }
      } catch {
        // Skip unreadable asset gracefully instead of crashing the whole export.
      }
    }),
  );

  // Offscreen canvas for frame compositing
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(2, Math.round(width / 2) * 2);
  canvas.height = Math.max(2, Math.round(height / 2) * 2);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D tidak tersedia di browser ini.");

  const { mimeType, ext } = pickRecorderMime(args.format ?? "auto", args.codec ?? "auto");
  const canvasStream = canvas.captureStream(fps);

  // Mix source clip audio + music + SFX into Web Audio destination
  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  const scheduledAudioSources: AudioBufferSourceNode[] = [];

  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      await audioCtx.resume().catch(() => {});
      audioDest = audioCtx.createMediaStreamDestination();
      const baseTime = audioCtx.currentTime + 0.08;

      const bufferCache = new Map<string, AudioBuffer | null>();
      const getBuf = async (url: string) => {
        if (bufferCache.has(url)) return bufferCache.get(url) ?? null;
        const buf = await loadAudioBuffer(audioCtx!, url);
        bufferCache.set(url, buf);
        return buf;
      };

      // Schedule main video clip audio
      if (args.sourceVolume > 0.001) {
        for (const item of timeline) {
          if (item.clip.asset.kind !== "video" || item.clip.nestedId) continue;
          const vol = clipEffectiveVolume(item.clip) * args.sourceVolume;
          if (vol <= 0.001) continue;
          const buf = await getBuf(item.clip.asset.url);
          if (!buf) continue;
          const src = audioCtx.createBufferSource();
          src.buffer = buf;
          const spd = clipSpeed(item.clip);
          src.playbackRate.value = spd;
          const gain = audioCtx.createGain();
          gain.gain.value = vol;
          src.connect(gain);
          gain.connect(audioDest);
          const trimDur = Math.max(0.05, Math.min(buf.duration - item.clip.trimStart, item.clip.trimEnd - item.clip.trimStart));
          try {
            src.start(baseTime + item.offset, Math.max(0, item.clip.trimStart), trimDur);
            scheduledAudioSources.push(src);
          } catch {
            // ignore out-of-range buffer start
          }
        }
      }

      // Schedule background music with offset & fade in/out
      if (args.music?.url && args.musicVolume > 0.001) {
        const buf = await getBuf(args.music.url);
        if (buf) {
          const src = audioCtx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          const gain = audioCtx.createGain();
          const targetVol = Math.max(0, Math.min(1.5, args.musicVolume));
          const fadeIn = Math.max(0, Math.min(totalDuration / 2, args.musicFadeIn ?? 0));
          const fadeOut = Math.max(0, Math.min(totalDuration / 2, args.musicFadeOut ?? 0));

          if (fadeIn > 0.01) {
            gain.gain.setValueAtTime(0, baseTime);
            gain.gain.linearRampToValueAtTime(targetVol, baseTime + fadeIn);
          } else {
            gain.gain.setValueAtTime(targetVol, baseTime);
          }
          if (fadeOut > 0.01) {
            const fadeOutStart = Math.max(baseTime + fadeIn, baseTime + totalDuration - fadeOut);
            gain.gain.setValueAtTime(targetVol, fadeOutStart);
            gain.gain.linearRampToValueAtTime(0, baseTime + totalDuration);
          }

          src.connect(gain);
          gain.connect(audioDest);
          try {
            const offset = buf.duration > 0 ? Math.max(0, args.musicOffset % buf.duration) : 0;
            src.start(baseTime, offset, totalDuration);
            scheduledAudioSources.push(src);
          } catch {
            // ignore
          }
        }
      }

      // Schedule SFX / voiceover clips
      if (!args.sfxMuted && (args.sfxVolume ?? 1) > 0.001) {
        for (const sfx of args.sfxClips ?? []) {
          const vol = sfxClipEffectiveVolume(sfx) * (args.sfxVolume ?? 1);
          if (vol <= 0.001 || !sfx.asset?.url) continue;
          const buf = await getBuf(sfx.asset.url);
          if (!buf) continue;
          const src = audioCtx.createBufferSource();
          src.buffer = buf;
          const gain = audioCtx.createGain();
          const dur = sfxClipLength(sfx);
          const startAt = baseTime + Math.max(0, sfx.start);
          const fadeIn = Math.max(0, Math.min(dur / 2, sfx.fadeIn ?? 0));
          const fadeOut = Math.max(0, Math.min(dur / 2, sfx.fadeOut ?? 0));
          if (fadeIn > 0.01) {
            gain.gain.setValueAtTime(0, startAt);
            gain.gain.linearRampToValueAtTime(vol, startAt + fadeIn);
          } else {
            gain.gain.setValueAtTime(vol, startAt);
          }
          if (fadeOut > 0.01) {
            gain.gain.setValueAtTime(vol, Math.max(startAt + fadeIn, startAt + dur - fadeOut));
            gain.gain.linearRampToValueAtTime(0, startAt + dur);
          }
          src.connect(gain);
          gain.connect(audioDest);
          try {
            src.start(startAt, Math.max(0, sfx.trimStart), Math.max(0.05, dur));
            scheduledAudioSources.push(src);
          } catch {
            // ignore
          }
        }
      }
    }
  } catch {
    // Continue with silent video export if Web Audio fails
  }

  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...(audioDest ? audioDest.stream.getAudioTracks() : []),
  ]);

  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(combinedStream, {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: Math.max(1_500_000, Math.round(args.bitrateMbps * 1_000_000)),
  });

  const doneBlob = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onerror = () => reject(new Error("Perekaman video gagal di browser."));
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType || "video/webm" }));
    };
  });

  const compositor = new TransitionCompositor();
  clearMotionBlurTrails();

  const dispose = () => {
    for (const src of scheduledAudioSources) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
    }
    for (const v of videoElements) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
    compositor.dispose();
  };

  try {
    // Sync all videos to their starting positions before recording
    const syncVideo = (media: DrawableMedia | null | undefined, targetSec: number, shouldPlay: boolean, rate: number) => {
      if (!media || (typeof HTMLImageElement !== "undefined" && media instanceof HTMLImageElement)) {
        return;
      }
      const vid = media as HTMLVideoElement;
      const clampedTarget = Math.max(0, Number.isFinite(targetSec) ? targetSec : 0);
      if (Math.abs(vid.playbackRate - rate) > 0.05) {
        vid.playbackRate = Math.max(0.25, Math.min(4, rate));
      }
      if (Math.abs(vid.currentTime - clampedTarget) > 0.14) {
        try {
          vid.currentTime = clampedTarget;
        } catch {
          // ignore
        }
      }
      if (shouldPlay && vid.paused) {
        void vid.play().catch(() => {});
      } else if (!shouldPlay && !vid.paused) {
        vid.pause();
      }
    };

    const drawAt = (globalTime: number) => {
      const idx = timelineIndexAt(timeline, globalTime);
      const item = timeline[idx];
      if (!item) return;

      const localTime = Math.max(0, globalTime - item.offset);
      const activeClip = item.clip;
      let mainMedia: DrawableMedia | null = mediaMap.get(activeClip.asset.url) ?? null;
      let activeKey = activeClip.key;
      let activeLocalTime = localTime;
      let activeBlur = sampleBlurAt(activeClip.blur ?? 0, activeClip.blurKeyframes, localTime);
      let activeEffects = activeClip.effects;
      let activePosterize = activeClip.posterizeFps;
      let activeBgRemoval = activeClip.bgRemoval;
      let mainTransform = clipTransformOf(activeClip, localTime);

      if (activeClip.nestedId && args.nestedSequences?.[activeClip.nestedId]) {
        const inner = resolveNestedClipAt(args.nestedSequences[activeClip.nestedId], localTime);
        if (inner) {
          const innerClip = inner.item.clip;
          const innerLocalTime = Math.max(0, localTime - inner.item.offset);
          mainMedia = mediaMap.get(innerClip.asset.url) ?? null;
          activeKey = innerClip.key;
          activeLocalTime = innerLocalTime;
          activeBlur = sampleBlurAt(innerClip.blur ?? 0, innerClip.blurKeyframes, innerLocalTime);
          activeEffects = innerClip.effects;
          activePosterize = innerClip.posterizeFps;
          mainTransform = clipTransformOf(innerClip, innerLocalTime);
          syncVideo(mainMedia, inner.innerSourceTime, true, clipSpeed(innerClip) * clipSpeed(activeClip));
        }
      } else {
        const srcTime = activeClip.trimStart + localTime * clipSpeed(activeClip);
        syncVideo(mainMedia, srcTime, true, clipSpeed(activeClip));
      }

      // Handle transition between consecutive clips
      const trans = transitionAt(timeline, globalTime);
      let incomingMedia: DrawableMedia | null = null;
      let incomingTransform: ClipTransform | undefined;
      if (trans) {
        const toItem = trans.to;
        const toLocal = Math.max(0, globalTime - toItem.offset);
        incomingMedia = mediaMap.get(toItem.clip.asset.url) ?? null;
        incomingTransform = clipTransformOf(toItem.clip, toLocal);
        syncVideo(incomingMedia, toItem.clip.trimStart + toLocal * clipSpeed(toItem.clip), true, clipSpeed(toItem.clip));
      }

      // Pause videos not needed right now
      const activeSet = new Set<DrawableMedia>();
      if (mainMedia) activeSet.add(mainMedia);
      if (incomingMedia) activeSet.add(incomingMedia);

      const extraVideos: ExtraVideoEntry[] = [];
      for (const fclip of args.extraVideoClips ?? []) {
        const fLen = freeVideoClipLength(fclip);
        if (globalTime < fclip.start - 0.02 || globalTime > fclip.start + fLen + 0.02) continue;
        const fMedia = mediaMap.get(fclip.asset.url);
        if (!fMedia) continue;
        activeSet.add(fMedia);
        const fLocal = Math.max(0, globalTime - fclip.start);
        syncVideo(fMedia, fclip.trimStart + fLocal, true, 1);
        if (
          isDrawableReady(fMedia) &&
          !(typeof HTMLImageElement !== "undefined" && fMedia instanceof HTMLImageElement)
        ) {
          extraVideos.push({
            clip: fclip,
            video: fMedia as HTMLVideoElement,
          });
        }
      }

      for (const v of videoElements) {
        if (!activeSet.has(v) && !v.paused) v.pause();
      }

      const fromReady = isDrawableReady(mainMedia) ? mainMedia : null;
      const toReady = isDrawableReady(incomingMedia) ? incomingMedia : null;

      drawFrame(ctx, {
        width: canvas.width,
        height: canvas.height,
        video: fromReady,
        layers: args.layers,
        overlays: args.overlays ?? [],
        adjustmentLayers: args.adjustmentLayers ?? [],
        tracks: args.tracks,
        extraVideos,
        time: globalTime,
        clipTime: activeLocalTime,
        videoFrame: args.videoFrame,
        clipTransform: mainTransform,
        clipBlur: activeBlur,
        clipEffects: activeEffects,
        clipPosterizeFps: activePosterize,
        clipCacheKey: activeKey,
        clipBgRemoval: activeBgRemoval,
        ghostInactive: false,
        renderMainVideo:
          trans && toReady
            ? (targetCtx) => {
                compositor.draw(targetCtx, canvas.width, canvas.height, {
                  from: fromReady,
                  to: toReady,
                  videoFrame: args.videoFrame,
                  fromTransform: mainTransform,
                  toTransform: incomingTransform,
                  time: globalTime,
                  type: trans.to.clip.transition.type,
                  progress: trans.progress,
                });
              }
            : undefined,
      });
    };

    // Draw initial frame before starting recorder so stream starts clean
    drawAt(0);
    recorder.start(250);

    const startWall = performance.now();
    await new Promise<void>((resolve, reject) => {
      let lastReport = 0;
      const step = (now: number) => {
        if (signal.aborted) {
          reject(abortError());
          return;
        }
        const elapsedSec = (now - startWall) / 1000;
        const t = Math.min(totalDuration, elapsedSec);
        drawAt(t);

        const frameNum = Math.min(totalFrames, Math.round(t * fps));
        if (now - lastReport > 80 || elapsedSec >= totalDuration) {
          lastReport = now;
          onProgress({
            stage: "frames",
            frame: frameNum,
            totalFrames,
            encode: 0,
          });
        }

        if (elapsedSec >= totalDuration) {
          resolve();
          return;
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });

    onProgress({ stage: "encoding", frame: totalFrames, totalFrames, encode: 0.5 });
    recorder.stop();
    const blob = await doneBlob;

    onProgress({ stage: "done", frame: totalFrames, totalFrames, encode: 1 });
    const downloadUrl = URL.createObjectURL(blob);
    const fileName = `${sanitizeFileBase(args.fileName)}.${ext}`;

    return {
      downloadUrl,
      fileName,
      jobId: `local-${Date.now()}`,
    };
  } finally {
    if (recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    dispose();
  }
}
