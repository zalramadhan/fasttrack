import { clamp, uid } from "./format";
import {
  buildTimeline,
  clipEffectiveVolume,
  clipSpeed,
  freeVideoClipLength,
  sfxClipEffectiveVolume,
  sfxClipLength,
  timelineDuration,
  type Clip,
  type FreeVideoClip,
  type MediaAsset,
  type SfxClip,
  type TextLayer,
  type TextTransform,
} from "./types";

export type CaptionLanguage = "auto" | "indonesian" | "english";
export type CaptionModelSize = "tiny" | "base";
export type CaptionPlacement = "bottom" | "lower" | "center";
export type CaptionStyleId = "classic-box" | "bold-reels" | "minimal-clean" | "highlight-pop";
export type CaptionAudioSource = "all" | "timeline" | "sfx" | "file" | `clip:${string}`;

export type CaptionWord = {
  text: string;
  start: number;
  end: number;
};

export type CaptionSegment = {
  id: string;
  text: string;
  start: number;
  end: number;
  words?: CaptionWord[];
};

export type WhisperRawChunk = {
  text?: string;
  timestamp?: [number | null, number | null];
};

export type CaptionStylePreset = {
  id: CaptionStyleId;
  labelEn: string;
  labelId: string;
  previewBg: string;
  previewColor: string;
  previewOutline?: string;
  patch: Partial<TextLayer>;
};

export const CAPTION_STYLE_PRESETS: CaptionStylePreset[] = [
  {
    id: "classic-box",
    labelEn: "Classic Box",
    labelId: "Kotak Klasik",
    previewBg: "rgba(0,0,0,0.72)",
    previewColor: "#ffffff",
    patch: {
      fontFamily: "Plus Jakarta Sans",
      fontSize: 56,
      fontWeight: 700,
      letterSpacing: 0,
      lineHeight: 1.2,
      color: "#FFFFFF",
      outlineWidth: 0,
      outlineColor: "#000000",
      bgColor: "#000000",
      bgOpacity: 0.68,
      bgPadding: 20,
      bgRadius: 16,
      shadowBlur: 0,
      shadowOpacity: 0,
      enter: "fade",
      exit: "fade",
      animDuration: 0.2,
      maxWidth: 0.86,
      align: "center",
    },
  },
  {
    id: "bold-reels",
    labelEn: "Bold Reels",
    labelId: "Reels Tebal",
    previewBg: "transparent",
    previewColor: "#ffffff",
    previewOutline: "0 2px 0 #000, 1px 0 0 #000, -1px 0 0 #000, 0 -1px 0 #000",
    patch: {
      fontFamily: "Montserrat",
      fontSize: 66,
      fontWeight: 800,
      letterSpacing: 1,
      lineHeight: 1.12,
      color: "#FFFFFF",
      outlineWidth: 6,
      outlineColor: "#000000",
      bgOpacity: 0,
      bgPadding: 0,
      bgRadius: 0,
      shadowColor: "#000000",
      shadowBlur: 14,
      shadowOpacity: 0.55,
      enter: "pop",
      exit: "none",
      animDuration: 0.18,
      maxWidth: 0.88,
      align: "center",
    },
  },
  {
    id: "minimal-clean",
    labelEn: "Minimal Clean",
    labelId: "Minimalis",
    previewBg: "transparent",
    previewColor: "#f8fafc",
    previewOutline: "0 1px 6px rgba(0,0,0,0.8)",
    patch: {
      fontFamily: "DM Sans",
      fontSize: 52,
      fontWeight: 600,
      letterSpacing: 0,
      lineHeight: 1.24,
      color: "#F8FAFC",
      outlineWidth: 0,
      outlineColor: "#000000",
      bgOpacity: 0,
      bgPadding: 0,
      bgRadius: 0,
      shadowColor: "#000000",
      shadowBlur: 16,
      shadowOpacity: 0.78,
      enter: "fade",
      exit: "fade",
      animDuration: 0.22,
      maxWidth: 0.86,
      align: "center",
    },
  },
  {
    id: "highlight-pop",
    labelEn: "Highlight Pop",
    labelId: "Sorot Pop",
    previewBg: "transparent",
    previewColor: "#facc15",
    previewOutline: "0 2px 0 #111827, 1px 0 0 #111827, -1px 0 0 #111827, 0 -1px 0 #111827",
    patch: {
      fontFamily: "Poppins",
      fontSize: 64,
      fontWeight: 800,
      letterSpacing: 0.5,
      lineHeight: 1.15,
      color: "#FACC15",
      outlineWidth: 5,
      outlineColor: "#111827",
      bgOpacity: 0,
      bgPadding: 0,
      bgRadius: 0,
      shadowColor: "#000000",
      shadowBlur: 12,
      shadowOpacity: 0.6,
      enter: "pop",
      exit: "none",
      animDuration: 0.16,
      maxWidth: 0.88,
      align: "center",
    },
  },
];

export const CAPTION_PLACEMENTS: Record<CaptionPlacement, number> = {
  bottom: 0.84,
  lower: 0.7,
  center: 0.5,
};

export const WORDS_PER_CAPTION_OPTIONS = [2, 3, 4, 6, 8, 0] as const; // 0 = full sentence

export function normalizeWhisperWords(
  chunks: WhisperRawChunk[],
  fallbackText: string,
  maxDuration: number,
): CaptionWord[] {
  const words: CaptionWord[] = [];
  const safeMax = Math.max(0.2, maxDuration);

  for (let i = 0; i < chunks.length; i++) {
    const raw = (chunks[i].text ?? "").trim();
    if (!raw) continue;

    const tsStart = chunks[i].timestamp?.[0];
    const tsEnd = chunks[i].timestamp?.[1];
    const prevEnd = words.length ? words[words.length - 1].end : 0;

    let start = typeof tsStart === "number" && Number.isFinite(tsStart) ? Math.max(0, tsStart) : prevEnd;
    let end =
      typeof tsEnd === "number" && Number.isFinite(tsEnd)
        ? Math.max(start + 0.08, tsEnd)
        : i < chunks.length - 1 && typeof chunks[i + 1].timestamp?.[0] === "number"
          ? Math.max(start + 0.08, Number(chunks[i + 1].timestamp![0]))
          : Math.min(safeMax, start + 0.65);

    start = clamp(start, 0, safeMax);
    end = clamp(Math.max(start + 0.08, end), 0, safeMax);

    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length <= 1) {
      words.push({ text: raw, start, end });
    } else {
      const span = Math.max(0.1, end - start);
      const step = span / parts.length;
      parts.forEach((word, idx) => {
        words.push({
          text: word,
          start: Math.round((start + idx * step) * 100) / 100,
          end: Math.round((start + (idx + 1) * step) * 100) / 100,
        });
      });
    }
  }

  if (!words.length && fallbackText.trim()) {
    const parts = fallbackText.trim().split(/\s+/).filter(Boolean);
    const step = safeMax / Math.max(1, parts.length);
    parts.forEach((word, idx) => {
      words.push({
        text: word,
        start: Math.round(idx * step * 100) / 100,
        end: Math.round((idx + 1) * step * 100) / 100,
      });
    });
  }

  return words;
}

export function groupWordsIntoSegments(
  words: CaptionWord[],
  wordsPerCaption: number,
  maxDuration: number,
): CaptionSegment[] {
  if (!words.length) return [];
  const safeMax = Math.max(0.2, maxDuration);
  const fullMode = wordsPerCaption <= 0;
  const maxWords = fullMode ? 14 : Math.max(1, wordsPerCaption);
  const gapThreshold = fullMode ? 1.1 : 0.65;

  const segments: CaptionSegment[] = [];
  let bucket: CaptionWord[] = [];

  const flush = () => {
    if (!bucket.length) return;
    const text = bucket
      .map((w) => w.text)
      .join(" ")
      .replace(/\s+([,.;!?])/g, "$1")
      .trim();
    if (!text) {
      bucket = [];
      return;
    }
    const start = Math.round(clamp(bucket[0].start, 0, safeMax) * 100) / 100;
    const rawEnd = bucket[bucket.length - 1].end;
    const end = Math.round(clamp(Math.max(start + 0.35, rawEnd), 0, safeMax) * 100) / 100;
    segments.push({
      id: uid("cap"),
      text,
      start,
      end,
      words: bucket,
    });
    bucket = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (bucket.length > 0) {
      const gap = w.start - bucket[bucket.length - 1].end;
      const prevText = bucket[bucket.length - 1].text;
      const hitSentenceEnd = /[.!?…]$/.test(prevText);
      const hitClauseEnd = fullMode && /[,;:]$/.test(prevText) && bucket.length >= 6;
      if (gap > gapThreshold || hitSentenceEnd || hitClauseEnd || bucket.length >= maxWords) {
        flush();
      }
    }
    bucket.push(w);
  }
  flush();

  // Prevent slight overlaps between adjacent segments
  for (let i = 0; i < segments.length - 1; i++) {
    if (segments[i].end > segments[i + 1].start) {
      segments[i].end = Math.max(segments[i].start + 0.15, Math.round(segments[i + 1].start * 100) / 100);
    }
  }

  return segments;
}

export function buildCaptionLayerPatch(
  presetId: CaptionStyleId,
  placement: CaptionPlacement,
  transform: TextTransform,
): Partial<TextLayer> {
  const preset =
    CAPTION_STYLE_PRESETS.find((p) => p.id === presetId) ?? CAPTION_STYLE_PRESETS[0];
  return {
    ...preset.patch,
    y: CAPTION_PLACEMENTS[placement],
    transform,
  };
}

function pad(n: number, len = 2) {
  return String(Math.max(0, Math.floor(n))).padStart(len, "0");
}

function formatSubtitleTime(seconds: number, separator: "," | "."): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(ms, 3)}`;
}

export function formatSegmentsToSRT(segments: CaptionSegment[]): string {
  return segments
    .filter((s) => s.text.trim())
    .map((s, idx) => {
      const start = formatSubtitleTime(s.start, ",");
      const end = formatSubtitleTime(Math.max(s.start + 0.15, s.end), ",");
      return `${idx + 1}\n${start} --> ${end}\n${s.text.trim()}`;
    })
    .join("\n\n");
}

export function formatSegmentsToVTT(segments: CaptionSegment[]): string {
  const body = segments
    .filter((s) => s.text.trim())
    .map((s) => {
      const start = formatSubtitleTime(s.start, ".");
      const end = formatSubtitleTime(Math.max(s.start + 0.15, s.end), ".");
      return `${start} --> ${end}\n${s.text.trim()}`;
    })
    .join("\n\n");
  return `WEBVTT\n\n${body}`;
}

export function downloadSubtitleFile(content: string, format: "srt" | "vtt", baseName = "captions") {
  const safeBase = baseName.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "captions";
  const mime = format === "vtt" ? "text/vtt;charset=utf-8" : "text/plain;charset=utf-8";
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeBase}.${format}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseSubtitleTimestamp(raw: string): number {
  const clean = raw.trim().replace(",", ".");
  const parts = clean.split(":").map((p) => Number.parseFloat(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] ?? 0;
}

/**
 * Pure non-AI SRT / VTT parser.
 */
export function parseSubtitleFile(content: string): CaptionSegment[] {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  const out: CaptionSegment[] = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) continue;
    if (/^WEBVTT\b/i.test(lines[0]) || /^NOTE\b/i.test(lines[0]) || /^STYLE\b/i.test(lines[0])) {
      continue;
    }

    const timeIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeIdx === -1) continue;

    const [startRaw, restRaw] = lines[timeIdx].split("-->");
    const endRaw = (restRaw ?? "").trim().split(/\s+/)[0] ?? "";
    const start = Math.max(0, parseSubtitleTimestamp(startRaw));
    const end = Math.max(start + 0.15, parseSubtitleTimestamp(endRaw));

    const textLines = lines
      .slice(timeIdx + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!textLines) continue;

    out.push({
      id: `sub-${out.length}-${Math.round(start * 100)}`,
      start: Math.round(start * 100) / 100,
      end: Math.round(end * 100) / 100,
      text: textLines,
    });
  }

  return out.sort((a, b) => a.start - b.start);
}

/**
 * Detects spoken energy regions using pure RMS loudness (zero AI / ML).
 */
export function detectSpeechSegments(
  pcm: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE,
  thresholdDb = -34,
  minPauseSec = 0.28,
): Array<{ start: number; end: number }> {
  if (!pcm.length || sampleRate <= 0) return [];
  const winSize = Math.max(128, Math.round(sampleRate * 0.05));
  const winDur = winSize / sampleRate;
  const threshold = Math.pow(10, thresholdDb / 20);
  const minPauseWins = Math.max(1, Math.round(minPauseSec / winDur));
  const active: boolean[] = [];

  for (let i = 0; i < pcm.length; i += winSize) {
    const end = Math.min(pcm.length, i + winSize);
    let sum = 0;
    for (let j = i; j < end; j++) {
      sum += pcm[j] * pcm[j];
    }
    const rms = Math.sqrt(sum / Math.max(1, end - i));
    active.push(rms >= threshold);
  }

  const regions: Array<{ start: number; end: number }> = [];
  let inSpeech = false;
  let segStart = 0;
  let silentCount = 0;

  for (let i = 0; i < active.length; i++) {
    if (active[i]) {
      if (!inSpeech) {
        inSpeech = true;
        segStart = Math.max(0, (i - 1) * winDur);
      }
      silentCount = 0;
    } else if (inSpeech) {
      silentCount++;
      if (silentCount >= minPauseWins) {
        const segEnd = Math.min(pcm.length / sampleRate, (i - silentCount + 1) * winDur);
        if (segEnd - segStart >= 0.25) {
          regions.push({ start: segStart, end: segEnd });
        }
        inSpeech = false;
        silentCount = 0;
      }
    }
  }

  if (inSpeech) {
    const segEnd = pcm.length / sampleRate;
    if (segEnd - segStart >= 0.25) {
      regions.push({ start: segStart, end: segEnd });
    }
  }

  return regions;
}

/**
 * Pure non-AI script-to-caption auto-sync.
 * Splits pasted lines into caption chunks and aligns them onto detected audio speech regions
 * (or evenly across the timeline duration when no audio is supplied).
 */
export function syncScriptToAudioBeats(
  script: string,
  pcm: Float32Array | null,
  totalDuration: number,
  maxWords = 4,
  sampleRate = TARGET_SAMPLE_RATE,
): CaptionSegment[] {
  const safeDur = Math.max(0.5, totalDuration || 10);
  const perCap = Math.max(1, Math.min(12, Math.round(maxWords)));
  const rawLines = script
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!rawLines.length) return [];

  const chunks: string[] = [];
  for (const line of rawLines) {
    const words = line.split(/\s+/).filter(Boolean);
    if (words.length <= perCap) {
      chunks.push(words.join(" "));
    } else {
      for (let i = 0; i < words.length; i += perCap) {
        chunks.push(words.slice(i, i + perCap).join(" "));
      }
    }
  }
  if (!chunks.length) return [];

  const regions = pcm ? detectSpeechSegments(pcm, sampleRate, -34, 0.28) : [];
  const totalWordCount = Math.max(
    1,
    chunks.reduce((acc, c) => acc + c.split(/\s+/).length, 0),
  );

  // Use detected speech regions if they meaningfully cover the clip
  const totalSpeechSec = regions.reduce((acc, r) => acc + (r.end - r.start), 0);
  if (regions.length >= 2 && totalSpeechSec >= Math.min(1.5, safeDur * 0.2)) {
    const segs: CaptionSegment[] = [];
    // If chunk count roughly matches region count, pair them directly; otherwise distribute proportionally inside speech regions
    if (chunks.length === regions.length) {
      for (let i = 0; i < chunks.length; i++) {
        segs.push({
          id: `sync-${i}`,
          start: Math.round(regions[i].start * 100) / 100,
          end: Math.round(Math.max(regions[i].start + 0.2, regions[i].end) * 100) / 100,
          text: chunks[i],
        });
      }
      return segs;
    }

    // Build a virtual continuous speech clock and map back to real timestamps
    const mapSpeechPos = (pos: number): number => {
      let cursor = 0;
      for (const r of regions) {
        const len = r.end - r.start;
        if (pos <= cursor + len) return r.start + (pos - cursor);
        cursor += len;
      }
      return regions[regions.length - 1].end;
    };

    let wordsUsed = 0;
    for (let i = 0; i < chunks.length; i++) {
      const wCount = chunks[i].split(/\s+/).length;
      const sPos = (wordsUsed / totalWordCount) * totalSpeechSec;
      const ePos = ((wordsUsed + wCount) / totalWordCount) * totalSpeechSec;
      const start = mapSpeechPos(sPos);
      const end = Math.max(start + 0.25, mapSpeechPos(ePos));
      segs.push({
        id: `sync-${i}`,
        start: Math.round(start * 100) / 100,
        end: Math.round(Math.min(safeDur, end) * 100) / 100,
        text: chunks[i],
      });
      wordsUsed += wCount;
    }
    return segs;
  }

  // Fallback: weighted even pacing across full duration
  const segs: CaptionSegment[] = [];
  let wordsUsed = 0;
  for (let i = 0; i < chunks.length; i++) {
    const wCount = chunks[i].split(/\s+/).length;
    const start = (wordsUsed / totalWordCount) * safeDur;
    const end = ((wordsUsed + wCount) / totalWordCount) * safeDur;
    segs.push({
      id: `sync-${i}`,
      start: Math.round(start * 100) / 100,
      end: Math.round(Math.max(start + 0.2, Math.min(safeDur, end)) * 100) / 100,
      text: chunks[i],
    });
    wordsUsed += wCount;
  }
  return segs;
}

const TARGET_SAMPLE_RATE = 16000;

function hasMeaningfulAudio(samples: Float32Array): boolean {
  let peak = 0;
  const step = Math.max(1, Math.floor(samples.length / 4000));
  for (let i = 0; i < samples.length; i += step) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  return peak > 0.002;
}

function mixToMono(buffer: AudioBuffer): Float32Array {
  const { length, numberOfChannels } = buffer;
  if (numberOfChannels === 1) return buffer.getChannelData(0);
  const mono = new Float32Array(length);
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += data[i];
    }
  }
  const inv = 1 / numberOfChannels;
  for (let i = 0; i < length; i++) mono[i] *= inv;
  return mono;
}

async function decodeUrlToBuffer(ctx: BaseAudioContext, url: string): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    if (!ab.byteLength) return null;
    return await ctx.decodeAudioData(ab);
  } catch {
    return null;
  }
}

export async function extractAudioFileTo16kHz(file: File): Promise<{
  samples: Float32Array;
  duration: number;
}> {
  const ab = await file.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const tempCtx = new AudioCtx({ sampleRate: TARGET_SAMPLE_RATE });
  try {
    const decoded = await tempCtx.decodeAudioData(ab);
    const mono = mixToMono(decoded);
    const copied = new Float32Array(mono.length);
    copied.set(mono);
    if (!hasMeaningfulAudio(copied)) {
      throw new Error("EMPTY_AUDIO");
    }
    return { samples: copied, duration: decoded.duration };
  } finally {
    void tempCtx.close().catch(() => {});
  }
}

export async function extractTimelineAudioTo16kHz(args: {
  source: CaptionAudioSource;
  clips: Clip[];
  extraVideoClips?: FreeVideoClip[];
  sfxClips: SfxClip[];
  music: MediaAsset | null;
  sfxMuted?: boolean;
}): Promise<{ samples: Float32Array; duration: number; timeOffset: number; parsedTracks: number }> {
  const { source, clips, extraVideoClips = [], sfxClips, music, sfxMuted = false } = args;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtx || typeof OfflineAudioContext === "undefined") {
    throw new Error("Browser does not support Web Audio decoding.");
  }

  const timeline = buildTimeline(clips);
  const extraMaxEnd = extraVideoClips.reduce(
    (max, c) => Math.max(max, c.start + freeVideoClipLength(c)),
    0,
  );
  const sfxMaxEnd = sfxClips.reduce(
    (max, s) => Math.max(max, s.start + sfxClipLength(s)),
    0,
  );
  const fullDuration = Math.max(0.5, timelineDuration(timeline), extraMaxEnd, sfxMaxEnd);
  const decodeCtx = new AudioCtx({ sampleRate: TARGET_SAMPLE_RATE });

  try {
    if (source.startsWith("clip:")) {
      const clipKey = source.slice(5);
      const item = timeline.find((t) => t.clip.key === clipKey);
      if (!item || item.clip.asset.kind !== "video") {
        throw new Error("NO_AUDIO_SOURCE");
      }
      const buf = await decodeUrlToBuffer(decodeCtx, item.clip.asset.url);
      if (!buf) throw new Error("EMPTY_AUDIO");
      const speed = clipSpeed(item.clip);
      const srcLen = Math.max(
        0.1,
        Math.min(buf.duration - item.clip.trimStart, item.clip.trimEnd - item.clip.trimStart),
      );
      const outLen = Math.max(0.1, srcLen / speed);
      const offline = new OfflineAudioContext(
        1,
        Math.ceil(outLen * TARGET_SAMPLE_RATE),
        TARGET_SAMPLE_RATE,
      );
      const node = offline.createBufferSource();
      node.buffer = buf;
      node.playbackRate.value = speed;
      node.connect(offline.destination);
      node.start(0, Math.max(0, item.clip.trimStart), srcLen);
      const rendered = await offline.startRendering();
      const samples = new Float32Array(rendered.getChannelData(0));
      if (!hasMeaningfulAudio(samples)) throw new Error("EMPTY_AUDIO");
      return { samples, duration: fullDuration, timeOffset: item.offset, parsedTracks: 1 };
    }

    const sampleCount = Math.max(TARGET_SAMPLE_RATE, Math.ceil(fullDuration * TARGET_SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, sampleCount, TARGET_SAMPLE_RATE);
    let scheduledCount = 0;

    const scheduleVideoClip = async (
      url: string,
      timelineStart: number,
      trimStart: number,
      trimEnd: number,
      speed: number,
      volume: number,
    ) => {
      const buf = await decodeUrlToBuffer(decodeCtx, url);
      if (!buf) return;
      const safeStart = Math.max(0, trimStart);
      const len = Math.max(0.05, Math.min(buf.duration - safeStart, trimEnd - safeStart));
      if (len <= 0.05) return;
      const node = offline.createBufferSource();
      node.buffer = buf;
      node.playbackRate.value = clamp(speed || 1, 0.25, 4);
      const gain = offline.createGain();
      gain.gain.value = clamp(volume, 0.1, 1.5);
      node.connect(gain);
      gain.connect(offline.destination);
      try {
        node.start(Math.max(0, timelineStart), safeStart, len);
        scheduledCount++;
      } catch {
        // skip invalid range
      }
    };

    const scheduleSfxTrack = async (allowMusicFallback: boolean) => {
      let sfxAdded = 0;
      if (!sfxMuted) {
        for (const sfx of sfxClips) {
          if (!sfx.asset?.url || sfx.muted) continue;
          const effVol = sfxClipEffectiveVolume(sfx);
          if (effVol <= 0.001) continue;
          const buf = await decodeUrlToBuffer(decodeCtx, sfx.asset.url);
          if (!buf) continue;
          const node = offline.createBufferSource();
          node.buffer = buf;
          const gain = offline.createGain();
          gain.gain.value = clamp(Math.max(0.25, effVol), 0.25, 1.5);
          node.connect(gain);
          gain.connect(offline.destination);
          const safeStart = Math.max(0, sfx.trimStart);
          const len = Math.max(0.05, Math.min(buf.duration - safeStart, sfxClipLength(sfx)));
          try {
            node.start(Math.max(0, sfx.start), safeStart, len);
            scheduledCount++;
            sfxAdded++;
          } catch {
            // skip invalid range
          }
        }
      }
      if (allowMusicFallback && !sfxAdded && music?.url) {
        const buf = await decodeUrlToBuffer(decodeCtx, music.url);
        if (buf) {
          const node = offline.createBufferSource();
          node.buffer = buf;
          node.connect(offline.destination);
          node.start(0, 0, Math.min(fullDuration, buf.duration));
          scheduledCount++;
        }
      }
    };

    const scheduleVideoTracks = async (ignoreMuteFallback: boolean) => {
      let added = 0;
      const startCount = scheduledCount;
      // Primary V1 timeline video clips
      for (const item of timeline) {
        if (item.clip.asset.kind !== "video" || item.clip.nestedId) continue;
        const effVol = clipEffectiveVolume(item.clip);
        if (item.clip.muted || effVol <= 0.001) continue;
        await scheduleVideoClip(
          item.clip.asset.url,
          item.offset,
          item.clip.trimStart,
          item.clip.trimEnd,
          clipSpeed(item.clip),
          Math.max(0.25, effVol),
        );
      }
      // Stacked extra video tracks (V2, V3, ...)
      for (const clip of extraVideoClips) {
        if (clip.asset?.kind !== "video" || clip.muted) continue;
        const effVol = clip.volume ?? 1;
        if (effVol <= 0.001) continue;
        await scheduleVideoClip(
          clip.asset.url,
          clip.start,
          clip.trimStart,
          clip.trimEnd,
          clip.speed ?? 1,
          Math.max(0.25, effVol),
        );
      }
      added = scheduledCount - startCount;
      // If user explicitly picked video-only timeline and all clips are muted, fall back to raw clip audio
      if (ignoreMuteFallback && added === 0) {
        for (const item of timeline) {
          if (item.clip.asset.kind !== "video" || item.clip.nestedId) continue;
          await scheduleVideoClip(
            item.clip.asset.url,
            item.offset,
            item.clip.trimStart,
            item.clip.trimEnd,
            clipSpeed(item.clip),
            1,
          );
        }
      }
    };

    if (source === "sfx") {
      await scheduleSfxTrack(true);
    } else if (source === "timeline") {
      await scheduleVideoTracks(true);
    } else {
      // "all": mix unmuted V1 + V2/V3 video audio + unmuted VO/SFX clips (ignore background music so speech stays crisp)
      await scheduleVideoTracks(false);
      await scheduleSfxTrack(false);
      if (!scheduledCount) {
        await scheduleVideoTracks(true);
      }
      if (!scheduledCount && music?.url) {
        const buf = await decodeUrlToBuffer(decodeCtx, music.url);
        if (buf) {
          const node = offline.createBufferSource();
          node.buffer = buf;
          node.connect(offline.destination);
          node.start(0, 0, Math.min(fullDuration, buf.duration));
          scheduledCount++;
        }
      }
    }

    if (!scheduledCount) {
      throw new Error("NO_AUDIO_SOURCE");
    }

    const rendered = await offline.startRendering();
    const samples = new Float32Array(rendered.getChannelData(0));
    if (!hasMeaningfulAudio(samples)) {
      throw new Error("EMPTY_AUDIO");
    }
    return { samples, duration: fullDuration, timeOffset: 0, parsedTracks: scheduledCount };
  } finally {
    void decodeCtx.close().catch(() => {});
  }
}
