import { clamp, uid } from "./format";
import { clipLength, clipSpeed, type Clip } from "./types";

export type AutoClipRule = "scenes" | "silence" | "highlights";

export type AutoClipSegment = {
  id: string;
  /** Source time in seconds relative to asset start (inside trimStart..trimEnd). */
  start: number;
  end: number;
  score: number; // 0..1 normalized energy/change score
  kind: "scene" | "speech" | "highlight";
  keep: boolean;
};

export type SceneAnalyzeOptions = {
  sensitivity: number; // 0.1..1 (higher = more cuts)
  minClipDuration: number; // seconds (0.5..10)
};

export type SilenceAnalyzeOptions = {
  thresholdDb: number; // -55..-15 dB
  minPauseSec: number; // 0.2..2.0 s
  paddingSec: number; // 0..0.5 s
};

export type HighlightAnalyzeOptions = {
  count: number; // 1..12
  segmentDuration: number; // 3..30 s
};

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    const err = new Error("Analysis cancelled.");
    err.name = "AbortError";
    throw err;
  }
}

function loadOffscreenVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.crossOrigin = "anonymous";
    v.playsInline = true;
    v.muted = true;
    v.preload = "auto";
    v.onloadeddata = () => resolve(v);
    v.onerror = () => reject(new Error("Could not load video for analysis."));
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

function disposeVideo(v: HTMLVideoElement) {
  v.pause();
  v.removeAttribute("src");
  v.load();
}

function computeHistogramAndLuma(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const img = ctx.getImageData(0, 0, w, h).data;
  const bins = new Float32Array(16);
  const luma = new Float32Array(w * h);
  let idx = 0;
  for (let i = 0; i < img.length; i += 4) {
    const y = (0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2]) / 255;
    luma[idx++] = y;
    const bin = Math.min(15, Math.floor(y * 16));
    bins[bin] += 1;
  }
  const inv = 1 / (w * h);
  for (let b = 0; b < 16; b++) bins[b] *= inv;
  return { bins, luma };
}

function frameDifference(
  prev: { bins: Float32Array; luma: Float32Array },
  curr: { bins: Float32Array; luma: Float32Array },
): number {
  let histDiff = 0;
  for (let b = 0; b < 16; b++) {
    histDiff += Math.abs(curr.bins[b] - prev.bins[b]);
  }
  histDiff *= 0.5; // 0..1

  let pixelDiff = 0;
  for (let i = 0; i < curr.luma.length; i++) {
    pixelDiff += Math.abs(curr.luma[i] - prev.luma[i]);
  }
  pixelDiff /= Math.max(1, curr.luma.length);

  return Math.min(1, histDiff * 0.55 + pixelDiff * 1.45);
}

async function decodeClipAudioEnvelope(
  clip: Clip,
  windowSec = 0.05,
): Promise<{ rms: Float32Array; windowSec: number; duration: number } | null> {
  try {
    const res = await fetch(clip.asset.url);
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    if (!ab.byteLength) return null;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    try {
      const decoded = await ctx.decodeAudioData(ab);
      const sr = decoded.sampleRate;
      const startSample = Math.max(0, Math.floor(clip.trimStart * sr));
      const endSample = Math.min(decoded.length, Math.ceil(clip.trimEnd * sr));
      const totalSamples = Math.max(0, endSample - startSample);
      if (totalSamples < sr * 0.1) return null;

      const winSamples = Math.max(64, Math.floor(windowSec * sr));
      const winCount = Math.ceil(totalSamples / winSamples);
      const rms = new Float32Array(winCount);
      const ch0 = decoded.getChannelData(0);
      const ch1 = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : null;

      for (let w = 0; w < winCount; w++) {
        const s0 = startSample + w * winSamples;
        const s1 = Math.min(endSample, s0 + winSamples);
        let sum = 0;
        for (let i = s0; i < s1; i++) {
          const val = ch1 ? 0.5 * (ch0[i] + ch1[i]) : ch0[i];
          sum += val * val;
        }
        rms[w] = Math.sqrt(sum / Math.max(1, s1 - s0));
      }
      return { rms, windowSec, duration: totalSamples / sr };
    } finally {
      void ctx.close().catch(() => {});
    }
  } catch {
    return null;
  }
}

export async function analyzeSceneChanges(
  clip: Clip,
  opts: SceneAnalyzeOptions,
  onProgress: (p: number) => void,
  signal?: AbortSignal,
): Promise<AutoClipSegment[]> {
  if (clip.asset.kind !== "video") {
    throw new Error("Scene detection requires a video clip.");
  }

  const video = await loadOffscreenVideo(clip.asset.url);
  const w = 64;
  const h = 36;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    disposeVideo(video);
    throw new Error("Canvas 2D unavailable.");
  }

  try {
    const start = Math.max(0, clip.trimStart);
    const end = Math.max(start + 0.3, Math.min(clip.trimEnd, video.duration || clip.trimEnd));
    const span = end - start;
    const step = span > 90 ? 0.5 : span > 30 ? 0.3 : 0.2;
    const times: number[] = [];
    for (let t = start; t < end - 0.05; t += step) times.push(t);
    if (!times.length) times.push(start);

    // Higher sensitivity -> lower threshold
    const cutThreshold = clamp(0.56 - opts.sensitivity * 0.42, 0.12, 0.52);
    const minLen = Math.max(0.4, opts.minClipDuration);
    const cuts: Array<{ time: number; score: number }> = [];
    let prev: { bins: Float32Array; luma: Float32Array } | null = null;
    let lastCutTime = start;

    for (let i = 0; i < times.length; i++) {
      throwIfAborted(signal);
      await seekVideo(video, times[i]);
      ctx.drawImage(video, 0, 0, w, h);
      const curr = computeHistogramAndLuma(ctx, w, h);
      if (prev) {
        const diff = frameDifference(prev, curr);
        if (diff >= cutThreshold && times[i] - lastCutTime >= minLen && end - times[i] >= minLen * 0.6) {
          cuts.push({ time: Math.round(times[i] * 100) / 100, score: Math.min(1, diff / 0.65) });
          lastCutTime = times[i];
        }
      }
      prev = curr;
      onProgress((i + 1) / times.length);
    }

    const boundaries = [start, ...cuts.map((c) => c.time), end];
    const segments: AutoClipSegment[] = [];
    for (let i = 0; i < boundaries.length - 1; i++) {
      const s = Math.round(boundaries[i] * 100) / 100;
      const e = Math.round(boundaries[i + 1] * 100) / 100;
      if (e - s < 0.15) continue;
      segments.push({
        id: uid("sc"),
        start: s,
        end: e,
        score: cuts[i]?.score ?? 0.6,
        kind: "scene",
        keep: true,
      });
    }
    return segments;
  } finally {
    disposeVideo(video);
  }
}

export async function analyzeSilenceRemoval(
  clip: Clip,
  opts: SilenceAnalyzeOptions,
  onProgress: (p: number) => void,
  signal?: AbortSignal,
): Promise<AutoClipSegment[]> {
  throwIfAborted(signal);
  onProgress(0.2);

  const env = await decodeClipAudioEnvelope(clip, 0.05);
  if (!env) {
    throw new Error("NO_AUDIO");
  }
  throwIfAborted(signal);
  onProgress(0.7);

  const linThreshold = Math.pow(10, opts.thresholdDb / 20);
  const { rms, windowSec, duration } = env;
  const startBase = clip.trimStart;
  const endLimit = startBase + duration;

  // Mark silent windows
  const active: boolean[] = new Array(rms.length);
  for (let i = 0; i < rms.length; i++) {
    active[i] = rms[i] >= linThreshold;
  }

  // Group into speech spans, bridging short pauses < minPauseSec
  const minPauseWins = Math.max(1, Math.round(opts.minPauseSec / windowSec));
  const rawRanges: Array<{ start: number; end: number; peak: number }> = [];
  let inSpeech = false;
  let speechStart = 0;
  let silentRun = 0;
  let peak = 0;

  for (let i = 0; i < active.length; i++) {
    if (active[i]) {
      if (!inSpeech) {
        inSpeech = true;
        speechStart = i;
        peak = rms[i];
      } else if (rms[i] > peak) {
        peak = rms[i];
      }
      silentRun = 0;
    } else if (inSpeech) {
      silentRun++;
      if (silentRun >= minPauseWins) {
        const speechEnd = i - silentRun + 1;
        rawRanges.push({
          start: startBase + speechStart * windowSec,
          end: startBase + speechEnd * windowSec,
          peak,
        });
        inSpeech = false;
        silentRun = 0;
        peak = 0;
      }
    }
  }
  if (inSpeech) {
    rawRanges.push({
      start: startBase + speechStart * windowSec,
      end: endLimit,
      peak,
    });
  }

  onProgress(1);
  if (!rawRanges.length) {
    throw new Error("EMPTY_AUDIO");
  }

  // Add gentle padding and merge overlapping padded speech segments
  const padded = rawRanges
    .map((r) => ({
      start: clamp(r.start - opts.paddingSec, startBase, endLimit),
      end: clamp(r.end + opts.paddingSec, startBase, endLimit),
      peak: r.peak,
    }))
    .filter((r) => r.end - r.start >= 0.2);

  const merged: Array<{ start: number; end: number; peak: number }> = [];
  for (const r of padded) {
    const prev = merged[merged.length - 1];
    if (prev && r.start <= prev.end + 0.08) {
      prev.end = Math.max(prev.end, r.end);
      prev.peak = Math.max(prev.peak, r.peak);
    } else {
      merged.push({ ...r });
    }
  }

  const maxPeak = Math.max(0.001, ...merged.map((m) => m.peak));
  return merged.map((m) => ({
    id: uid("sp"),
    start: Math.round(m.start * 100) / 100,
    end: Math.round(m.end * 100) / 100,
    score: clamp(m.peak / maxPeak, 0.1, 1),
    kind: "speech",
    keep: true,
  }));
}

export async function analyzePeakHighlights(
  clip: Clip,
  opts: HighlightAnalyzeOptions,
  onProgress: (p: number) => void,
  signal?: AbortSignal,
): Promise<AutoClipSegment[]> {
  const start = Math.max(0, clip.trimStart);
  const end = Math.max(start + 0.5, clip.trimEnd);
  const totalSpan = end - start;
  const segLen = clamp(opts.segmentDuration, 2, Math.max(2, totalSpan));

  if (totalSpan <= segLen + 0.5) {
    onProgress(1);
    return [
      {
        id: uid("hl"),
        start: Math.round(start * 100) / 100,
        end: Math.round(end * 100) / 100,
        score: 1,
        kind: "highlight",
        keep: true,
      },
    ];
  }

  const env = await decodeClipAudioEnvelope(clip, 0.2);
  throwIfAborted(signal);
  onProgress(0.35);

  // Sample visual motion deltas at 1s step for combined energy score
  const motionBins: Array<{ time: number; val: number }> = [];
  if (clip.asset.kind === "video") {
    const video = await loadOffscreenVideo(clip.asset.url);
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 27;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    try {
      if (ctx) {
        const step = totalSpan > 120 ? 1.5 : 0.75;
        let prev: { bins: Float32Array; luma: Float32Array } | null = null;
        const times: number[] = [];
        for (let t = start; t < end - 0.1; t += step) times.push(t);
        for (let i = 0; i < times.length; i++) {
          throwIfAborted(signal);
          await seekVideo(video, times[i]);
          ctx.drawImage(video, 0, 0, 48, 27);
          const curr = computeHistogramAndLuma(ctx, 48, 27);
          if (prev) {
            motionBins.push({ time: times[i], val: frameDifference(prev, curr) });
          }
          prev = curr;
          onProgress(0.35 + ((i + 1) / Math.max(1, times.length)) * 0.55);
        }
      }
    } finally {
      disposeVideo(video);
    }
  }

  // Score sliding windows
  const hop = Math.max(0.5, Math.min(2, segLen / 4));
  const candidates: Array<{ start: number; end: number; rawScore: number }> = [];

  for (let s = start; s <= end - segLen + 0.05; s += hop) {
    const e = Math.min(end, s + segLen);
    let audioScore = 0;
    if (env && env.rms.length) {
      const i0 = Math.max(0, Math.floor((s - start) / env.windowSec));
      const i1 = Math.min(env.rms.length, Math.ceil((e - start) / env.windowSec));
      let sum = 0;
      let peak = 0;
      for (let i = i0; i < i1; i++) {
        sum += env.rms[i];
        if (env.rms[i] > peak) peak = env.rms[i];
      }
      const avg = sum / Math.max(1, i1 - i0);
      audioScore = avg * 0.65 + peak * 0.35;
    }

    let motionScore = 0;
    if (motionBins.length) {
      let mSum = 0;
      let mCount = 0;
      for (const b of motionBins) {
        if (b.time >= s && b.time <= e) {
          mSum += b.val;
          mCount++;
        }
      }
      motionScore = mCount > 0 ? mSum / mCount : 0;
    }

    candidates.push({
      start: s,
      end: e,
      rawScore: env ? audioScore * 0.65 + motionScore * 0.35 : motionScore + 0.01,
    });
  }

  candidates.sort((a, b) => b.rawScore - a.rawScore);

  const picked: Array<{ start: number; end: number; rawScore: number }> = [];
  const targetCount = clamp(opts.count, 1, 12);
  for (const c of candidates) {
    if (picked.length >= targetCount) break;
    const overlaps = picked.some(
      (p) => Math.min(p.end, c.end) - Math.max(p.start, c.start) > segLen * 0.25,
    );
    if (!overlaps) picked.push(c);
  }

  picked.sort((a, b) => a.start - b.start);
  const maxScore = Math.max(0.001, ...picked.map((p) => p.rawScore));
  onProgress(1);

  return picked.map((p) => ({
    id: uid("hl"),
    start: Math.round(p.start * 100) / 100,
    end: Math.round(p.end * 100) / 100,
    score: clamp(p.rawScore / maxScore, 0.15, 1),
    kind: "highlight",
    keep: true,
  }));
}

export function buildClipsFromSegments(sourceClip: Clip, segments: AutoClipSegment[]): Clip[] {
  const kept = segments.filter((s) => s.keep && s.end - s.start >= 0.15);
  if (!kept.length) return [];
  const srcLen = Math.max(0.2, clipLength(sourceClip) * clipSpeed(sourceClip));
  void srcLen;
  return kept.map((seg, idx) => ({
    ...sourceClip,
    key: idx === 0 ? sourceClip.key : uid("clip"),
    trimStart: Math.round(clamp(seg.start, 0, sourceClip.asset.duration || seg.end) * 100) / 100,
    trimEnd: Math.round(clamp(seg.end, seg.start + 0.15, sourceClip.asset.duration || seg.end) * 100) / 100,
    // Reset clip-local keyframes on subsequent split pieces so offsets stay clean
    ...(idx > 0 ? { transformKeyframes: undefined, blurKeyframes: undefined } : {}),
  }));
}
