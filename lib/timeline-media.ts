// Lightweight client-side caches for video filmstrip thumbnails & audio waveform peaks.

const filmstripCache = new Map<string, string[]>();
const filmstripPending = new Map<string, Promise<string[]>>();

const waveformCache = new Map<string, number[]>();
const waveformPending = new Map<string, Promise<number[]>>();

const THUMB_HEIGHT = 56;
const MAX_THUMBS = 10;
const WAVE_BUCKETS = 160;

/**
 * Extract evenly spaced low-resolution JPEG thumbnails from a video URL.
 * Results are cached per asset ID so re-renders, splits, and duplicates are instant.
 */
export function getVideoFilmstrip(assetId: string, url: string, duration: number): Promise<string[]> {
  const cached = filmstripCache.get(assetId);
  if (cached) return Promise.resolve(cached);
  const pending = filmstripPending.get(assetId);
  if (pending) return pending;

  const task = new Promise<string[]>((resolve) => {
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = "anonymous";
    video.preload = "auto";

    let finished = false;
    const cleanup = () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
    const done = (frames: string[]) => {
      if (finished) return;
      finished = true;
      cleanup();
      if (frames.length) filmstripCache.set(assetId, frames);
      filmstripPending.delete(assetId);
      resolve(frames);
    };

    const failTimer = window.setTimeout(() => done([]), 9000);

    video.addEventListener(
      "error",
      () => {
        window.clearTimeout(failTimer);
        done([]);
      },
      { once: true },
    );

    video.addEventListener(
      "loadeddata",
      async () => {
        try {
          const safeDur = Math.max(0.2, Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration);
          const count = Math.max(2, Math.min(MAX_THUMBS, Math.ceil(safeDur / 1.5)));
          const aspect = video.videoWidth > 0 && video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 9 / 16;
          const tw = Math.max(24, Math.min(96, Math.round(THUMB_HEIGHT * aspect)));
          const canvas = document.createElement("canvas");
          canvas.width = tw;
          canvas.height = THUMB_HEIGHT;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            window.clearTimeout(failTimer);
            done([]);
            return;
          }

          const frames: string[] = [];
          for (let i = 0; i < count; i++) {
            const target = Math.min(safeDur - 0.05, ((i + 0.5) / count) * safeDur);
            await new Promise<void>((res) => {
              const t = window.setTimeout(res, 700);
              video.addEventListener(
                "seeked",
                () => {
                  window.clearTimeout(t);
                  res();
                },
                { once: true },
              );
              video.currentTime = Math.max(0, target);
            });
            ctx.drawImage(video, 0, 0, tw, THUMB_HEIGHT);
            frames.push(canvas.toDataURL("image/jpeg", 0.55));
          }
          window.clearTimeout(failTimer);
          done(frames);
        } catch {
          window.clearTimeout(failTimer);
          done([]);
        }
      },
      { once: true },
    );
  });

  filmstripPending.set(assetId, task);
  return task;
}

export function peekVideoFilmstrip(assetId: string): string[] | null {
  return filmstripCache.get(assetId) ?? null;
}

/**
 * Decode an audio file in the browser and compute normalized peak amplitudes (0..1)
 * for crisp SVG waveform rendering on the timeline music track.
 */
export function getAudioWaveform(assetId: string, url: string): Promise<number[]> {
  const cached = waveformCache.get(assetId);
  if (cached) return Promise.resolve(cached);
  const pending = waveformPending.get(assetId);
  if (pending) return pending;

  const task = (async () => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return [];

      const res = await fetch(url);
      if (!res.ok) return [];
      const buffer = await res.arrayBuffer();
      const ctx = new AudioCtx();
      try {
        const audio = await ctx.decodeAudioData(buffer.slice(0));
        const channel = audio.getChannelData(0);
        const blockSize = Math.max(1, Math.floor(channel.length / WAVE_BUCKETS));
        const peaks: number[] = [];
        let max = 0.001;
        for (let i = 0; i < WAVE_BUCKETS; i++) {
          const start = i * blockSize;
          const end = Math.min(channel.length, start + blockSize);
          let peak = 0;
          const stride = Math.max(1, Math.floor((end - start) / 48));
          for (let j = start; j < end; j += stride) {
            const abs = Math.abs(channel[j]);
            if (abs > peak) peak = abs;
          }
          peaks.push(peak);
          if (peak > max) max = peak;
        }
        const normalized = peaks.map((p) => Math.max(0.08, Math.min(1, p / max)));
        waveformCache.set(assetId, normalized);
        return normalized;
      } finally {
        void ctx.close().catch(() => {});
      }
    } catch {
      return [];
    } finally {
      waveformPending.delete(assetId);
    }
  })();

  waveformPending.set(assetId, task);
  return task;
}

export function peekAudioWaveform(assetId: string): number[] | null {
  return waveformCache.get(assetId) ?? null;
}
