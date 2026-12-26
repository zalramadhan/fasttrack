"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  drawFrame,
  ensureOverlayImage,
  getCachedOverlayImage,
  getOverlaySelectionBox,
  getTextSelectionBox,
  hitTestLayers,
  hitTestOverlays,
  type ClipTransform,
  type DrawableMedia,
  type ExtraVideoEntry,
  type SelectionBox,
} from "@/lib/render";
import { clearMotionBlurTrails } from "@/lib/effects";
import { TransitionCompositor } from "@/lib/transition-compositor";
import { clamp, formatTime } from "@/lib/format";
import {
  buildTimeline,
  clipEffectiveVolume,
  clipSpeed,
  freeVideoClipLength,
  keyframeHasProp,
  quantizeTime,
  resolveNestedClipAt,
  sampleBlurAt,
  sampleClipTransform,
  sampleOverlayKeyframes,
  sampleTextKeyframes,
  sfxClipEffectiveVolume,
  sfxClipLength,
  sortKeyframes,
  timelineDuration,
  timelineIndexAt,
  transitionAt,
  type AdjustmentLayer,
  type AspectRatio,
  type Clip,
  type FreeVideoClip,
  type ImageOverlay,
  type MediaAsset,
  type NestedSequence,
  type PreviewQuality,
  type SfxClip,
  type TextLayer,
  type TrackDescriptor,
  type VideoFrame,
} from "@/lib/types";
import { CameraIcon, PauseIcon, PlayIcon, SpinnerIcon } from "./icons";
import { useI18n } from "@/lib/i18n";

export type PreviewHandle = {
  seek: (relativeTime: number) => void;
  capturePng: (targetWidth: number, targetHeight: number) => Promise<Blob | null>;
};

type Props = {
  previewRef: React.RefObject<PreviewHandle | null>;
  clips: Clip[];
  music: MediaAsset | null;
  ratio: AspectRatio;
  onRatio: (ratio: AspectRatio) => void;
  baseRes: 720 | 1080;
  fps?: 30 | 60;
  previewQuality: PreviewQuality;
  onPreviewQuality: (quality: PreviewQuality) => void;
  watermarked?: boolean;
  layers: TextLayer[];
  overlays?: ImageOverlay[];
  adjustmentLayers?: AdjustmentLayer[];
  nestedSequences?: Record<string, NestedSequence>;
  tracks?: TrackDescriptor[];
  extraVideoClips?: FreeVideoClip[];
  videoFrame: VideoFrame;
  selectedId: string | null;
  selectedOverlayId?: string | null;
  onSelect: (id: string | null) => void;
  onSelectOverlay?: (id: string | null) => void;
  onMoveLayer: (id: string, x: number, y: number) => void;
  onScaleLayer?: (id: string, scaleFactor: number) => void;
  onRotateLayer?: (id: string, rotationDeg: number) => void;
  onMoveOverlay?: (id: string, x: number, y: number) => void;
  onScaleOverlay?: (id: string, scale: number) => void;
  onRotateOverlay?: (id: string, rotationDeg: number) => void;
  onCaptureCover?: () => void;
  playing: boolean;
  onPlaying: (playing: boolean) => void;
  time: number;
  onTime: (time: number) => void;
  sourceVolume: number;
  muted: boolean;
  musicVolume: number;
  musicOffset: number;
  musicFadeIn?: number;
  musicFadeOut?: number;
  sfxClips?: SfxClip[];
  sfxVolume?: number;
  sfxMuted?: boolean;
  /** Hide the mini scrubber when embedded above the full multi-track timeline. */
  hideScrubber?: boolean;
  onUploadEmpty?: () => void;
  onLoadSample?: () => void;
  sampleBusy?: boolean;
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

const RATIO_OPTIONS: { value: AspectRatio; label: string }[] = [
  { value: "1:1", label: "1:1" },
  { value: "4:5", label: "4:5" },
  { value: "9:16", label: "9:16" },
  { value: "16:9", label: "16:9" },
];

type ProxyState = {
  status: "working" | "ready" | "error";
  url?: string;
};

export default function PreviewStage(props: Props) {
  const {
    previewRef,
    clips,
    music,
    ratio,
    onRatio,
    baseRes,
    fps = 30,
    previewQuality,
    onPreviewQuality,
    watermarked = false,
    layers,
    overlays = [],
    adjustmentLayers = [],
    nestedSequences = {},
    tracks,
    extraVideoClips = [],
    videoFrame,
    selectedId,
    selectedOverlayId = null,
    onSelect,
    onSelectOverlay,
    onMoveLayer,
    onScaleLayer,
    onRotateLayer,
    onMoveOverlay,
    onScaleOverlay,
    onRotateOverlay,
    onCaptureCover,
    playing,
    onPlaying,
    time,
    onTime,
    sourceVolume,
    muted,
    musicVolume,
    musicOffset,
    musicFadeIn = 0,
    musicFadeOut = 0,
    sfxClips = [],
    sfxVolume = 1,
    sfxMuted = false,
    hideScrubber = false,
    onUploadEmpty,
    onLoadSample,
    sampleBusy = false,
  } = props;
  const { t } = useI18n();

  const videoRefs = useRef(new Map<string, HTMLVideoElement>());
  const sfxRefs = useRef(new Map<string, HTMLAudioElement>());
  const musicRef = useRef<HTMLAudioElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const dragRef = useRef<
    | {
        mode: "move";
        target: "text" | "overlay";
        id: string;
        offsetX: number;
        offsetY: number;
      }
    | {
        mode: "scale";
        target: "text" | "overlay";
        id: string;
        cx: number;
        cy: number;
        startDist: number;
        startScale: number;
      }
    | {
        mode: "rotate";
        target: "text" | "overlay";
        id: string;
        cx: number;
        cy: number;
        startAngle: number;
        startRotation: number;
      }
    | null
  >(null);
  const lastReportRef = useRef(0);
  const activeIndexRef = useRef(0);
  const compositorRef = useRef<TransitionCompositor | null>(null);
  const scrubberRef = useRef<HTMLDivElement>(null);
  const scrubbingRef = useRef(false);
  const timeRef = useRef(time);
  timeRef.current = time;
  const virtualTimeRef = useRef(time);
  const lastTickRef = useRef(0);
  const selectedBoxRef = useRef<{ target: "text" | "overlay"; id: string; box: SelectionBox } | null>(null);
  const [proxyStates, setProxyStates] = useState<Record<string, ProxyState>>({});
  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({
    x: false,
    y: false,
  });
  const [showMotionPath, setShowMotionPath] = useState(true);
  const showMotionPathRef = useRef(true);
  showMotionPathRef.current = showMotionPath;

  const hasSelectedMotionPath = useMemo(() => {
    if (selectedId) {
      const l = layers.find((it) => it.id === selectedId && !it.hidden);
      return sortKeyframes(l?.keyframes).filter((k) => keyframeHasProp(k, "x") || keyframeHasProp(k, "y")).length >= 2;
    }
    if (selectedOverlayId) {
      const o = overlays.find((it) => it.id === selectedOverlayId && !it.hidden);
      return sortKeyframes(o?.keyframes).filter((k) => keyframeHasProp(k, "x") || keyframeHasProp(k, "y")).length >= 2;
    }
    return false;
  }, [layers, overlays, selectedId, selectedOverlayId]);

  const timeline = useMemo(() => buildTimeline(clips), [clips]);
  const timelineRef = useRef(timeline);
  const totalDuration = timelineDuration(timeline);
  const totalRef = useRef(totalDuration);

  useEffect(() => {
    return () => {
      compositorRef.current?.dispose();
      compositorRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (videoFrame.background === "image" && videoFrame.backgroundImage) {
      void ensureOverlayImage(videoFrame.backgroundImage);
    }
  }, [videoFrame.background, videoFrame.backgroundImage]);

  const latest = useRef({
    playing,
    muted,
    sourceVolume,
    onTime,
    onPlaying,
    musicOffset,
    musicVolume,
    musicFadeIn,
    musicFadeOut,
    music,
    sfxClips,
    sfxVolume,
    sfxMuted,
    totalDuration,
    nestedSequences,
    adjustmentLayers,
    tracks,
    extraVideoClips,
  });

  useEffect(() => {
    timelineRef.current = timeline;
    totalRef.current = totalDuration;
    latest.current = {
      playing,
      muted,
      sourceVolume,
      onTime,
      onPlaying,
      musicOffset,
      musicVolume,
      musicFadeIn,
      musicFadeOut,
      music,
      sfxClips,
      sfxVolume,
      sfxMuted,
      totalDuration,
      nestedSequences,
      adjustmentLayers,
      tracks,
      extraVideoClips,
    };
  }, [
    timeline,
    totalDuration,
    playing,
    muted,
    sourceVolume,
    onTime,
    onPlaying,
    musicOffset,
    musicVolume,
    musicFadeIn,
    musicFadeOut,
    music,
    sfxClips,
    sfxVolume,
    sfxMuted,
    nestedSequences,
    adjustmentLayers,
    tracks,
    extraVideoClips,
  ]);

  const videoSlots = useMemo(() => {
    const slots: { refKey: string; clip: Clip; outerKey: string; outerClip: Clip; isNestedInner: boolean }[] = [];
    for (const outer of clips) {
      const nest = outer.nestedId ? nestedSequences[outer.nestedId] : null;
      if (nest && nest.clips.length) {
        for (const inner of nest.clips) {
          slots.push({
            refKey: `${outer.key}::${inner.key}`,
            clip: inner,
            outerKey: outer.key,
            outerClip: outer,
            isNestedInner: true,
          });
        }
      } else {
        slots.push({
          refKey: outer.key,
          clip: outer,
          outerKey: outer.key,
          outerClip: outer,
          isNestedInner: false,
        });
      }
    }
    return slots;
  }, [clips, nestedSequences]);

  const assetIds = useMemo(
    () => Array.from(new Set(videoSlots.map((slot) => slot.clip.asset.id))),
    [videoSlots],
  );
  const assetKey = assetIds.join("|");
  const proxyKey = (id: string) => `${previewQuality}:${id}`;

  useEffect(() => {
    setProxyStates((prev) => (Object.keys(prev).length ? {} : prev));
  }, [previewQuality, assetKey]);

  const previewSize = useMemo(() => {
    const base = 720;
    if (ratio === "1:1") return { width: base, height: base };
    if (ratio === "4:5") return { width: base, height: Math.round((base * 5) / 4) };
    if (ratio === "9:16") return { width: base, height: Math.round((base * 16) / 9) };
    return { width: Math.round((base * 16) / 9), height: base };
  }, [ratio]);

  const exportSize = useMemo(() => {
    if (ratio === "1:1") return { width: baseRes, height: baseRes };
    if (ratio === "4:5") return { width: baseRes, height: Math.round((baseRes * 5) / 4) };
    if (ratio === "9:16") return { width: baseRes, height: Math.round((baseRes * 16) / 9) };
    return { width: Math.round((baseRes * 16) / 9), height: baseRes };
  }, [ratio, baseRes]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setStageSize((prev) =>
        Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fittedBox = useMemo(() => {
    if (stageSize.width <= 0 || stageSize.height <= 0) return null;
    const padX = stageSize.width < 420 ? 20 : 32;
    const padY = stageSize.height < 420 ? 20 : 32;
    const availW = Math.max(80, stageSize.width - padX);
    const availH = Math.max(80, stageSize.height - padY);
    const targetAspect = previewSize.width / previewSize.height;
    let width = availW;
    let height = width / targetAspect;
    if (height > availH) {
      height = availH;
      width = height * targetAspect;
    }
    return {
      width: Math.max(48, Math.floor(width)),
      height: Math.max(48, Math.floor(height)),
    };
  }, [stageSize, previewSize]);

  // Clamp the active clip whenever the sequence changes.
  useEffect(() => {
    if (!timeline.length) {
      activeIndexRef.current = 0;
      return;
    }
    const index = Math.min(activeIndexRef.current, timeline.length - 1);
    activeIndexRef.current = index;
    videoRefs.current.forEach((video, key) => {
      if (key !== timeline[index].clip.key) video.pause();
    });
  }, [timeline]);

  // Playback loop + rendering (supports both regular clips and nested sequences + Adjustment Layers).
  useEffect(() => {
    let raf = 0;

    const tick = (nowMs: number) => {
      const dt = lastTickRef.current > 0 ? clamp((nowMs - lastTickRef.current) / 1000, 0, 0.1) : 0;
      lastTickRef.current = nowMs;

      const canvas = canvasRef.current;
      const items = timelineRef.current;
      const info = latest.current;
      const isDrawableReady = (m: DrawableMedia | null): m is DrawableMedia => {
        if (!m) return false;
        if (typeof HTMLImageElement !== "undefined" && m instanceof HTMLImageElement) {
          return m.complete && m.naturalWidth > 0;
        }
        return (m as HTMLVideoElement).readyState >= 2;
      };
      let video: DrawableMedia | null = null;
      let videoTransform: ClipTransform | undefined;
      let globalTime = 0;
      let transition: ReturnType<typeof transitionAt> = null;
      let incoming: DrawableMedia | null = null;
      let incomingTransform: ClipTransform | undefined;
      let activeTransType: string | null = null;
      let activeTransProgress = 0;
      let activeClipEffects: typeof items[number]["clip"]["effects"] = undefined;
      let activeClipPosterizeFps: typeof items[number]["clip"]["posterizeFps"] = undefined;
      let activeClipKey: string | undefined;
      let activeClipBlur = 0;
      let activeClipLocalTime = 0;
      let activeClipBgRemoval: typeof items[number]["clip"]["bgRemoval"] = undefined;

      const keepActiveKeys = new Set<string>();
      const extraVideos: ExtraVideoEntry[] = [];

      if (items.length) {
        let index = Math.min(activeIndexRef.current, items.length - 1);
        let item = items[index];
        let nest = item.clip.nestedId ? info.nestedSequences[item.clip.nestedId] : null;
        const isNested = Boolean(nest && nest.clips.length);
        const isImage = !isNested && item.clip.asset.kind === "image";

        if (isNested && nest) {
          if (info.playing) {
            virtualTimeRef.current += dt;
            if (virtualTimeRef.current >= item.end - 0.01) {
              if (index + 1 < items.length) {
                activeIndexRef.current = index + 1;
                index = index + 1;
                item = items[index];
                nest = item.clip.nestedId ? info.nestedSequences[item.clip.nestedId] : null;
              } else {
                activeIndexRef.current = 0;
                index = 0;
                item = items[0];
                virtualTimeRef.current = 0;
                nest = item.clip.nestedId ? info.nestedSequences[item.clip.nestedId] : null;
              }
            }
          }
          globalTime = clamp(virtualTimeRef.current, 0, Math.max(0, info.totalDuration));
        } else if (isImage) {
          if (info.playing) {
            virtualTimeRef.current += dt;
            if (virtualTimeRef.current >= item.end - 0.01) {
              if (index + 1 < items.length) {
                const nextItem = items[index + 1];
                activeIndexRef.current = index + 1;
                index = index + 1;
                item = nextItem;
                nest = item.clip.nestedId ? info.nestedSequences[item.clip.nestedId] : null;
                if (!nest && item.clip.asset.kind !== "image") {
                  const nextVideo = videoRefs.current.get(item.clip.key) ?? null;
                  if (nextVideo) {
                    if (nextItem.transitionIn <= 0.001) nextVideo.currentTime = nextItem.clip.trimStart;
                    nextVideo.playbackRate = clipSpeed(nextItem.clip);
                    nextVideo.volume = info.muted
                      ? 0
                      : clamp(info.sourceVolume * clipEffectiveVolume(nextItem.clip), 0, 1);
                    if (nextVideo.paused) void nextVideo.play().catch(() => info.onPlaying(false));
                  }
                }
              } else {
                activeIndexRef.current = 0;
                index = 0;
                item = items[0];
                virtualTimeRef.current = 0;
                nest = item.clip.nestedId ? info.nestedSequences[item.clip.nestedId] : null;
                if (!nest && item.clip.asset.kind !== "image") {
                  const firstVideo = videoRefs.current.get(item.clip.key) ?? null;
                  if (firstVideo) {
                    firstVideo.currentTime = item.clip.trimStart;
                    firstVideo.playbackRate = clipSpeed(item.clip);
                    firstVideo.volume = info.muted
                      ? 0
                      : clamp(info.sourceVolume * clipEffectiveVolume(item.clip), 0, 1);
                    void firstVideo.play().catch(() => info.onPlaying(false));
                  }
                }
              }
            }
          }
          globalTime = clamp(virtualTimeRef.current, 0, Math.max(0, info.totalDuration));
          if (item.clip.asset.kind === "image" && !nest) {
            video = getCachedOverlayImage(item.clip.asset.url);
          } else if (!nest) {
            video = videoRefs.current.get(item.clip.key) ?? null;
          }
        } else {
          const activeVideoEl = videoRefs.current.get(item.clip.key) ?? null;
          video = activeVideoEl;
          videoTransform = clipTransformOf(item.clip);
          if (activeVideoEl && info.playing && activeVideoEl.currentTime >= item.clip.trimEnd - 0.02) {
            activeVideoEl.pause();
            if (index + 1 < items.length) {
              const nextItem = items[index + 1];
              const nextVideo =
                nextItem.clip.asset.kind === "image"
                  ? null
                  : (videoRefs.current.get(nextItem.clip.key) ?? null);
              activeIndexRef.current = index + 1;
              index = index + 1;
              item = nextItem;
              video = nextVideo;
              videoTransform = clipTransformOf(item.clip);
              nest = item.clip.nestedId ? info.nestedSequences[item.clip.nestedId] : null;
              if (nest && nest.clips.length) {
                virtualTimeRef.current = item.offset;
              } else if (item.clip.asset.kind === "image") {
                virtualTimeRef.current = item.offset;
                video = getCachedOverlayImage(item.clip.asset.url);
              } else if (nextVideo) {
                if (nextItem.transitionIn <= 0.001) {
                  nextVideo.currentTime = nextItem.clip.trimStart;
                }
                nextVideo.playbackRate = clipSpeed(nextItem.clip);
                nextVideo.volume = info.muted
                  ? 0
                  : clamp(info.sourceVolume * clipEffectiveVolume(nextItem.clip), 0, 1);
                if (nextVideo.paused) void nextVideo.play().catch(() => info.onPlaying(false));
              }
            } else {
              activeIndexRef.current = 0;
              index = 0;
              item = items[0];
              nest = item.clip.nestedId ? info.nestedSequences[item.clip.nestedId] : null;
              if (nest && nest.clips.length) {
                virtualTimeRef.current = 0;
                video = null;
              } else if (item.clip.asset.kind === "image") {
                virtualTimeRef.current = 0;
                video = getCachedOverlayImage(item.clip.asset.url);
              } else {
                const firstVideo = videoRefs.current.get(item.clip.key) ?? null;
                video = firstVideo;
                videoTransform = clipTransformOf(item.clip);
                if (firstVideo) {
                  firstVideo.currentTime = item.clip.trimStart;
                  firstVideo.playbackRate = clipSpeed(item.clip);
                  firstVideo.volume = info.muted
                    ? 0
                    : clamp(info.sourceVolume * clipEffectiveVolume(item.clip), 0, 1);
                  void firstVideo.play().catch(() => info.onPlaying(false));
                }
              }
            }
          }

          if (nest && nest.clips.length) {
            globalTime = clamp(virtualTimeRef.current, 0, Math.max(0, info.totalDuration));
          } else if (item.clip.asset.kind === "image") {
            globalTime = clamp(virtualTimeRef.current, 0, Math.max(0, info.totalDuration));
            video = getCachedOverlayImage(item.clip.asset.url);
          } else if (video && video instanceof HTMLVideoElement) {
            const spd = clipSpeed(item.clip);
            if (Math.abs(video.playbackRate - spd) > 0.01) video.playbackRate = spd;
            globalTime =
              item.offset +
              clamp((video.currentTime - item.clip.trimStart) / spd, 0, Math.max(0, item.length));
            virtualTimeRef.current = globalTime;
          } else {
            globalTime = item.offset;
            virtualTimeRef.current = globalTime;
          }
        }

        // Resolve nested inner video & optional inner transition.
        const resolveSlotVideo = (
          targetItem: (typeof items)[number],
          atGlobalTime: number,
        ): {
          el: DrawableMedia | null;
          tr: ClipTransform | undefined;
          innerTrans?: {
            toEl: DrawableMedia | null;
            toTr: ClipTransform | undefined;
            type: string;
            progress: number;
          };
        } => {
          const targetNest = targetItem.clip.nestedId
            ? info.nestedSequences[targetItem.clip.nestedId]
            : null;
          if (targetNest && targetNest.clips.length) {
            const outerSpd = clipSpeed(targetItem.clip);
            const outerVol = clipEffectiveVolume(targetItem.clip);
            const nestedLocal =
              targetItem.clip.trimStart +
              clamp(atGlobalTime - targetItem.offset, 0, Math.max(0, targetItem.length)) * outerSpd;
            const resolved = resolveNestedClipAt(targetNest, nestedLocal);
            if (!resolved) return { el: null, tr: clipTransformOf(targetItem.clip) };
            const innerKey = `${targetItem.clip.key}::${resolved.item.clip.key}`;
            keepActiveKeys.add(innerKey);
            const el = videoRefs.current.get(innerKey) ?? null;
            if (el) {
              const effSpd = clamp(clipSpeed(resolved.item.clip) * outerSpd, 0.5, 2);
              if (Math.abs(el.playbackRate - effSpd) > 0.01) el.playbackRate = effSpd;
              const targetSrc = resolved.innerSourceTime;
              const tol = info.playing ? 0.22 : 0.03;
              if (Math.abs(el.currentTime - targetSrc) > tol) {
                try {
                  el.currentTime = targetSrc;
                } catch {
                  // ignore before metadata
                }
              }
              const transFade = resolved.transition ? 1 - resolved.transition.progress : 1;
              el.volume = info.muted
                ? 0
                : clamp(
                    info.sourceVolume *
                      outerVol *
                      clipEffectiveVolume(resolved.item.clip) *
                      transFade,
                    0,
                    1,
                  );
              if (info.playing && el.paused) void el.play().catch(() => {});
            }
            if (resolved.transition) {
              const toKey = `${targetItem.clip.key}::${resolved.transition.to.clip.key}`;
              keepActiveKeys.add(toKey);
              const toEl = videoRefs.current.get(toKey) ?? null;
              if (toEl) {
                const effSpd = clamp(clipSpeed(resolved.transition.to.clip) * outerSpd, 0.5, 2);
                if (Math.abs(toEl.playbackRate - effSpd) > 0.01) toEl.playbackRate = effSpd;
                const toLocal = Math.max(0, nestedLocal - resolved.transition.to.offset);
                const toSrc =
                  resolved.transition.to.clip.trimStart +
                  toLocal * clipSpeed(resolved.transition.to.clip);
                const tol = info.playing ? 0.22 : 0.03;
                if (Math.abs(toEl.currentTime - toSrc) > tol) {
                  try {
                    toEl.currentTime = toSrc;
                  } catch {
                    // ignore before metadata
                  }
                }
                toEl.volume = info.muted
                  ? 0
                  : clamp(
                      info.sourceVolume *
                        outerVol *
                        clipEffectiveVolume(resolved.transition.to.clip) *
                        resolved.transition.progress,
                      0,
                      1,
                    );
                if (info.playing && toEl.paused) void toEl.play().catch(() => {});
              }
              return {
                el,
                tr: clipTransformOf(resolved.item.clip) ?? clipTransformOf(targetItem.clip),
                innerTrans: {
                  toEl,
                  toTr:
                    clipTransformOf(resolved.transition.to.clip) ?? clipTransformOf(targetItem.clip),
                  type: resolved.transition.to.clip.transition.type,
                  progress: resolved.transition.progress,
                },
              };
            }
            return {
              el,
              tr: clipTransformOf(resolved.item.clip) ?? clipTransformOf(targetItem.clip),
            };
          }
          if (targetItem.clip.asset.kind === "image") {
            return { el: getCachedOverlayImage(targetItem.clip.asset.url), tr: clipTransformOf(targetItem.clip) };
          }
          keepActiveKeys.add(targetItem.clip.key);
          return { el: videoRefs.current.get(targetItem.clip.key) ?? null, tr: clipTransformOf(targetItem.clip) };
        };

        if (item.clip.nestedId && info.nestedSequences[item.clip.nestedId]) {
          const fromResolved = resolveSlotVideo(item, globalTime);
          video = fromResolved.el;
          videoTransform = fromResolved.tr;
          if (fromResolved.innerTrans) {
            incoming = fromResolved.innerTrans.toEl;
            incomingTransform = fromResolved.innerTrans.toTr;
            activeTransType = fromResolved.innerTrans.type;
            activeTransProgress = fromResolved.innerTrans.progress;
          }
        } else {
          keepActiveKeys.add(item.clip.key);
        }

        activeClipEffects = item.clip.effects;
        activeClipPosterizeFps = item.clip.posterizeFps;
        activeClipKey = item.clip.key;
        activeClipBgRemoval = item.clip.bgRemoval;
        const clipLocalT = clamp(globalTime - item.offset, 0, Math.max(0, item.length));
        activeClipLocalTime = clipLocalT;
        activeClipBlur = sampleBlurAt(item.clip.blur, item.clip.blurKeyframes, clipLocalT);
        if (!item.clip.nestedId || !info.nestedSequences[item.clip.nestedId]) {
          videoTransform = clipTransformOf(item.clip, clipLocalT);
        }

        // Apply live fade-in / fade-out envelope on the music element.
        const musicEl = musicRef.current;
        if (musicEl && info.music && info.playing) {
          const dur = Math.max(0.1, info.totalDuration);
          const fadeIn = Math.max(0, Math.min(dur / 2, info.musicFadeIn));
          const fadeOut = Math.max(0, Math.min(dur / 2, info.musicFadeOut));
          let env = 1;
          if (fadeIn > 0.05 && globalTime < fadeIn) env = Math.min(env, clamp(globalTime / fadeIn, 0, 1));
          if (fadeOut > 0.05 && globalTime > dur - fadeOut) {
            env = Math.min(env, clamp((dur - globalTime) / fadeOut, 0, 1));
          }
          musicEl.volume = clamp(info.musicVolume * env, 0, 1);
        }

        // Sync secondary SFX & Voiceover lane elements.
        for (const sfx of info.sfxClips) {
          const el = sfxRefs.current.get(sfx.id);
          if (!el) continue;
          const len = sfxClipLength(sfx);
          const active = info.playing && globalTime >= sfx.start && globalTime < sfx.start + len;
          if (!active) {
            if (!el.paused) el.pause();
            continue;
          }
          const local = globalTime - sfx.start;
          const target = sfx.trimStart + local;
          const laneGain = info.sfxMuted ? 0 : Math.max(0, Math.min(1.5, info.sfxVolume));
          const baseVol = sfxClipEffectiveVolume(sfx) * laneGain;
          const fadeIn = Math.max(0, Math.min(len / 2, sfx.fadeIn ?? 0));
          const fadeOut = Math.max(0, Math.min(len / 2, sfx.fadeOut ?? 0));
          let env = 1;
          if (fadeIn > 0.03 && local < fadeIn) env = Math.min(env, clamp(local / fadeIn, 0, 1));
          if (fadeOut > 0.03 && local > len - fadeOut) {
            env = Math.min(env, clamp((len - local) / fadeOut, 0, 1));
          }
          el.volume = clamp(baseVol * env, 0, 1);
          if (Math.abs(el.currentTime - target) > 0.22) {
            try {
              el.currentTime = target;
            } catch {
              // ignore seek before ready
            }
          }
          if (el.paused) void el.play().catch(() => {});
        }

        transition = transitionAt(items, globalTime);
        if (transition) {
          const toResolved = resolveSlotVideo(transition.to, globalTime);
          incoming = toResolved.el;
          incomingTransform = toResolved.tr;
          activeTransType = transition.to.clip.transition.type;
          activeTransProgress = transition.progress;
          if (incoming && incoming instanceof HTMLVideoElement && !transition.to.clip.nestedId) {
            const incomingSpeed = clipSpeed(transition.to.clip);
            if (Math.abs(incoming.playbackRate - incomingSpeed) > 0.01) {
              incoming.playbackRate = incomingSpeed;
            }
            const expected =
              transition.to.clip.trimStart +
              clamp(globalTime - transition.to.offset, 0, Math.max(0, transition.to.length)) *
                incomingSpeed;
            if (info.playing) {
              if (Math.abs(incoming.currentTime - expected) > 0.2) {
                incoming.currentTime = expected;
              }
              if (incoming.paused) void incoming.play().catch(() => info.onPlaying(false));
              incoming.volume = info.muted
                ? 0
                : clamp(
                    info.sourceVolume * clipEffectiveVolume(transition.to.clip) * transition.progress,
                    0,
                    1,
                  );
            } else if (Math.abs(incoming.currentTime - expected) > 0.03) {
              incoming.currentTime = expected;
            }
          }
          if (video && video instanceof HTMLVideoElement && info.playing && !item.clip.nestedId) {
            video.volume = info.muted
              ? 0
              : clamp(
                  info.sourceVolume * clipEffectiveVolume(item.clip) * (1 - transition.progress),
                  0,
                  1,
                );
          }
        }

        // Sync extra multi-track video clips.
        for (const fclip of info.extraVideoClips) {
          const refKey = `extra:${fclip.id}`;
          const el = videoRefs.current.get(refKey) ?? null;
          const fLen = freeVideoClipLength(fclip);
          const isActive = globalTime >= fclip.start - 1e-3 && globalTime <= fclip.start + fLen + 1e-3;
          if (el) {
            if (isActive) {
              keepActiveKeys.add(refKey);
              const spd = Math.max(0.25, Math.min(2, fclip.speed ?? 1));
              const expected = fclip.trimStart + clamp(globalTime - fclip.start, 0, fLen) * spd;
              if (Math.abs(el.playbackRate - spd) > 0.01) el.playbackRate = spd;
              const tol = info.playing ? 0.22 : 0.04;
              if (Math.abs(el.currentTime - expected) > tol) {
                try {
                  el.currentTime = expected;
                } catch {
                  // ignore before metadata
                }
              }
              el.volume = info.muted || fclip.muted ? 0 : clamp(info.sourceVolume * (fclip.volume ?? 1), 0, 1);
              if (info.playing && el.paused) void el.play().catch(() => {});
            } else if (!el.paused) {
              el.pause();
            }
            extraVideos.push({ clip: fclip, video: isActive && el.readyState >= 2 ? el : null });
          }
        }

        // Pause any video element that is no longer active.
        if (info.playing) {
          videoRefs.current.forEach((v, k) => {
            if (!keepActiveKeys.has(k) && !v.paused) v.pause();
          });
        }
      }

      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const fromReady = isDrawableReady(video) ? video : null;
          const toReady = isDrawableReady(incoming) ? incoming : null;

          drawFrame(ctx, {
            width: canvas.width,
            height: canvas.height,
            video: fromReady,
            layers,
            overlays,
            adjustmentLayers: info.adjustmentLayers,
            tracks: info.tracks,
            extraVideos,
            time: globalTime,
            clipTime: activeClipLocalTime,
            videoFrame,
            clipTransform: videoTransform,
            clipBlur: activeClipBlur,
            clipEffects: activeClipEffects,
            clipPosterizeFps: activeClipPosterizeFps,
            clipCacheKey: activeClipKey,
            clipBgRemoval: activeClipBgRemoval,
            ghostInactive: !info.playing,
            renderMainVideo:
              activeTransType && toReady
                ? (targetCtx) => {
                    if (!compositorRef.current) compositorRef.current = new TransitionCompositor();
                    compositorRef.current.draw(targetCtx, canvas.width, canvas.height, {
                      from: fromReady,
                      to: toReady,
                      videoFrame,
                      fromTransform: videoTransform,
                      toTransform: incomingTransform,
                      time: globalTime,
                      type: activeTransType!,
                      progress: activeTransProgress,
                    });
                  }
                : undefined,
          });

          // Draw crisp on-canvas selection bounding box + resize/rotate handles when paused.
          selectedBoxRef.current = null;
          if (!info.playing) {
            const selText = selectedId ? layers.find((l) => l.id === selectedId && !l.hidden) : null;
            const selOv = selectedOverlayId
              ? overlays.find((o) => o.id === selectedOverlayId && !o.hidden)
              : null;
            let activeBox: SelectionBox | null = null;
            if (selText) {
              if (showMotionPathRef.current) {
                const posKfs = sortKeyframes(selText.keyframes).filter(
                  (k) => keyframeHasProp(k, "x") || keyframeHasProp(k, "y"),
                );
                if (posKfs.length >= 2) {
                  drawMotionPath(
                    ctx,
                    posKfs,
                    (t) => sampleTextKeyframes(selText, t),
                    canvas.width,
                    canvas.height,
                    globalTime,
                  );
                }
              }
              activeBox = getTextSelectionBox(ctx, selText, canvas.width, canvas.height, globalTime);
              selectedBoxRef.current = { target: "text", id: selText.id, box: activeBox };
            } else if (selOv) {
              if (showMotionPathRef.current) {
                const posKfs = sortKeyframes(selOv.keyframes).filter(
                  (k) => keyframeHasProp(k, "x") || keyframeHasProp(k, "y"),
                );
                if (posKfs.length >= 2) {
                  drawMotionPath(
                    ctx,
                    posKfs,
                    (t) => sampleOverlayKeyframes(selOv, t),
                    canvas.width,
                    canvas.height,
                    globalTime,
                  );
                }
              }
              activeBox = getOverlaySelectionBox(selOv, canvas.width, canvas.height, globalTime);
              selectedBoxRef.current = { target: "overlay", id: selOv.id, box: activeBox };
            }
            if (activeBox) {
              drawSelectionHandles(ctx, activeBox);
            }
          }

          const now = performance.now();
          if (now - lastReportRef.current > 90) {
            lastReportRef.current = now;
            const nextTime = Number.isFinite(globalTime) ? globalTime : 0;
            if (info.playing || Math.abs(timeRef.current - nextTime) > 0.005) {
              info.onTime(nextTime);
            }
          }
        }
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [layers, overlays, videoFrame, selectedId, selectedOverlayId]);

  // Play / pause. Reads live values from `latest` so volume or time updates do
  // not restart the audio (that used to make uploaded music stutter).
  useEffect(() => {
    const items = timelineRef.current;
    const audio = musicRef.current;
    const info = latest.current;

    if (!playing) {
      videoRefs.current.forEach((video) => video.pause());
      sfxRefs.current.forEach((el) => el.pause());
      audio?.pause();
      return;
    }
    if (!items.length) {
      info.onPlaying(false);
      return;
    }

    const index = Math.min(activeIndexRef.current, items.length - 1);
    const item = items[index];
    const video = videoRefs.current.get(item.clip.key);
    if (video) {
      if (
        video.currentTime < item.clip.trimStart ||
        video.currentTime >= item.clip.trimEnd - 0.02
      ) {
        video.currentTime = item.clip.trimStart;
      }
      video.playbackRate = clipSpeed(item.clip);
      video.volume = info.muted
        ? 0
        : clamp(info.sourceVolume * clipEffectiveVolume(item.clip), 0, 1);
      void video.play().catch(() => info.onPlaying(false));
    }

    if (audio && info.music) {
      audio.volume = clamp(info.musicVolume, 0, 1);
      audio.loop = true;
      const relative = accumulatedTime(items, index, video);
      const offset =
        info.music.duration > 0
          ? (info.musicOffset + relative) % info.music.duration
          : info.musicOffset;
      if (Math.abs(audio.currentTime - offset) > 0.35) audio.currentTime = offset;
      void audio.play().catch(() => {});
    }
  }, [playing, clips, music, musicOffset]);

  useEffect(() => {
    videoRefs.current.forEach((video, key) => {
      const clip = clips.find((c) => c.key === key);
      const clipVol = clip ? clipEffectiveVolume(clip) : 1;
      const spd = clip ? clipSpeed(clip) : 1;
      video.volume = muted ? 0 : clamp(sourceVolume * clipVol, 0, 1);
      if (Math.abs(video.playbackRate - spd) > 0.01) video.playbackRate = spd;
    });
  }, [muted, sourceVolume, clips]);

  useEffect(() => {
    const audio = musicRef.current;
    if (!audio) return;
    audio.volume = clamp(musicVolume, 0, 1);
    audio.loop = true;
  }, [musicVolume, music]);

  const seekTo = useCallback(
    (relativeTime: number) => {
      const items = timelineRef.current;
      if (!items.length) return;
      const total = totalRef.current;
      const t = clamp(relativeTime, 0, Math.max(0, total - 0.02));
      const index = timelineIndexAt(items, t);
      const item = items[index];
      activeIndexRef.current = index;
      virtualTimeRef.current = t;
      clearMotionBlurTrails();

      const transition = transitionAt(items, t);
      videoRefs.current.forEach((video, key) => {
        if (!key.startsWith(`${item.clip.key}::`) && key !== item.clip.key && key !== transition?.to.clip.key) {
          video.pause();
        }
      });
      if (item.clip.nestedId && latest.current.nestedSequences[item.clip.nestedId]) {
        const nest = latest.current.nestedSequences[item.clip.nestedId];
        const nestedLocal =
          item.clip.trimStart + clamp(t - item.offset, 0, Math.max(0, item.length - 0.02)) * clipSpeed(item.clip);
        const resolved = resolveNestedClipAt(nest, nestedLocal);
        if (resolved) {
          const innEl = videoRefs.current.get(`${item.clip.key}::${resolved.item.clip.key}`);
          if (innEl) {
            try {
              innEl.currentTime = resolved.innerSourceTime;
            } catch {
              // ignore
            }
          }
        }
      } else {
        const video = videoRefs.current.get(item.clip.key);
        if (video) {
          const spd = clipSpeed(item.clip);
          video.playbackRate = spd;
          video.currentTime =
            item.clip.trimStart +
            clamp(t - item.offset, 0, Math.max(0, item.length - 0.02)) * spd;
        }
      }
      if (transition && !transition.to.clip.nestedId) {
        const incoming = videoRefs.current.get(transition.to.clip.key);
        if (incoming) {
          const incomingSpd = clipSpeed(transition.to.clip);
          incoming.playbackRate = incomingSpd;
          incoming.currentTime =
            transition.to.clip.trimStart +
            clamp(t - transition.to.offset, 0, Math.max(0, transition.to.length - 0.02)) *
              incomingSpd;
        }
      }

      const audio = musicRef.current;
      if (audio && music) {
        const offset = music.duration > 0 ? (musicOffset + t) % music.duration : musicOffset;
        audio.currentTime = offset;
      }
      for (const fclip of latest.current.extraVideoClips) {
        const el = videoRefs.current.get(`extra:${fclip.id}`);
        if (!el) continue;
        const fLen = freeVideoClipLength(fclip);
        if (t >= fclip.start && t <= fclip.start + fLen) {
          try {
            const spd = Math.max(0.25, Math.min(2, fclip.speed ?? 1));
            el.currentTime = fclip.trimStart + clamp(t - fclip.start, 0, fLen) * spd;
          } catch {
            // ignore before metadata
          }
        } else {
          el.pause();
        }
      }
      for (const sfx of latest.current.sfxClips) {
        const el = sfxRefs.current.get(sfx.id);
        if (!el) continue;
        const len = sfxClipLength(sfx);
        if (t >= sfx.start && t < sfx.start + len) {
          try {
            el.currentTime = sfx.trimStart + (t - sfx.start);
          } catch {
            // ignore before metadata loaded
          }
        } else {
          el.pause();
        }
      }
      lastReportRef.current = performance.now();
      if (Math.abs(timeRef.current - t) > 0.001) {
        onTime(t);
      }
    },
    [music, musicOffset, onTime],
  );

  const capturePng = useCallback(
    async (targetWidth: number, targetHeight: number): Promise<Blob | null> => {
      const items = timelineRef.current;
      const tNow = timeRef.current;
      const out = document.createElement("canvas");
      out.width = targetWidth;
      out.height = targetHeight;
      const ctx = out.getContext("2d");
      if (!ctx) return null;

      if (!items.length) {
        ctx.fillStyle = "#0b0b0c";
        ctx.fillRect(0, 0, targetWidth, targetHeight);
      } else {
        const index = timelineIndexAt(items, tNow);
        const item = items[index];
        const nest = item.clip.nestedId ? latest.current.nestedSequences[item.clip.nestedId] : null;
        const isDrawableCapReady = (m: DrawableMedia | null): m is DrawableMedia => {
          if (!m) return false;
          if (typeof HTMLImageElement !== "undefined" && m instanceof HTMLImageElement) {
            return m.complete && m.naturalWidth > 0;
          }
          return (m as HTMLVideoElement).readyState >= 2;
        };
        let video: DrawableMedia | null =
          item.clip.asset.kind === "image"
            ? getCachedOverlayImage(item.clip.asset.url)
            : (videoRefs.current.get(item.clip.key) ?? null);
        let fromTr = clipTransformOf(item.clip);
        if (nest && nest.clips.length) {
          const nestedLocal =
            item.clip.trimStart + clamp(tNow - item.offset, 0, Math.max(0, item.length)) * clipSpeed(item.clip);
          const resolved = resolveNestedClipAt(nest, nestedLocal);
          if (resolved) {
            video =
              resolved.item.clip.asset.kind === "image"
                ? getCachedOverlayImage(resolved.item.clip.asset.url)
                : (videoRefs.current.get(`${item.clip.key}::${resolved.item.clip.key}`) ?? null);
            fromTr = clipTransformOf(resolved.item.clip) ?? fromTr;
          }
        }
        const fromReady = isDrawableCapReady(video) ? video : null;
        const transition = transitionAt(items, tNow);
        const incoming: DrawableMedia | null = transition
          ? transition.to.clip.asset.kind === "image"
            ? getCachedOverlayImage(transition.to.clip.asset.url)
            : (videoRefs.current.get(transition.to.clip.key) ?? null)
          : null;
        const toReady = isDrawableCapReady(incoming) ? incoming : null;

        const clipLocalT = clamp(tNow - item.offset, 0, Math.max(0, item.length));
        if (!nest || !nest.clips.length) {
          fromTr = clipTransformOf(item.clip, clipLocalT);
        }
        const activeBlur = sampleBlurAt(item.clip.blur, item.clip.blurKeyframes, clipLocalT);
        const capExtraVideos: ExtraVideoEntry[] = latest.current.extraVideoClips.map((fclip) => {
          const el = videoRefs.current.get(`extra:${fclip.id}`) ?? null;
          return { clip: fclip, video: el && el.readyState >= 2 ? el : null };
        });

        drawFrame(ctx, {
          width: targetWidth,
          height: targetHeight,
          video: fromReady,
          layers,
          overlays,
          adjustmentLayers: latest.current.adjustmentLayers,
          tracks: latest.current.tracks,
          extraVideos: capExtraVideos,
          time: tNow,
          clipTime: clipLocalT,
          videoFrame,
          clipTransform: fromTr,
          clipBlur: activeBlur,
          clipEffects: item.clip.effects,
          clipPosterizeFps: item.clip.posterizeFps,
          clipCacheKey: item.clip.key,
          clipBgRemoval: item.clip.bgRemoval,
          ghostInactive: false,
          renderMainVideo:
            transition && toReady
              ? (targetCtx) => {
                  const tempComp = new TransitionCompositor();
                  tempComp.draw(targetCtx, targetWidth, targetHeight, {
                    from: fromReady,
                    to: toReady,
                    videoFrame,
                    fromTransform: fromTr,
                    toTransform: clipTransformOf(transition.to.clip),
                    time: tNow,
                    type: transition.to.clip.transition.type,
                    progress: transition.progress,
                  });
                  tempComp.dispose();
                }
              : undefined,
        });
      }

      return new Promise<Blob | null>((resolve) => {
        out.toBlob((blob) => resolve(blob), "image/png");
      });
    },
    [layers, overlays, videoFrame],
  );

  useEffect(() => {
    previewRef.current = { seek: seekTo, capturePng };
  }, [previewRef, seekTo, capturePng]);

  const proxyReadyKey = assetIds
    .map((id) => proxyStates[proxyKey(id)]?.status ?? "idle")
    .join("|");

  // Reloading a video with a proxy src resets its currentTime. Once the new
  // source is ready, put the playhead back where the user left it.
  useEffect(() => {
    if (!clips.length) return;
    const timer = window.setTimeout(() => seekTo(timeRef.current), 180);
    return () => window.clearTimeout(timer);
  }, [previewQuality, proxyReadyKey, clips.length, seekTo]);

  function canvasPoint(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((event.clientY - rect.top) / rect.height) * canvas.height;
    return { px, py, width: canvas.width, height: canvas.height };
  }

  function hitTestSelectionHandle(px: number, py: number, box: SelectionBox): "rotate" | "scale" | null {
    const rad = (-box.rotation * Math.PI) / 180;
    const dx = px - box.cx;
    const dy = py - box.cy;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    const hw = box.width / 2 + 10;
    const hh = box.height / 2 + 10;
    const rotY = -hh - 28;
    if (Math.hypot(lx, ly - rotY) <= 18) return "rotate";
    const corners: [number, number][] = [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ];
    for (const [cx, cy] of corners) {
      if (Math.hypot(lx - cx, ly - cy) <= 18) return "scale";
    }
    return null;
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const point = canvasPoint(event);
    if (!canvas || !point) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // 1. Check active selection box handles first (resize / rotate).
    const selBox = selectedBoxRef.current;
    if (selBox && !playing) {
      const handle = hitTestSelectionHandle(point.px, point.py, selBox.box);
      if (handle === "rotate") {
        const startAngle =
          (Math.atan2(point.py - selBox.box.cy, point.px - selBox.box.cx) * 180) / Math.PI;
        dragRef.current = {
          mode: "rotate",
          target: selBox.target,
          id: selBox.id,
          cx: selBox.box.cx,
          cy: selBox.box.cy,
          startAngle,
          startRotation: selBox.box.rotation,
        };
        canvas.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
      if (handle === "scale") {
        const startDist = Math.max(
          16,
          Math.hypot(point.px - selBox.box.cx, point.py - selBox.box.cy),
        );
        let startScale = 1;
        if (selBox.target === "text") {
          const layer = layers.find((l) => l.id === selBox.id);
          startScale = layer ? sampleTextKeyframes(layer, timeRef.current).scale : 1;
        } else {
          const ov = overlays.find((o) => o.id === selBox.id);
          startScale = ov ? sampleOverlayKeyframes(ov, timeRef.current).scale : 1;
        }
        dragRef.current = {
          mode: "scale",
          target: selBox.target,
          id: selBox.id,
          cx: selBox.box.cx,
          cy: selBox.box.cy,
          startDist,
          startScale,
        };
        canvas.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
    }

    // 2. Check text layers (topmost).
    const hitText = hitTestLayers(
      ctx,
      layers,
      point.width,
      point.height,
      point.px,
      point.py,
      timeRef.current,
    );
    if (hitText) {
      onSelect(hitText.id);
      const pos = sampleTextKeyframes(hitText, timeRef.current);
      dragRef.current = {
        mode: "move",
        target: "text",
        id: hitText.id,
        offsetX: point.px - pos.x * point.width,
        offsetY: point.py - pos.y * point.height,
      };
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }

    // 3. Check image/sticker overlays.
    const hitOv = overlays.length
      ? hitTestOverlays(overlays, point.width, point.height, point.px, point.py, timeRef.current)
      : null;
    if (hitOv && onSelectOverlay) {
      onSelectOverlay(hitOv.id);
      const pos = sampleOverlayKeyframes(hitOv, timeRef.current);
      dragRef.current = {
        mode: "move",
        target: "overlay",
        id: hitOv.id,
        offsetX: point.px - pos.x * point.width,
        offsetY: point.py - pos.y * point.height,
      };
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }

    onSelect(null);
    onSelectOverlay?.(null);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const point = canvasPoint(event);
    if (!point) return;

    if (drag.mode === "move") {
      let x = clamp((point.px - drag.offsetX) / point.width, 0, 1);
      let y = clamp((point.py - drag.offsetY) / point.height, 0, 1);
      const snapX = Math.abs(x - 0.5) < 0.025;
      const snapY = Math.abs(y - 0.5) < 0.025;
      if (snapX) x = 0.5;
      if (snapY) y = 0.5;
      setSnapGuides((prev) =>
        prev.x === snapX && prev.y === snapY ? prev : { x: snapX, y: snapY },
      );
      if (drag.target === "text") onMoveLayer(drag.id, x, y);
      else onMoveOverlay?.(drag.id, x, y);
      return;
    }

    if (drag.mode === "scale") {
      const dist = Math.max(8, Math.hypot(point.px - drag.cx, point.py - drag.cy));
      const ratio = dist / drag.startDist;
      const nextScale = clamp(Number((drag.startScale * ratio).toFixed(2)), 0.2, 3.5);
      if (drag.target === "text") onScaleLayer?.(drag.id, nextScale);
      else onScaleOverlay?.(drag.id, nextScale);
      return;
    }

    if (drag.mode === "rotate") {
      const angle = (Math.atan2(point.py - drag.cy, point.px - drag.cx) * 180) / Math.PI;
      let nextRot = drag.startRotation + (angle - drag.startAngle);
      while (nextRot > 180) nextRot -= 360;
      while (nextRot < -180) nextRot += 360;
      // Gentle magnetic snap to 0°, ±45°, ±90°, ±180°
      for (const snap of [-180, -90, -45, 0, 45, 90, 180]) {
        if (Math.abs(nextRot - snap) < 4) {
          nextRot = snap;
          break;
        }
      }
      const rounded = Math.round(nextRot);
      if (drag.target === "text") onRotateLayer?.(drag.id, rounded);
      else onRotateOverlay?.(drag.id, rounded);
    }
  }

  function handlePointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    dragRef.current = null;
    setSnapGuides((prev) => (prev.x || prev.y ? { x: false, y: false } : prev));
    canvasRef.current?.releasePointerCapture?.(event.pointerId);
  }

  const scrubTotal = Math.max(0.1, totalDuration);
  const playFrac = clamp(time / scrubTotal, 0, 1);
  const activeClipIndex = timeline.length ? timelineIndexAt(timeline, time) : 0;
  const proxyPreparing =
    previewQuality !== "full" &&
    assetIds.some(
      (id) => !proxyStates[proxyKey(id)] || proxyStates[proxyKey(id)].status === "working",
    );
  const proxyFailed =
    previewQuality !== "full" &&
    assetIds.some((id) => proxyStates[proxyKey(id)]?.status === "error");

  function videoSrc(clip: Clip) {
    if (previewQuality === "full") return clip.asset.url;
    const proxy = proxyStates[proxyKey(clip.asset.id)];
    return proxy?.status === "ready" && proxy.url ? proxy.url : clip.asset.url;
  }

  function changeQuality(next: PreviewQuality) {
    onPlaying(false);
    onPreviewQuality(next);
  }

  function scrubTo(clientX: number) {
    const track = scrubberRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const fraction = clamp((clientX - rect.left) / rect.width, 0, 1);
    seekTo(fraction * totalRef.current);
  }

  return (
    <section className="flex h-full min-h-0 flex-col overflow-hidden bg-stage">
      <div
        ref={stageRef}
        className="studio-dot-grid relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-stage p-3 sm:p-4"
      >
        {clips.length > 0 ? (
          <div
            className="relative shrink-0"
            style={
              fittedBox
                ? { width: fittedBox.width, height: fittedBox.height }
                : {
                    aspectRatio: `${previewSize.width} / ${previewSize.height}`,
                    maxWidth: "100%",
                    maxHeight: "100%",
                    height: "100%",
                  }
            }
          >
            <canvas
              ref={canvasRef}
              width={previewSize.width}
              height={previewSize.height}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="block h-full w-full cursor-grab touch-none rounded-lg border border-white/10 bg-black shadow-[0_24px_60px_-24px_rgba(0,0,0,0.85)] active:cursor-grabbing"
            />
            {snapGuides.x && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-accent/85 shadow-[0_0_6px_rgba(195,243,107,0.6)]"
              />
            )}
            {snapGuides.y && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-accent/85 shadow-[0_0_6px_rgba(195,243,107,0.6)]"
              />
            )}
          </div>
        ) : (
          <div className="relative flex flex-col items-center gap-3 px-4 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-2xl border border-white/15 bg-white/5 text-[#C3F36B]">
              <PlayIcon className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <p className="text-[13px] font-semibold text-white/85">{t("preview.empty")}</p>
              <p className="text-[11px] text-white/45">{t("preview.emptyHint")}</p>
            </div>
            {(onUploadEmpty || onLoadSample) && (
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                {onUploadEmpty && (
                  <button
                    type="button"
                    onClick={onUploadEmpty}
                    className="btn btn-primary min-h-[38px] px-4 py-2 text-[12px]"
                  >
                    {t("studio.addFirstVideo")}
                  </button>
                )}
                {onLoadSample && (
                  <button
                    type="button"
                    onClick={onLoadSample}
                    disabled={sampleBusy}
                    className="btn min-h-[38px] border-white/20 bg-white/10 px-4 py-2 text-[12px] text-white hover:border-white/35 hover:bg-white/15"
                  >
                    {sampleBusy ? <SpinnerIcon className="h-3.5 w-3.5" /> : null}
                    {t("studio.trySample")}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {watermarked && clips.length > 0 && (
          <div className="pointer-events-none absolute bottom-4 right-4 rounded-md bg-black/45 px-2 py-1 font-display text-[11px] font-bold tracking-[-0.02em] text-white/80 backdrop-blur-sm">
            fasttrack
          </div>
        )}
        {proxyPreparing && (
          <div className="pointer-events-none absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-black/65 px-2 py-1 text-[10.5px] text-white/90 backdrop-blur-sm">
            <SpinnerIcon className="h-3 w-3 text-[#C3F36B]" /> {t("preview.preparing")}
          </div>
        )}
        {proxyFailed && !proxyPreparing && (
          <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-md border border-amber-300/20 bg-black/65 px-2 py-1 text-[10px] text-amber-200/90 backdrop-blur-sm">
            {t("preview.proxyFallback")}
          </div>
        )}
        {videoSlots
          .filter((slot) => slot.clip.asset.kind !== "image")
          .map((slot, index) => (
          <video
            key={slot.refKey}
            ref={(element) => {
              if (element) videoRefs.current.set(slot.refKey, element);
              else videoRefs.current.delete(slot.refKey);
            }}
            src={videoSrc(slot.clip)}
            className="pointer-events-none absolute h-px w-px opacity-0"
            playsInline
            preload={index <= activeClipIndex + 2 ? "auto" : "metadata"}
            onLoadedMetadata={() => {
              if (
                slot.refKey === timelineRef.current[activeIndexRef.current]?.clip.key ||
                slot.outerKey === timelineRef.current[activeIndexRef.current]?.clip.key
              ) {
                seekTo(timeRef.current);
              }
            }}
          />
        ))}
        {extraVideoClips.map((fclip) => (
          <video
            key={`extra:${fclip.id}`}
            ref={(element) => {
              const key = `extra:${fclip.id}`;
              if (element) videoRefs.current.set(key, element);
              else videoRefs.current.delete(key);
            }}
            src={fclip.asset.url}
            className="pointer-events-none absolute h-px w-px opacity-0"
            playsInline
            preload="auto"
          />
        ))}
        {music && <audio ref={musicRef} src={music.url} loop preload="auto" />}
        {sfxClips.map((sfx) => (
          <audio
            key={sfx.id}
            ref={(el) => {
              if (el) sfxRefs.current.set(sfx.id, el);
              else sfxRefs.current.delete(sfx.id);
            }}
            src={sfx.asset.url}
            preload="auto"
          />
        ))}
      </div>

      <div
        className={`flex shrink-0 flex-nowrap items-center justify-between gap-2 border-t border-line bg-surface px-2.5 sm:px-3.5 ${hideScrubber ? "h-11" : "h-12"}`}
      >
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onPlaying(!playing)}
            disabled={!clips.length}
            className={`focus-ring grid shrink-0 place-items-center rounded-full bg-accent text-accent-ink transition hover:bg-accent-hover disabled:opacity-30 cursor-pointer ${hideScrubber ? "h-8 w-8" : "h-8 w-8 sm:h-9 sm:w-9"}`}
            aria-label={playing ? t("preview.pause") : t("preview.play")}
          >
            {playing ? <PauseIcon className="h-3.5 w-3.5" /> : <PlayIcon className="h-3.5 w-3.5" />}
          </button>

          <span className="shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-ink">
            {formatTime(time, true)}
            {hideScrubber && (
              <span className="text-muted"> / {formatTime(scrubTotal, true)}</span>
            )}
          </span>
        </div>

        {!hideScrubber && (
          <>
            <div
              ref={scrubberRef}
              role="slider"
              tabIndex={clips.length > 0 ? 0 : -1}
              aria-label={t("preview.seek")}
              aria-valuemin={0}
              aria-valuemax={Number(scrubTotal.toFixed(2))}
              aria-valuenow={Number(time.toFixed(2))}
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                onPlaying(false);
                seekTo(time + (event.key === "ArrowRight" ? 0.5 : -0.5));
              }}
              onPointerDown={(event) => {
                if (!clips.length) return;
                scrubbingRef.current = true;
                (event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId);
                onPlaying(false);
                scrubTo(event.clientX);
                event.preventDefault();
              }}
              onPointerMove={(event) => {
                if (scrubbingRef.current) scrubTo(event.clientX);
              }}
              onPointerUp={(event) => {
                scrubbingRef.current = false;
                (event.currentTarget as HTMLDivElement).releasePointerCapture?.(event.pointerId);
              }}
              onPointerCancel={() => {
                scrubbingRef.current = false;
              }}
              className={`focus-ring group relative h-8 min-w-0 flex-1 touch-none select-none rounded-sm ${
                clips.length ? "cursor-pointer" : "opacity-40"
              }`}
            >
              <div className="absolute inset-x-0 top-1/2 h-[4px] -translate-y-1/2 rounded-full bg-line" />
              {timeline.map((item) => (
                <div
                  key={item.clip.key}
                  className={`absolute top-1/2 h-[4px] -translate-y-1/2 overflow-hidden rounded-full ${
                    item.index % 2 === 0 ? "bg-accent/70" : "bg-accent/40"
                  }`}
                  style={{
                    left: `${(item.offset / scrubTotal) * 100}%`,
                    width: `${(item.length / scrubTotal) * 100}%`,
                  }}
                >
                  {item.transitionIn > 0 && (
                    <span className="absolute inset-y-0 left-0 w-1.5 bg-[#e2452a]/85" />
                  )}
                </div>
              ))}
              <div
                className="pointer-events-none absolute inset-y-0 w-[2px] -translate-x-1/2 bg-accent"
                style={{ left: `${playFrac * 100}%` }}
              >
                <span className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent shadow-[0_1px_4px_rgba(0,0,0,0.45)]" />
              </div>
            </div>

            <span className="hidden w-10 shrink-0 text-right font-mono text-[10.5px] tabular-nums text-muted sm:inline">
              {formatTime(scrubTotal, true)}
            </span>
          </>
        )}

        <div className="flex shrink-0 items-center gap-1.5">
          {hasSelectedMotionPath && (
            <button
              type="button"
              onClick={() => setShowMotionPath((v) => !v)}
              title="Tampilkan/sembunyikan Motion Path keyframe di canvas"
              className={`focus-ring inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[10.5px] font-semibold transition cursor-pointer ${
                showMotionPath
                  ? "border-accent/70 bg-accent/15 text-accent"
                  : "border-line bg-paper text-muted hover:text-ink"
              }`}
            >
              Path
            </button>
          )}
          <label className="flex shrink-0 items-center">
            <span className="sr-only">{t("preview.ratio")}</span>
            <select
              value={ratio}
              onChange={(event) => onRatio(event.target.value as AspectRatio)}
              title={t("preview.ratio")}
              className="focus-ring h-7 rounded-md border border-line bg-paper px-1.5 text-[11px] font-semibold tabular-nums text-ink transition hover:border-line-strong cursor-pointer"
            >
              {RATIO_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex shrink-0 items-center">
            <span className="sr-only">{t("preview.quality")}</span>
            <select
              value={previewQuality}
              onChange={(event) => changeQuality(event.target.value as PreviewQuality)}
              title={t("preview.quality")}
              className="focus-ring h-7 rounded-md border border-line bg-paper px-1.5 text-[11px] font-semibold text-ink transition hover:border-line-strong cursor-pointer"
            >
              <option value="full">{t("preview.full")}</option>
              <option value="half">{t("preview.half")}</option>
              <option value="quarter">{t("preview.quarter")}</option>
            </select>
          </label>

          {onCaptureCover && clips.length > 0 && (
            <button
              type="button"
              onClick={onCaptureCover}
              title="Save current frame as PNG cover"
              aria-label="Save current frame as PNG cover"
              className="focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-line bg-paper px-2 text-[10.5px] font-semibold text-ink transition hover:border-accent cursor-pointer"
            >
              <CameraIcon className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Cover</span>
            </button>
          )}

          <span className="hidden shrink-0 whitespace-nowrap pl-1 font-mono text-[10.5px] tabular-nums text-muted md:inline">
            {exportSize.width}×{exportSize.height} · {fps} fps
          </span>
        </div>
      </div>
    </section>
  );
}

function drawSelectionHandles(ctx: CanvasRenderingContext2D, box: SelectionBox) {
  const hw = box.width / 2 + 10;
  const hh = box.height / 2 + 10;
  ctx.save();
  ctx.translate(box.cx, box.cy);
  if (box.rotation) ctx.rotate((box.rotation * Math.PI) / 180);

  // Dashed selection rectangle
  ctx.strokeStyle = "rgba(195, 243, 107, 0.92)";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
  ctx.setLineDash([]);

  // Connector stem to top rotation handle
  const rotY = -hh - 28;
  ctx.beginPath();
  ctx.moveTo(0, -hh);
  ctx.lineTo(0, rotY);
  ctx.strokeStyle = "rgba(195, 243, 107, 0.9)";
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Rotation knob
  ctx.beginPath();
  ctx.arc(0, rotY, 8, 0, Math.PI * 2);
  ctx.fillStyle = "#c3f36b";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#0b0b0c";
  ctx.stroke();

  // Four corner resize handles
  const corners: [number, number][] = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ];
  for (const [cx, cy] of corners) {
    ctx.beginPath();
    ctx.arc(cx, cy, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = "#c3f36b";
    ctx.stroke();
  }

  ctx.restore();
}

function accumulatedTime(
  items: ReturnType<typeof buildTimeline>,
  index: number,
  video: HTMLVideoElement | null | undefined,
) {
  const item = items[Math.min(index, items.length - 1)];
  if (!item) return 0;
  const local = video
    ? clamp((video.currentTime - item.clip.trimStart) / clipSpeed(item.clip), 0, item.length)
    : 0;
  return item.offset + local;
}

/**
 * Draw non-destructive motion path overlay on preview canvas with evenly-timed
 * speed dots (dense = slow easing, spread = fast easing) and keyframe anchor nodes.
 */
function drawMotionPath(
  ctx: CanvasRenderingContext2D,
  keyframes: Array<{ id: string; time: number }>,
  sample: (time: number) => { x: number; y: number },
  width: number,
  height: number,
  activeTime: number,
) {
  if (keyframes.length < 2) return;
  const startT = keyframes[0].time;
  const endT = keyframes[keyframes.length - 1].time;
  const totalSpan = endT - startT;
  if (totalSpan <= 0.001) return;

  const scaleFactor = Math.max(0.75, Math.min(1.6, Math.min(width, height) / 720));
  ctx.save();

  // Smooth dashed trajectory curve
  const curveSteps = 64;
  ctx.beginPath();
  for (let i = 0; i <= curveSteps; i++) {
    const t = startT + (i / curveSteps) * totalSpan;
    const p = sample(t);
    const px = p.x * width;
    const py = p.y * height;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.lineWidth = 2 * scaleFactor;
  ctx.setLineDash([6 * scaleFactor, 5 * scaleFactor]);
  ctx.strokeStyle = "rgba(34, 211, 238, 0.72)";
  ctx.stroke();
  ctx.setLineDash([]);

  // Speed-spacing dots evenly distributed in TIME (visualizes acceleration & easing!)
  const dotCount = Math.min(36, Math.max(12, Math.round(totalSpan * 12)));
  for (let i = 1; i < dotCount; i++) {
    const t = startT + (i / dotCount) * totalSpan;
    const p = sample(t);
    ctx.beginPath();
    ctx.arc(p.x * width, p.y * height, 2.3 * scaleFactor, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.45)";
    ctx.stroke();
  }

  // Keyframe anchor diamonds
  for (const kf of keyframes) {
    const p = sample(kf.time);
    const px = p.x * width;
    const py = p.y * height;
    const isNear = Math.abs(kf.time - activeTime) <= 0.08;
    const r = (isNear ? 7 : 5.5) * scaleFactor;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.rect(-r, -r, r * 2, r * 2);
    ctx.fillStyle = isNear ? "#22d3ee" : "#0b0d12";
    ctx.fill();
    ctx.lineWidth = 2 * scaleFactor;
    ctx.strokeStyle = isNear ? "#ffffff" : "#22d3ee";
    ctx.stroke();
    ctx.restore();

    // Subtle timestamp badge
    ctx.font = `600 ${Math.round(11 * scaleFactor)}px ui-monospace, SFMono-Regular, monospace`;
    const tag = `${kf.time.toFixed(2)}s`;
    const tw = ctx.measureText(tag).width;
    const tx = px - tw / 2 - 4 * scaleFactor;
    const ty = py - r - 18 * scaleFactor;
    ctx.fillStyle = "rgba(11, 13, 18, 0.82)";
    ctx.beginPath();
    ctx.roundRect(tx, ty, tw + 8 * scaleFactor, 15 * scaleFactor, 4 * scaleFactor);
    ctx.fill();
    ctx.fillStyle = isNear ? "#22d3ee" : "rgba(255, 255, 255, 0.82)";
    ctx.fillText(tag, tx + 4 * scaleFactor, ty + 11 * scaleFactor);
  }

  ctx.restore();
}

