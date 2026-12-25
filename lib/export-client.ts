import {
  drawFrame,
  ensureOverlayImage,
  type ClipTransform,
  type DrawableMedia,
  type ExtraVideoEntry,
} from "./render";
import { clearMotionBlurTrails } from "./effects";
import { ensureLayerFonts } from "./fonts";
import { TransitionCompositor } from "./transition-compositor";
import {
  buildTimeline,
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
  idToken?: string | null;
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Gagal merender frame."))),
      "image/jpeg",
      quality,
    );
  });
}

async function loadVideo(url: string) {
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  await new Promise<void>((resolve, reject) => {
    const ok = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error("Gagal memuat video sumber."));
    };
    const cleanup = () => {
      video.removeEventListener("loadeddata", ok);
      video.removeEventListener("error", fail);
    };
    video.addEventListener("loadeddata", ok);
    video.addEventListener("error", fail);
    video.load();
  });
  return video;
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    const ok = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error("Gagal memuat gambar sumber."));
    };
    const cleanup = () => {
      img.removeEventListener("load", ok);
      img.removeEventListener("error", fail);
    };
    img.addEventListener("load", ok);
    img.addEventListener("error", fail);
    img.src = url;
  });
  return img;
}

function waitForFrame(video: HTMLVideoElement) {
  return new Promise<void>((resolve) => {
    const rvfc = (
      video as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => number;
      }
    ).requestVideoFrameCallback;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    if (rvfc) rvfc.call(video, finish);
    setTimeout(finish, 120);
  });
}

async function seekVideo(video: HTMLVideoElement, time: number) {
  const target = Math.min(Math.max(0, time), Math.max(0, video.duration - 0.001));
  if (Math.abs(video.currentTime - target) < 0.002) {
    await waitForFrame(video);
    return;
  }
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener("seeked", finish);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, 800);
    video.addEventListener("seeked", finish);
    video.currentTime = target;
  });
  await waitForFrame(video);
}

async function readError(res: Response) {
  try {
    const data = (await res.json()) as { error?: string };
    return data.error ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function exportVideo(
  args: ExportArgs,
  onProgress: (update: ExportProgressUpdate) => void,
  signal: AbortSignal,
): Promise<{ downloadUrl: string; fileName: string; jobId: string }> {
  const { width, height, fps } = args;
  const timeline = buildTimeline(args.clips);
  const totalDuration = timelineDuration(timeline);
  const totalFrames = Math.round(totalDuration * fps);

  if (!timeline.length) throw new Error("Tambahkan video dulu.");

  onProgress({ stage: "preparing", frame: 0, totalFrames, encode: 0 });

  await Promise.all([
    ...args.layers.map((layer) => ensureLayerFonts(layer.fontFamily, layer.fontWeight)),
    ...(args.overlays ?? []).map((ov) => ensureOverlayImage(ov.src)),
    ...(args.videoFrame.background === "image" && args.videoFrame.backgroundImage
      ? [ensureOverlayImage(args.videoFrame.backgroundImage)]
      : []),
  ]);
  if (signal.aborted) throw new DOMException("Dibatalkan", "AbortError");

  const nestedSequences = args.nestedSequences ?? {};
  const extraVideoClips = args.extraVideoClips ?? [];
  const videoMap = new Map<string, HTMLVideoElement>();
  const imageMap = new Map<string, HTMLImageElement>();
  const mediaPromises: Promise<void>[] = [];

  for (const item of timeline) {
    const nest = item.clip.nestedId ? nestedSequences[item.clip.nestedId] : null;
    if (nest) {
      for (const inner of nest.clips) {
        const key = `${item.clip.key}::${inner.key}`;
        if (inner.asset.kind === "image") {
          mediaPromises.push(
            loadImage(inner.asset.url).then((el) => {
              imageMap.set(key, el);
            }),
          );
        } else {
          mediaPromises.push(
            loadVideo(inner.asset.url).then((el) => {
              videoMap.set(key, el);
            }),
          );
        }
      }
    } else if (item.clip.asset.kind === "image") {
      mediaPromises.push(
        loadImage(item.clip.asset.url).then((el) => {
          imageMap.set(item.clip.key, el);
        }),
      );
    } else {
      mediaPromises.push(
        loadVideo(item.clip.asset.url).then((el) => {
          videoMap.set(item.clip.key, el);
        }),
      );
    }
  }
  for (const fclip of extraVideoClips) {
    const key = `extra:${fclip.id}`;
    mediaPromises.push(
      loadVideo(fclip.asset.url).then((el) => {
        videoMap.set(key, el);
      }),
    );
  }
  await Promise.all(mediaPromises);
  clearMotionBlurTrails();

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas tidak tersedia di browser ini.");
  const compositor = new TransitionCompositor();

  // Flatten nested clips into sequential audio segments for server FFmpeg mixing.
  const exportClips: {
    sourceId: string;
    trimStart: number;
    duration: number;
    volume: number;
    speed: number;
  }[] = [];
  const exportTransitions: number[] = [];

  timeline.forEach((item, outerIdx) => {
    const outerVol = item.clip.muted ? 0 : Math.max(0, Math.min(1, item.clip.volume ?? 1));
    const outerSpd = clipSpeed(item.clip);
    const nest = item.clip.nestedId ? nestedSequences[item.clip.nestedId] : null;
    if (nest && nest.clips.length) {
      const innerTimeline = buildTimeline(nest.clips);
      const winStart = item.clip.trimStart;
      const winEnd = item.clip.trimEnd;
      let added = 0;
      for (let i = 0; i < innerTimeline.length; i++) {
        const inn = innerTimeline[i];
        const segStart = Math.max(inn.offset, winStart);
        const segEnd = Math.min(inn.end, winEnd);
        if (segEnd - segStart <= 0.04) continue;
        const innerSpd = clipSpeed(inn.clip);
        const innerTrimStart = inn.clip.trimStart + (segStart - inn.offset) * innerSpd;
        const combinedDuration = (segEnd - segStart) / outerSpd;
        const innerVol = inn.clip.muted ? 0 : Math.max(0, Math.min(1, inn.clip.volume ?? 1));
        if (exportClips.length > 0) {
          exportTransitions.push(added === 0 ? item.transitionIn : Math.min(inn.transitionIn / outerSpd, combinedDuration * 0.45));
        }
        exportClips.push({
          sourceId: inn.clip.asset.id,
          trimStart: innerTrimStart,
          duration: combinedDuration,
          volume: outerVol * innerVol,
          speed: Math.max(0.5, Math.min(2, innerSpd * outerSpd)),
        });
        added++;
      }
    } else {
      if (exportClips.length > 0) {
        exportTransitions.push(outerIdx > 0 ? item.transitionIn : 0);
      }
      exportClips.push({
        sourceId: item.clip.asset.id,
        trimStart: item.clip.trimStart,
        duration: item.length,
        volume: outerVol,
        speed: outerSpd,
      });
    }
  });

  const idToken =
    typeof args.idToken === "string" && args.idToken.length > 20 ? args.idToken : null;
  const createRes = await fetch("/api/export", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify({
      clips: exportClips,
      transitions: exportTransitions,
      musicId: args.music?.id ?? null,
      fps,
      width,
      height,
      sourceVolume: args.sourceVolume,
      musicVolume: args.musicVolume,
      musicOffset: args.musicOffset,
      musicFadeIn: args.musicFadeIn ?? 0,
      musicFadeOut: args.musicFadeOut ?? 0,
      sfxClips: (args.sfxMuted ? [] : args.sfxClips ?? [])
        .map((s) => {
          const laneGain = Math.max(0, Math.min(1.5, args.sfxVolume ?? 1));
          const vol = Math.max(0, Math.min(1.5, sfxClipEffectiveVolume(s) * laneGain));
          return {
            sourceId: s.asset.id,
            start: s.start,
            trimStart: s.trimStart,
            duration: sfxClipLength(s),
            volume: vol,
            fadeIn: s.fadeIn ?? 0,
            fadeOut: s.fadeOut ?? 0,
          };
        })
        .filter((s) => s.volume > 0.001),
      bitrateMbps: args.bitrateMbps,
      fileName: args.fileName,
    }),
    signal,
  });

  if (!createRes.ok) throw new Error(await readError(createRes));
  const job = (await createRes.json()) as { id: string; totalFrames: number };

  const disposeVideos = () => {
    videoMap.forEach((video) => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    });
    videoMap.clear();
    imageMap.clear();
    clearMotionBlurTrails();
  };

  const cleanup = async () => {
    disposeVideos();
    await fetch(`/api/export/${job.id}`, { method: "DELETE" }).catch(() => {});
  };

  try {
    for (let index = 0; index < totalFrames; index++) {
      if (signal.aborted) throw new DOMException("Dibatalkan", "AbortError");

      const time = index / fps;
      const itemIndex = timelineIndexAt(timeline, time);
      const item = timeline[itemIndex];
      const local = Math.min(Math.max(0, time - item.offset), item.length - 0.001);
      const resolveItemFrame = async (
        targetItem: (typeof timeline)[number],
        outerLocalSec: number,
      ): Promise<{
        video: DrawableMedia | null;
        incomingVideo: DrawableMedia | null;
        transitionType?: string;
        transitionProgress?: number;
        clipTransform?: ClipTransform;
        incomingTransform?: ClipTransform;
      }> => {
        const nest = targetItem.clip.nestedId ? nestedSequences[targetItem.clip.nestedId] : null;
        if (nest && nest.clips.length) {
          const effOuterLocal =
            targetItem.clip.posterizeFps && targetItem.clip.posterizeFps > 0
              ? quantizeTime(outerLocalSec, targetItem.clip.posterizeFps)
              : outerLocalSec;
          const nestedLocal = targetItem.clip.trimStart + effOuterLocal * clipSpeed(targetItem.clip);
          const resolved = resolveNestedClipAt(nest, nestedLocal);
          if (resolved) {
            const innerKey = `${targetItem.clip.key}::${resolved.item.clip.key}`;
            const innerVid = videoMap.get(innerKey) ?? null;
            const innerImg = imageMap.get(innerKey) ?? null;
            const innerMedia: DrawableMedia | null = innerImg ?? innerVid;
            const innerQTime =
              resolved.item.clip.posterizeFps && resolved.item.clip.posterizeFps > 0
                ? resolved.item.clip.trimStart +
                  quantizeTime(
                    Math.max(0, resolved.innerSourceTime - resolved.item.clip.trimStart),
                    resolved.item.clip.posterizeFps,
                  )
                : resolved.innerSourceTime;
            if (innerVid) await seekVideo(innerVid, innerQTime);
            if (resolved.transition) {
              const toKey = `${targetItem.clip.key}::${resolved.transition.to.clip.key}`;
              const innToVid = videoMap.get(toKey) ?? null;
              const innToImg = imageMap.get(toKey) ?? null;
              const toLocal = Math.max(0, nestedLocal - resolved.transition.to.offset);
              const toSource =
                resolved.transition.to.clip.trimStart +
                toLocal * clipSpeed(resolved.transition.to.clip);
              if (innToVid) await seekVideo(innToVid, toSource);
              return {
                video: innerMedia,
                incomingVideo: innToImg ?? innToVid,
                transitionType: resolved.transition.to.clip.transition.type,
                transitionProgress: resolved.transition.progress,
                clipTransform: clipTransformOf(resolved.item.clip) ?? clipTransformOf(targetItem.clip),
                incomingTransform:
                  clipTransformOf(resolved.transition.to.clip) ?? clipTransformOf(targetItem.clip),
              };
            }
            return {
              video: innerMedia,
              incomingVideo: null,
              clipTransform: clipTransformOf(resolved.item.clip) ?? clipTransformOf(targetItem.clip),
            };
          }
        }
        const img = imageMap.get(targetItem.clip.key) ?? null;
        if (img) {
          return {
            video: img,
            incomingVideo: null,
            clipTransform: clipTransformOf(targetItem.clip, outerLocalSec),
          };
        }
        const vid = videoMap.get(targetItem.clip.key) ?? null;
        if (vid) {
          const effLocal =
            targetItem.clip.posterizeFps && targetItem.clip.posterizeFps > 0
              ? quantizeTime(outerLocalSec, targetItem.clip.posterizeFps)
              : outerLocalSec;
          await seekVideo(vid, targetItem.clip.trimStart + effLocal * clipSpeed(targetItem.clip));
        }
        return {
          video: vid,
          incomingVideo: null,
          clipTransform: clipTransformOf(targetItem.clip, outerLocalSec),
        };
      };

      const fromFrame = await resolveItemFrame(item, local);
      const transition = transitionAt(timeline, time);
      const activeBlur = sampleBlurAt(item.clip.blur, item.clip.blurKeyframes, local);

      // Seek any extra multi-track video clips active at this timestamp.
      const extraVideos: ExtraVideoEntry[] = [];
      for (const fclip of extraVideoClips) {
        const fLen = freeVideoClipLength(fclip);
        if (time < fclip.start - 1e-3 || time > fclip.start + fLen + 1e-3) continue;
        const vid = videoMap.get(`extra:${fclip.id}`) ?? null;
        if (vid) {
          const spd = Math.max(0.25, Math.min(2, fclip.speed ?? 1));
          const localExtra = Math.min(Math.max(0, time - fclip.start), fLen);
          const qExtra =
            fclip.posterizeFps && fclip.posterizeFps > 0
              ? quantizeTime(localExtra, fclip.posterizeFps)
              : localExtra;
          await seekVideo(vid, fclip.trimStart + qExtra * spd);
          extraVideos.push({ clip: fclip, video: vid });
        }
      }

      if (transition) {
        const incomingLocal = Math.min(
          Math.max(0, time - transition.to.offset),
          transition.to.length - 0.001,
        );
        const toFrame = await resolveItemFrame(transition.to, incomingLocal);
        drawFrame(ctx, {
          width,
          height,
          video: fromFrame.video,
          layers: args.layers,
          overlays: args.overlays,
          adjustmentLayers: args.adjustmentLayers,
          tracks: args.tracks,
          extraVideos,
          time,
          clipTime: local,
          videoFrame: args.videoFrame,
          clipTransform: fromFrame.clipTransform,
          clipBlur: activeBlur,
          clipEffects: item.clip.effects,
          clipPosterizeFps: item.clip.posterizeFps,
          clipCacheKey: item.clip.key,
          ghostInactive: false,
          renderMainVideo: (targetCtx) => {
            compositor.draw(targetCtx, width, height, {
              from: fromFrame.video,
              to: toFrame.video,
              videoFrame: args.videoFrame,
              fromTransform: fromFrame.clipTransform,
              toTransform: toFrame.clipTransform,
              time,
              type: transition.to.clip.transition.type,
              progress: transition.progress,
            });
          },
        });
      } else if (fromFrame.incomingVideo && fromFrame.transitionType) {
        drawFrame(ctx, {
          width,
          height,
          video: fromFrame.video,
          layers: args.layers,
          overlays: args.overlays,
          adjustmentLayers: args.adjustmentLayers,
          tracks: args.tracks,
          extraVideos,
          time,
          clipTime: local,
          videoFrame: args.videoFrame,
          clipTransform: fromFrame.clipTransform,
          clipBlur: activeBlur,
          clipEffects: item.clip.effects,
          clipPosterizeFps: item.clip.posterizeFps,
          clipCacheKey: item.clip.key,
          ghostInactive: false,
          renderMainVideo: (targetCtx) => {
            compositor.draw(targetCtx, width, height, {
              from: fromFrame.video,
              to: fromFrame.incomingVideo,
              videoFrame: args.videoFrame,
              fromTransform: fromFrame.clipTransform,
              toTransform: fromFrame.incomingTransform,
              time,
              type: fromFrame.transitionType!,
              progress: fromFrame.transitionProgress ?? 0,
            });
          },
        });
      } else {
        drawFrame(ctx, {
          width,
          height,
          video: fromFrame.video,
          layers: args.layers,
          overlays: args.overlays,
          adjustmentLayers: args.adjustmentLayers,
          tracks: args.tracks,
          extraVideos,
          time,
          clipTime: local,
          videoFrame: args.videoFrame,
          clipTransform: fromFrame.clipTransform,
          clipBlur: activeBlur,
          clipEffects: item.clip.effects,
          clipPosterizeFps: item.clip.posterizeFps,
          clipCacheKey: item.clip.key,
          ghostInactive: false,
        });
      }

      const blob = await canvasToBlob(canvas, 0.92);
      const res = await fetch(`/api/export/${job.id}/frame?index=${index}`, {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: blob,
        signal,
      });
      if (!res.ok) throw new Error(await readError(res));

      onProgress({
        stage: "frames",
        frame: index + 1,
        totalFrames,
        encode: 0,
      });
    }

    onProgress({ stage: "encoding", frame: totalFrames, totalFrames, encode: 0 });

    const finishRes = await fetch(`/api/export/${job.id}/finish`, {
      method: "POST",
      signal,
    });
    if (!finishRes.ok) throw new Error(await readError(finishRes));

    const startedAt = Date.now();
    while (true) {
      if (signal.aborted) throw new DOMException("Dibatalkan", "AbortError");
      if (Date.now() - startedAt > 15 * 60 * 1000) {
        throw new Error("Encoding terlalu lama. Coba durasi atau resolusi lebih kecil.");
      }
      await sleep(500);
      const res = await fetch(`/api/export/${job.id}`, {
        cache: "no-store",
        signal,
      });
      if (!res.ok) throw new Error(await readError(res));
      const status = (await res.json()) as {
        status: string;
        progress: number;
        error?: string;
        fileName?: string;
      };

      if (status.status === "error") throw new Error(status.error ?? "Encoding gagal.");
      if (status.status === "done") {
        onProgress({ stage: "done", frame: totalFrames, totalFrames, encode: 1 });
        return {
          downloadUrl: `/api/export/${job.id}/file`,
          fileName: status.fileName ?? "fasttrack.mp4",
          jobId: job.id,
        };
      }
      onProgress({
        stage: "encoding",
        frame: totalFrames,
        totalFrames,
        encode: status.progress ?? 0,
      });
    }
  } catch (error) {
    await cleanup();
    throw error;
  } finally {
    compositor.dispose();
    disposeVideos();
  }
}
