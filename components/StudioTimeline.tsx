"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clamp, formatTime } from "@/lib/format";
import {
  PRIMARY_OVERLAY_TRACK_ID,
  PRIMARY_TEXT_TRACK_ID,
  PRIMARY_VIDEO_TRACK_ID,
  clipSpeed,
  freeVideoClipLength,
  MAX_CLIPS,
  MAX_TRANSITION,
  TRANSITION_DRAG_TYPE,
  normalizeTracks,
  sfxClipLength,
  type AdjustmentLayer,
  type BezierCurve,
  type Clip,
  type ClipTransition,
  type FreeVideoClip,
  type ImageOverlay,
  type KeyframeEasing,
  type MediaAsset,
  type NestedSequence,
  type SfxClip,
  type TextLayer,
  type TimelineItem,
  type TrackDescriptor,
} from "@/lib/types";
import { TRANSITIONS } from "@/lib/transitions";
import { MEDIA_LIBRARY_DRAG_TYPE } from "./SourceCard";
import { EasingControlButton, EasingCurveGlyph } from "./EasingPicker";
import {
  getAudioWaveform,
  getVideoFilmstrip,
  peekAudioWaveform,
  peekVideoFilmstrip,
} from "@/lib/timeline-media";
import {
  AlertIcon,
  CopyIcon,
  FilmIcon,
  FitIcon,
  MicIcon,
  MusicIcon,
  PlayIcon,
  PlusIcon,
  ScissorsIcon,
  StickerIcon,
  TransitionIcon,
  TrashIcon,
  TypeIcon,
  VolumeIcon,
  VolumeMuteIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
  KeyboardIcon,
} from "./icons";
import { useI18n } from "@/lib/i18n";

import {
  Captions,
  ChevronDown as LucideChevronDown,
  ChevronLeft as LucideChevronLeft,
  ChevronUp as LucideChevronUp,
  Eye,
  EyeOff,
  FolderInput,
  GripVertical,
  Layers,
} from "lucide-react";

export type StudioSelection =
  | { kind: "clip"; key: string }
  | { kind: "extraVideo"; id: string }
  | { kind: "text"; id: string }
  | { kind: "overlay"; id: string }
  | { kind: "adjustment"; id: string }
  | { kind: "transition"; clipKey: string }
  | { kind: "music" }
  | { kind: "sfx"; id: string }
  | null;

type DragState =
  | { mode: "scrub" }
  | {
      mode: "clip-start" | "clip-end";
      clipKey: string;
      clipOffset: number;
      clipSpeed: number;
      startX: number;
      origStart: number;
      origEnd: number;
      assetDuration: number;
    }
  | {
      mode: "text-move" | "text-start" | "text-end";
      layerId: string;
      startX: number;
      origStart: number;
      origEnd: number;
    }
  | {
      mode: "overlay-move" | "overlay-start" | "overlay-end";
      overlayId: string;
      startX: number;
      origStart: number;
      origEnd: number;
    }
  | {
      mode: "keyframe-move";
      layerId: string;
      keyframeId: string;
      layerStart: number;
      layerEnd: number;
      startX: number;
      origTime: number;
    }
  | {
      mode: "music-offset";
      startX: number;
      origOffset: number;
      musicDuration: number;
    }
  | {
      mode: "clip-reorder";
      clipKey: string;
      fromIndex: number;
      startX: number;
      active: boolean;
      insertSlot: number; // 0..clips.length insertion boundary
    }
  | {
      mode: "sfx-move" | "sfx-start" | "sfx-end";
      sfxId: string;
      startX: number;
      origStart: number;
      origTrimStart: number;
      origTrimEnd: number;
      assetDuration: number;
    }
  | {
      mode: "adj-move" | "adj-start" | "adj-end";
      adjId: string;
      startX: number;
      origStart: number;
      origEnd: number;
    }
  | {
      mode: "adj-kf-move";
      adjId: string;
      keyframeId: string;
      adjStart: number;
      adjEnd: number;
      startX: number;
      origTime: number;
    }
  | {
      mode: "extra-video-move" | "extra-video-start" | "extra-video-end";
      clipId: string;
      startX: number;
      origStart: number;
      origTrimStart: number;
      origTrimEnd: number;
      assetDuration: number;
      speed: number;
      origTrackId: string;
    }
  | {
      mode: "overlay-kf-move";
      overlayId: string;
      keyframeId: string;
      overlayStart: number;
      overlayEnd: number;
      startX: number;
      origTime: number;
    }
  | {
      mode: "clip-kf-move";
      clipKey: string;
      keyframeId: string;
      clipOffset: number;
      clipLength: number;
      startX: number;
      origTime: number;
    }
  | {
      mode: "extra-video-kf-move";
      clipId: string;
      keyframeId: string;
      clipStart: number;
      clipLength: number;
      startX: number;
      origTime: number;
    }
  | {
      mode: "track-reorder";
      trackId: string;
      targetTrackId: string | null;
    }
  | {
      mode: "transition-duration";
      clipKey: string;
      edge: "left" | "right";
      startX: number;
      origDuration: number;
      type: string;
      easing?: KeyframeEasing;
      bezier?: BezierCurve;
    };

type Props = {
  clips: Clip[];
  timeline: TimelineItem[];
  totalDuration: number;
  layers: TextLayer[];
  overlays?: ImageOverlay[];
  adjustmentLayers?: AdjustmentLayer[];
  nestedSequences?: Record<string, NestedSequence>;
  activeSequenceName?: string | null;
  selectedClipKeys?: string[];
  onToggleSelectClip?: (clipKey: string, additive: boolean) => void;
  onNestSelected?: () => void;
  onEnterNest?: (nestedId: string) => void;
  onExitNest?: () => void;
  music: MediaAsset | null;
  musicOffset: number;
  musicFadeIn?: number;
  musicFadeOut?: number;
  sfxClips?: SfxClip[];
  sfxVolume?: number;
  sfxMuted?: boolean;
  onToggleSfxMute?: () => void;
  time: number;
  playing?: boolean;
  selection: StudioSelection;
  expiredIds: Set<string>;
  canSplit: boolean;
  splitReason: string | null;
  onSelect: (sel: StudioSelection) => void;
  onSeek: (time: number) => void;
  onSplit: () => void;
  onDuplicate: () => void;
  onToggleMute: () => void;
  onDelete: () => void;
  onClipTrim: (clipKey: string, trimStart: number, trimEnd: number) => void;
  onClipReorder?: (fromIndex: number, toIndex: number) => void;
  onClipKeyframeTime?: (clipKey: string, keyframeId: string, localTime: number) => void;
  onExtraVideoKeyframeTime?: (id: string, keyframeId: string, localTime: number) => void;
  onLayerTiming: (layerId: string, start: number, end: number) => void;
  onOverlayTiming?: (overlayId: string, start: number, end: number) => void;
  onOverlayKeyframeTime?: (overlayId: string, keyframeId: string, time: number) => void;
  onAdjustmentTiming?: (id: string, start: number, end: number) => void;
  onAdjustmentKeyframeTime?: (id: string, keyframeId: string, time: number) => void;
  onKeyframeTime?: (layerId: string, keyframeId: string, time: number) => void;
  onMusicOffset: (offset: number) => void;
  onSfxTiming?: (id: string, start: number, trimStart: number, trimEnd: number) => void;
  onAddMusic: () => void;
  onAddSfx?: () => void;
  onAddText: () => void;
  onAddAdjustment?: () => void;
  onTransitionChange?: (clipKey: string, transition: ClipTransition) => void;
  onTransitionApplyAll?: (transition: ClipTransition) => void;
  onTransitionPreview?: (clipKey: string) => void;
  onOpenTransitions?: () => void;
  tracks?: TrackDescriptor[];
  extraVideoClips?: FreeVideoClip[];
  onAddTrack?: (kind: "video" | "text") => void;
  onDeleteTrack?: (trackId: string) => void;
  onToggleTrackHidden?: (trackId: string) => void;
  onMoveTrack?: (trackId: string, direction: "up" | "down") => void;
  onReorderTracks?: (fromId: string, toId: string) => void;
  onExtraVideoAdd?: (trackId: string) => void;
  onExtraVideoTiming?: (
    id: string,
    start: number,
    trimStart: number,
    trimEnd: number,
    trackId?: string,
  ) => void;
  onLayerTrackChange?: (layerId: string, trackId: string) => void;
  onOverlayTrackChange?: (overlayId: string, trackId: string) => void;
  onDropMediaAsset?: (asset: MediaAsset, target: "video" | "overlay", dropTime: number) => void;
  zoomCommand?: { id: number; action: "in" | "out" | "fit" } | null;
  onOpenShortcuts?: () => void;
  onOpenCaptions?: () => void;
};

const QUICK_TRANSITIONS: { id: string; label: string }[] = [
  { id: "none", label: "Cut" },
  { id: "dissolve", label: "Dissolve" },
  { id: "dip-black", label: "Black" },
  { id: "dip-white", label: "White" },
  { id: "blur-dissolve", label: "Blur" },
  { id: "slide-left", label: "Slide L" },
  { id: "slide-right", label: "Slide R" },
  { id: "push-up", label: "Push Up" },
  { id: "zoom-in", label: "Zoom In" },
  { id: "zoom-out", label: "Zoom Out" },
  { id: "wipe-left", label: "Wipe L" },
  { id: "flash", label: "Flash" },
];

const MIN_PX_PER_SEC = 10;
const MAX_PX_PER_SEC = 400;
const MIN_CLIP_SEC = 0.2;
const MIN_TEXT_SEC = 0.3;
const SNAP_PX = 8;

function tickStep(pxPerSec: number) {
  const minPxPerTick = 64;
  const candidates = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60];
  for (const step of candidates) {
    if (step * pxPerSec >= minPxPerTick) return step;
  }
  return 60;
}

export default function StudioTimeline({
  clips,
  timeline,
  totalDuration,
  layers,
  overlays = [],
  adjustmentLayers = [],
  nestedSequences = {},
  activeSequenceName = null,
  selectedClipKeys = [],
  onToggleSelectClip,
  onNestSelected,
  onEnterNest,
  onExitNest,
  music,
  musicOffset,
  musicFadeIn = 0,
  musicFadeOut = 0,
  sfxClips = [],
  sfxVolume = 1,
  sfxMuted = false,
  onToggleSfxMute,
  time,
  playing = false,
  selection,
  expiredIds,
  canSplit,
  splitReason,
  onSelect,
  onSeek,
  onSplit,
  onDuplicate,
  onToggleMute,
  onDelete,
  onClipTrim,
  onClipReorder,
  onClipKeyframeTime,
  onExtraVideoKeyframeTime,
  onLayerTiming,
  onOverlayTiming,
  onOverlayKeyframeTime,
  onAdjustmentTiming,
  onAdjustmentKeyframeTime,
  onKeyframeTime,
  onMusicOffset,
  onSfxTiming,
  onAddMusic,
  onAddSfx,
  onAddText,
  onAddAdjustment,
  onTransitionChange,
  onTransitionApplyAll,
  onTransitionPreview,
  onOpenTransitions,
  tracks,
  extraVideoClips = [],
  onAddTrack,
  onDeleteTrack,
  onToggleTrackHidden,
  onMoveTrack,
  onReorderTracks,
  onExtraVideoAdd,
  onExtraVideoTiming,
  onLayerTrackChange,
  onOverlayTrackChange,
  onDropMediaAsset,
  zoomCommand,
  onOpenShortcuts,
  onOpenCaptions,
}: Props) {
  const { t, lang } = useI18n();
  const isId = lang === "id";
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const trackAreaRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;
  const [viewportWidth, setViewportWidth] = useState(640);
  const [pxPerSec, setPxPerSec] = useState<number>(64);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const [reorderState, setReorderState] = useState<{
    clipKey: string;
    insertSlot: number;
  } | null>(null);
  const [trackDragState, setTrackDragState] = useState<{
    dragId: string;
    overId: string | null;
  } | null>(null);
  const [mediaDropTarget, setMediaDropTarget] = useState<null | "video" | "overlay">(null);
  const [transitionDragActive, setTransitionDragActive] = useState(false);
  const [transitionDropClipKey, setTransitionDropClipKey] = useState<string | null>(null);
  const [filmstrips, setFilmstrips] = useState<Record<string, string[]>>({});
  const [waveform, setWaveform] = useState<number[]>([]);
  const [sfxWaveforms, setSfxWaveforms] = useState<Record<string, number[]>>({});
  const [openSeam, setOpenSeam] = useState<{ clipKey: string; left: number; bottom: number } | null>(null);
  const fittedRef = useRef(false);

  useEffect(() => {
    const clearDrag = () => {
      setTransitionDragActive(false);
      setTransitionDropClipKey(null);
      setMediaDropTarget(null);
    };
    window.addEventListener("dragend", clearDrag);
    window.addEventListener("drop", clearDrag);
    return () => {
      window.removeEventListener("dragend", clearDrag);
      window.removeEventListener("drop", clearDrag);
    };
  }, []);

  const applyDroppedTransition = useCallback(
    (clipKey: string, raw: string) => {
      if (!onTransitionChange || !raw) return false;
      try {
        const parsed = JSON.parse(raw) as Partial<ClipTransition>;
        if (!parsed || typeof parsed.type !== "string") return false;
        const duration =
          typeof parsed.duration === "number" && Number.isFinite(parsed.duration)
            ? clamp(Math.round(parsed.duration * 20) / 20, 0.15, MAX_TRANSITION)
            : 0.6;
        const next: ClipTransition = {
          type: parsed.type,
          duration,
          easing: parsed.easing ?? "easeInOutCubic",
          bezier: parsed.bezier,
        };
        onTransitionChange(clipKey, next);
        onSelect({ kind: "transition", clipKey });
        if (next.type !== "none" && onTransitionPreview) {
          window.setTimeout(() => onTransitionPreview(clipKey), 50);
        }
        return true;
      } catch {
        return false;
      }
    },
    [onTransitionChange, onSelect, onTransitionPreview],
  );

  // Bottom-to-top track order matches Canvas compositor; reverse for top-to-bottom timeline display.
  const orderedTracks = useMemo(() => normalizeTracks(tracks), [tracks]);
  const displayTracks = useMemo(
    () =>
      [...orderedTracks]
        .reverse()
        .filter((tr) => tr.kind !== "overlay" || overlays.length > 0),
    [orderedTracks, overlays.length],
  );

  useEffect(() => {
    if (!openSeam) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (popoverRef.current?.contains(target)) return;
      const el = target as HTMLElement | null;
      if (el?.closest?.("[data-seam-btn]")) return;
      if (el?.closest?.("[role='dialog']")) return;
      setOpenSeam(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenSeam(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openSeam]);

  const safeTotal = Math.max(2, totalDuration);

  // Measure the scrollable lane viewport so Fit scales accurately.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.max(240, el.clientWidth - 16);
      setViewportWidth((prev) => (Math.abs(prev - next) < 2 ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pxPerSecRef = useRef(pxPerSec);
  pxPerSecRef.current = pxPerSec;
  const lastZoomCmdRef = useRef<number>(-1);

  const zoomToAtAnchor = useCallback((nextPxRaw: number, anchorClientX?: number) => {
    const scroller = scrollRef.current;
    const prevPx = pxPerSecRef.current;
    const nextPx = clamp(Math.round(nextPxRaw), MIN_PX_PER_SEC, MAX_PX_PER_SEC);
    if (nextPx === prevPx) return;
    if (scroller && prevPx > 0) {
      const rect = scroller.getBoundingClientRect();
      const offsetInView =
        anchorClientX !== undefined
          ? clamp(anchorClientX - rect.left, 0, scroller.clientWidth)
          : clamp(time * prevPx - scroller.scrollLeft, 0, scroller.clientWidth);
      const anchorTime = (scroller.scrollLeft + offsetInView) / prevPx;
      pxPerSecRef.current = nextPx;
      setPxPerSec(nextPx);
      requestAnimationFrame(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollLeft = Math.max(0, anchorTime * nextPx - offsetInView);
        }
      });
      return;
    }
    setPxPerSec(nextPx);
  }, [time]);

  // Ctrl/Cmd + Wheel zoom anchored under the mouse pointer
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      event.stopPropagation();
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      zoomToAtAnchor(pxPerSecRef.current * factor, event.clientX);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomToAtAnchor]);

  const fitTimeline = useCallback(() => {
    const target = clamp(
      (viewportWidth - 24) / Math.max(1, totalDuration || 10),
      MIN_PX_PER_SEC,
      MAX_PX_PER_SEC,
    );
    setPxPerSec(Math.round(target));
  }, [viewportWidth, totalDuration]);

  useEffect(() => {
    if (!zoomCommand || zoomCommand.id === lastZoomCmdRef.current) return;
    lastZoomCmdRef.current = zoomCommand.id;
    if (zoomCommand.action === "fit") {
      fitTimeline();
    } else if (zoomCommand.action === "in") {
      zoomToAtAnchor(pxPerSecRef.current * 1.3);
    } else if (zoomCommand.action === "out") {
      zoomToAtAnchor(pxPerSecRef.current / 1.3);
    }
  }, [zoomCommand, fitTimeline, zoomToAtAnchor]);

  useEffect(() => {
    if (clips.length > 0 && !fittedRef.current) {
      fittedRef.current = true;
      fitTimeline();
    } else if (clips.length === 0) {
      fittedRef.current = false;
    }
  }, [clips.length, fitTimeline]);

  // Extract low-res filmstrip thumbnails per unique non-nested video asset.
  const assetSignature = useMemo(
    () =>
      Array.from(
        new Map(
          clips
            .filter((c) => !c.nestedId && c.asset.kind !== "image")
            .map((c) => [c.asset.id, c.asset]),
        ).values(),
      )
        .map((a) => `${a.id}:${a.url}`)
        .join("|"),
    [clips],
  );

  useEffect(() => {
    if (!clips.length) return;
    let cancelled = false;
    const uniqueAssets = Array.from(
      new Map(
        clips
          .filter((c) => !c.nestedId && c.asset.kind !== "image")
          .map((c) => [c.asset.id, c.asset]),
      ).values(),
    );

    for (const asset of uniqueAssets) {
      const cached = peekVideoFilmstrip(asset.id);
      if (cached) {
        setFilmstrips((prev) => (prev[asset.id] ? prev : { ...prev, [asset.id]: cached }));
        continue;
      }
      if (expiredIds.has(asset.id)) continue;
      void getVideoFilmstrip(asset.id, asset.url, asset.duration).then((frames) => {
        if (cancelled || !frames.length) return;
        setFilmstrips((prev) => (prev[asset.id] === frames ? prev : { ...prev, [asset.id]: frames }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [assetSignature, expiredIds]);

  // Decode audio waveform peaks once per unique music asset.
  useEffect(() => {
    if (!music) {
      setWaveform((prev) => (prev.length ? [] : prev));
      return;
    }
    const cached = peekAudioWaveform(music.id);
    if (cached) {
      setWaveform((prev) => (prev === cached ? prev : cached));
      return;
    }
    if (expiredIds.has(music.id)) {
      setWaveform((prev) => (prev.length ? [] : prev));
      return;
    }
    let cancelled = false;
    void getAudioWaveform(music.id, music.url).then((peaks) => {
      if (!cancelled) setWaveform(peaks);
    });
    return () => {
      cancelled = true;
    };
  }, [music?.id, music?.url, expiredIds]);

  // Decode waveform peaks once per unique SFX / voiceover asset.
  const sfxAssetSignature = useMemo(
    () =>
      Array.from(new Map(sfxClips.map((s) => [s.asset.id, s.asset])).values())
        .map((a) => `${a.id}:${a.url}`)
        .join("|"),
    [sfxClips],
  );

  useEffect(() => {
    if (!sfxClips.length) return;
    let cancelled = false;
    const uniqueAssets = Array.from(new Map(sfxClips.map((s) => [s.asset.id, s.asset])).values());
    for (const asset of uniqueAssets) {
      const cached = peekAudioWaveform(asset.id);
      if (cached) {
        setSfxWaveforms((prev) => (prev[asset.id] === cached ? prev : { ...prev, [asset.id]: cached }));
        continue;
      }
      if (expiredIds.has(asset.id)) continue;
      void getAudioWaveform(asset.id, asset.url).then((peaks) => {
        if (cancelled || !peaks.length) return;
        setSfxWaveforms((prev) => (prev[asset.id] === peaks ? prev : { ...prev, [asset.id]: peaks }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [sfxAssetSignature, expiredIds]);

  // Auto-scroll timeline horizontally to follow playhead while playing.
  useEffect(() => {
    if (!playing) return;
    const el = scrollRef.current;
    if (!el) return;
    const x = time * pxPerSec;
    const viewLeft = el.scrollLeft;
    const viewRight = viewLeft + el.clientWidth;
    if (x > viewRight - 48) {
      el.scrollLeft = Math.max(0, x - el.clientWidth * 0.25);
    } else if (x < viewLeft + 16) {
      el.scrollLeft = Math.max(0, x - 24);
    }
  }, [playing, time, pxPerSec]);

  const contentWidth = Math.max(viewportWidth, Math.ceil(safeTotal * pxPerSec) + 48);
  const step = useMemo(() => tickStep(pxPerSec), [pxPerSec]);
  const ticks = useMemo(() => {
    const count = Math.ceil(safeTotal / step) + 1;
    return Array.from({ length: Math.min(count, 400) }, (_, i) => i * step);
  }, [safeTotal, step]);

  // Collect snap target times: playhead + clip boundaries + SFX edges + ADJ edges + 0 + totalDuration.
  const snapTargets = useMemo(() => {
    const set = new Set<number>([0, Math.round(totalDuration * 100) / 100, Math.round(time * 100) / 100]);
    for (const item of timeline) {
      set.add(Math.round(item.offset * 100) / 100);
      set.add(Math.round(item.end * 100) / 100);
    }
    for (const sfx of sfxClips) {
      set.add(Math.round(sfx.start * 100) / 100);
      set.add(Math.round((sfx.start + sfxClipLength(sfx)) * 100) / 100);
    }
    for (const adj of adjustmentLayers) {
      set.add(Math.round(adj.start * 100) / 100);
      set.add(Math.round(adj.end * 100) / 100);
    }
    return Array.from(set);
  }, [timeline, sfxClips, adjustmentLayers, totalDuration, time]);

  const snapTime = useCallback(
    (candidate: number, excludeTimes?: number[]) => {
      const tolSec = SNAP_PX / pxPerSec;
      let best = candidate;
      let bestDist = tolSec;
      let snappedAt: number | null = null;
      for (const target of snapTargets) {
        if (excludeTimes?.some((ex) => Math.abs(ex - target) < 0.005)) continue;
        const dist = Math.abs(candidate - target);
        if (dist <= bestDist) {
          bestDist = dist;
          best = target;
          snappedAt = target;
        }
      }
      return { value: best, snappedAt };
    },
    [pxPerSec, snapTargets],
  );

  const selectedClip = useMemo(
    () =>
      selection?.kind === "clip"
        ? clips.find((c) => c.key === selection.key) ?? null
        : null,
    [selection, clips],
  );
  const selectedSfx = useMemo(
    () =>
      selection?.kind === "sfx"
        ? sfxClips.find((s) => s.id === selection.id) ?? null
        : null,
    [selection, sfxClips],
  );

  const clientXToTime = useCallback(
    (clientX: number) => {
      const area = trackAreaRef.current;
      if (!area) return 0;
      const rect = area.getBoundingClientRect();
      return clamp((clientX - rect.left) / pxPerSec, 0, Math.max(0, totalDuration));
    },
    [pxPerSec, totalDuration],
  );

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;

      if (drag.mode === "scrub") {
        onSeek(clientXToTime(event.clientX));
        return;
      }

      if (drag.mode === "track-reorder") {
        const el = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
        const header = el?.closest?.("[data-track-header]") as HTMLElement | null;
        const targetId = header?.getAttribute("data-track-header") ?? null;
        drag.targetTrackId = targetId && targetId !== drag.trackId ? targetId : null;
        setTrackDragState({ dragId: drag.trackId, overId: drag.targetTrackId });
        return;
      }

      if (!Number.isFinite(pxPerSec) || pxPerSec <= 0) return;
      const deltaSec = (event.clientX - drag.startX) / pxPerSec;
      if (!Number.isFinite(deltaSec)) return;

      if (drag.mode === "clip-start") {
        let nextStart = clamp(
          drag.origStart + deltaSec * drag.clipSpeed,
          0,
          drag.origEnd - MIN_CLIP_SEC,
        );
        const globalCandidate = drag.clipOffset + (nextStart - drag.origStart) / drag.clipSpeed;
        const { value: snappedGlobal, snappedAt } = snapTime(globalCandidate);
        if (snappedAt !== null) {
          nextStart = clamp(
            drag.origStart + (snappedGlobal - drag.clipOffset) * drag.clipSpeed,
            0,
            drag.origEnd - MIN_CLIP_SEC,
          );
        }
        setSnapGuideTime(snappedAt);
        onClipTrim(drag.clipKey, Math.round(nextStart * 100) / 100, drag.origEnd);
        return;
      }
      if (drag.mode === "clip-end") {
        let nextEnd = clamp(
          drag.origEnd + deltaSec * drag.clipSpeed,
          drag.origStart + MIN_CLIP_SEC,
          drag.assetDuration,
        );
        const globalEnd = drag.clipOffset + (nextEnd - drag.origStart) / drag.clipSpeed;
        const { value: snappedGlobal, snappedAt } = snapTime(globalEnd);
        if (snappedAt !== null) {
          nextEnd = clamp(
            drag.origStart + (snappedGlobal - drag.clipOffset) * drag.clipSpeed,
            drag.origStart + MIN_CLIP_SEC,
            drag.assetDuration,
          );
        }
        setSnapGuideTime(snappedAt);
        onClipTrim(drag.clipKey, drag.origStart, Math.round(nextEnd * 100) / 100);
        return;
      }
      if (drag.mode === "text-move") {
        const dur = drag.origEnd - drag.origStart;
        const maxStart = Math.max(0, totalDuration - dur);
        let nextStart = clamp(drag.origStart + deltaSec, 0, maxStart);
        const snapL = snapTime(nextStart);
        const snapR = snapTime(nextStart + dur);
        if (snapL.snappedAt !== null && (snapR.snappedAt === null || Math.abs(snapL.value - nextStart) <= Math.abs(snapR.value - (nextStart + dur)))) {
          nextStart = clamp(snapL.value, 0, maxStart);
          setSnapGuideTime(snapL.snappedAt);
        } else if (snapR.snappedAt !== null) {
          nextStart = clamp(snapR.value - dur, 0, maxStart);
          setSnapGuideTime(snapR.snappedAt);
        } else {
          setSnapGuideTime(null);
        }
        onLayerTiming(
          drag.layerId,
          Math.round(nextStart * 100) / 100,
          Math.round((nextStart + dur) * 100) / 100,
        );
        // Allow vertical dragging of a text block onto another text track.
        if (onLayerTrackChange) {
          const el = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
          const row = el?.closest?.("[data-track-row][data-track-kind='text']") as HTMLElement | null;
          const targetId = row?.getAttribute("data-track-row");
          if (targetId) onLayerTrackChange(drag.layerId, targetId);
        }
        return;
      }
      if (drag.mode === "text-start") {
        const raw = clamp(drag.origStart + deltaSec, 0, drag.origEnd - MIN_TEXT_SEC);
        const { value, snappedAt } = snapTime(raw);
        setSnapGuideTime(snappedAt);
        onLayerTiming(
          drag.layerId,
          Math.round(clamp(value, 0, drag.origEnd - MIN_TEXT_SEC) * 100) / 100,
          drag.origEnd,
        );
        return;
      }
      if (drag.mode === "text-end") {
        const maxEnd = Math.max(drag.origStart + MIN_TEXT_SEC, totalDuration);
        const raw = clamp(drag.origEnd + deltaSec, drag.origStart + MIN_TEXT_SEC, maxEnd);
        const { value, snappedAt } = snapTime(raw);
        setSnapGuideTime(snappedAt);
        onLayerTiming(
          drag.layerId,
          drag.origStart,
          Math.round(clamp(value, drag.origStart + MIN_TEXT_SEC, maxEnd) * 100) / 100,
        );
        return;
      }
      if (drag.mode === "overlay-move") {
        const dur = drag.origEnd - drag.origStart;
        const maxStart = Math.max(0, totalDuration - dur);
        let nextStart = clamp(drag.origStart + deltaSec, 0, maxStart);
        const snapL = snapTime(nextStart);
        const snapR = snapTime(nextStart + dur);
        if (snapL.snappedAt !== null && (snapR.snappedAt === null || Math.abs(snapL.value - nextStart) <= Math.abs(snapR.value - (nextStart + dur)))) {
          nextStart = clamp(snapL.value, 0, maxStart);
          setSnapGuideTime(snapL.snappedAt);
        } else if (snapR.snappedAt !== null) {
          nextStart = clamp(snapR.value - dur, 0, maxStart);
          setSnapGuideTime(snapR.snappedAt);
        } else {
          setSnapGuideTime(null);
        }
        onOverlayTiming?.(
          drag.overlayId,
          Math.round(nextStart * 100) / 100,
          Math.round((nextStart + dur) * 100) / 100,
        );
        return;
      }
      if (drag.mode === "overlay-start") {
        const raw = clamp(drag.origStart + deltaSec, 0, drag.origEnd - MIN_TEXT_SEC);
        const { value, snappedAt } = snapTime(raw);
        setSnapGuideTime(snappedAt);
        onOverlayTiming?.(
          drag.overlayId,
          Math.round(clamp(value, 0, drag.origEnd - MIN_TEXT_SEC) * 100) / 100,
          drag.origEnd,
        );
        return;
      }
      if (drag.mode === "overlay-end") {
        const maxEnd = Math.max(drag.origStart + MIN_TEXT_SEC, totalDuration);
        const raw = clamp(drag.origEnd + deltaSec, drag.origStart + MIN_TEXT_SEC, maxEnd);
        const { value, snappedAt } = snapTime(raw);
        setSnapGuideTime(snappedAt);
        onOverlayTiming?.(
          drag.overlayId,
          drag.origStart,
          Math.round(clamp(value, drag.origStart + MIN_TEXT_SEC, maxEnd) * 100) / 100,
        );
        return;
      }
      if (drag.mode === "keyframe-move") {
        const raw = clamp(drag.origTime + deltaSec, drag.layerStart, drag.layerEnd);
        const { value, snappedAt } = snapTime(raw);
        setSnapGuideTime(snappedAt);
        const nextTime = Math.round(clamp(value, drag.layerStart, drag.layerEnd) * 100) / 100;
        onKeyframeTime?.(drag.layerId, drag.keyframeId, nextTime);
        onSeek(nextTime);
        return;
      }
      if (drag.mode === "adj-move") {
        const dur = drag.origEnd - drag.origStart;
        const maxStart = Math.max(0, totalDuration - dur);
        let nextStart = clamp(drag.origStart + deltaSec, 0, maxStart);
        const exclude = [drag.origStart, drag.origEnd];
        const snapL = snapTime(nextStart, exclude);
        const snapR = snapTime(nextStart + dur, exclude);
        if (snapL.snappedAt !== null && (snapR.snappedAt === null || Math.abs(snapL.value - nextStart) <= Math.abs(snapR.value - (nextStart + dur)))) {
          nextStart = clamp(snapL.value, 0, maxStart);
          setSnapGuideTime(snapL.snappedAt);
        } else if (snapR.snappedAt !== null) {
          nextStart = clamp(snapR.value - dur, 0, maxStart);
          setSnapGuideTime(snapR.snappedAt);
        } else {
          setSnapGuideTime(null);
        }
        onAdjustmentTiming?.(
          drag.adjId,
          Math.round(nextStart * 100) / 100,
          Math.round((nextStart + dur) * 100) / 100,
        );
        return;
      }
      if (drag.mode === "adj-start") {
        const raw = clamp(drag.origStart + deltaSec, 0, drag.origEnd - MIN_TEXT_SEC);
        const { value, snappedAt } = snapTime(raw, [drag.origStart]);
        setSnapGuideTime(snappedAt);
        onAdjustmentTiming?.(
          drag.adjId,
          Math.round(clamp(value, 0, drag.origEnd - MIN_TEXT_SEC) * 100) / 100,
          drag.origEnd,
        );
        return;
      }
      if (drag.mode === "adj-end") {
        const maxEnd = Math.max(drag.origStart + MIN_TEXT_SEC, totalDuration);
        const raw = clamp(drag.origEnd + deltaSec, drag.origStart + MIN_TEXT_SEC, maxEnd);
        const { value, snappedAt } = snapTime(raw, [drag.origEnd]);
        setSnapGuideTime(snappedAt);
        onAdjustmentTiming?.(
          drag.adjId,
          drag.origStart,
          Math.round(clamp(value, drag.origStart + MIN_TEXT_SEC, maxEnd) * 100) / 100,
        );
        return;
      }
      if (drag.mode === "adj-kf-move") {
        const raw = clamp(drag.origTime + deltaSec, drag.adjStart, drag.adjEnd);
        const { value, snappedAt } = snapTime(raw);
        setSnapGuideTime(snappedAt);
        const nextTime = Math.round(clamp(value, drag.adjStart, drag.adjEnd) * 100) / 100;
        onAdjustmentKeyframeTime?.(drag.adjId, drag.keyframeId, nextTime);
        onSeek(nextTime);
        return;
      }
      if (drag.mode === "overlay-kf-move") {
        const raw = clamp(drag.origTime + deltaSec, drag.overlayStart, drag.overlayEnd);
        const { value, snappedAt } = snapTime(raw);
        setSnapGuideTime(snappedAt);
        const nextTime = Math.round(clamp(value, drag.overlayStart, drag.overlayEnd) * 100) / 100;
        onOverlayKeyframeTime?.(drag.overlayId, drag.keyframeId, nextTime);
        onSeek(nextTime);
        return;
      }
      if (drag.mode === "clip-kf-move") {
        const rawGlobal = clamp(
          drag.clipOffset + drag.origTime + deltaSec,
          drag.clipOffset,
          drag.clipOffset + drag.clipLength,
        );
        const { value, snappedAt } = snapTime(rawGlobal);
        setSnapGuideTime(snappedAt);
        const nextGlobal = clamp(value, drag.clipOffset, drag.clipOffset + drag.clipLength);
        const nextLocal = Math.round((nextGlobal - drag.clipOffset) * 100) / 100;
        onClipKeyframeTime?.(drag.clipKey, drag.keyframeId, nextLocal);
        onSeek(nextGlobal);
        return;
      }
      if (drag.mode === "extra-video-kf-move") {
        const rawGlobal = clamp(
          drag.clipStart + drag.origTime + deltaSec,
          drag.clipStart,
          drag.clipStart + drag.clipLength,
        );
        const { value, snappedAt } = snapTime(rawGlobal);
        setSnapGuideTime(snappedAt);
        const nextGlobal = clamp(value, drag.clipStart, drag.clipStart + drag.clipLength);
        const nextLocal = Math.round((nextGlobal - drag.clipStart) * 100) / 100;
        onExtraVideoKeyframeTime?.(drag.clipId, drag.keyframeId, nextLocal);
        onSeek(nextGlobal);
        return;
      }
      if (drag.mode === "transition-duration") {
        const delta = drag.edge === "right" ? deltaSec : -deltaSec;
        const nextDuration = Math.round(clamp(drag.origDuration + delta, 0.15, MAX_TRANSITION) * 20) / 20;
        setSnapGuideTime(null);
        onTransitionChange?.(drag.clipKey, {
          type: drag.type,
          duration: nextDuration,
          easing: drag.easing ?? "easeInOutCubic",
          bezier: drag.bezier,
        });
        return;
      }
      if (drag.mode === "music-offset") {
        if (drag.musicDuration <= 0.1) return;
        let nextOffset = drag.origOffset - deltaSec;
        nextOffset = ((nextOffset % drag.musicDuration) + drag.musicDuration) % drag.musicDuration;
        setSnapGuideTime(null);
        onMusicOffset(Math.round(nextOffset * 100) / 100);
        return;
      }
      if (drag.mode === "clip-reorder") {
        const dx = Math.abs(event.clientX - drag.startX);
        if (!drag.active && dx < 6) return;
        drag.active = true;
        const scroller = scrollRef.current;
        if (scroller) {
          const rect = scroller.getBoundingClientRect();
          if (event.clientX > rect.right - 36) scroller.scrollLeft += 14;
          else if (event.clientX < rect.left + 36) scroller.scrollLeft = Math.max(0, scroller.scrollLeft - 14);
        }
        const tNow = clientXToTime(event.clientX);
        const items = timelineRef.current;
        let slot = items.length;
        for (let i = 0; i < items.length; i++) {
          const mid = items[i].offset + items[i].length / 2;
          if (tNow < mid) {
            slot = i;
            break;
          }
        }
        drag.insertSlot = slot;
        setReorderState((prev) =>
          prev && prev.clipKey === drag.clipKey && prev.insertSlot === slot
            ? prev
            : { clipKey: drag.clipKey, insertSlot: slot },
        );
        return;
      }
      if (drag.mode === "sfx-move") {
        const scroller = scrollRef.current;
        if (scroller) {
          const rect = scroller.getBoundingClientRect();
          if (event.clientX > rect.right - 36) scroller.scrollLeft += 14;
          else if (event.clientX < rect.left + 36) scroller.scrollLeft = Math.max(0, scroller.scrollLeft - 14);
        }
        const dur = Math.max(0.05, drag.origTrimEnd - drag.origTrimStart);
        const maxStart = Math.max(0, totalDuration - 0.1);
        let nextStart = clamp(drag.origStart + deltaSec, 0, maxStart);
        const exclude = [drag.origStart, drag.origStart + dur];
        const snapL = snapTime(nextStart, exclude);
        const snapR = snapTime(nextStart + dur, exclude);
        if (
          snapL.snappedAt !== null &&
          (snapR.snappedAt === null ||
            Math.abs(snapL.value - nextStart) <= Math.abs(snapR.value - (nextStart + dur)))
        ) {
          nextStart = clamp(snapL.value, 0, maxStart);
          setSnapGuideTime(snapL.snappedAt);
        } else if (snapR.snappedAt !== null) {
          nextStart = clamp(snapR.value - dur, 0, maxStart);
          setSnapGuideTime(snapR.snappedAt);
        } else {
          setSnapGuideTime(null);
        }
        onSfxTiming?.(
          drag.sfxId,
          Math.round(nextStart * 100) / 100,
          drag.origTrimStart,
          drag.origTrimEnd,
        );
        return;
      }
      if (drag.mode === "sfx-start") {
        const maxTrimDelta = drag.origTrimEnd - drag.origTrimStart - MIN_CLIP_SEC;
        const clampedDelta = clamp(deltaSec, -Math.min(drag.origStart, drag.origTrimStart), maxTrimDelta);
        let nextStart = drag.origStart + clampedDelta;
        let nextTrimStart = drag.origTrimStart + clampedDelta;
        const { value: snappedStart, snappedAt } = snapTime(nextStart);
        if (snappedAt !== null) {
          const sd = snappedStart - drag.origStart;
          if (sd >= -Math.min(drag.origStart, drag.origTrimStart) && sd <= maxTrimDelta) {
            nextStart = snappedStart;
            nextTrimStart = drag.origTrimStart + sd;
          }
        }
        setSnapGuideTime(snappedAt);
        onSfxTiming?.(
          drag.sfxId,
          Math.round(Math.max(0, nextStart) * 100) / 100,
          Math.round(Math.max(0, nextTrimStart) * 100) / 100,
          drag.origTrimEnd,
        );
        return;
      }
      if (drag.mode === "sfx-end") {
        let nextTrimEnd = clamp(
          drag.origTrimEnd + deltaSec,
          drag.origTrimStart + MIN_CLIP_SEC,
          drag.assetDuration,
        );
        const globalEnd = drag.origStart + (nextTrimEnd - drag.origTrimStart);
        const { value: snappedEnd, snappedAt } = snapTime(globalEnd);
        if (snappedAt !== null) {
          nextTrimEnd = clamp(
            drag.origTrimStart + (snappedEnd - drag.origStart),
            drag.origTrimStart + MIN_CLIP_SEC,
            drag.assetDuration,
          );
        }
        setSnapGuideTime(snappedAt);
        onSfxTiming?.(
          drag.sfxId,
          drag.origStart,
          drag.origTrimStart,
          Math.round(nextTrimEnd * 100) / 100,
        );
        return;
      }
      if (drag.mode === "extra-video-move") {
        const len = Math.max(0.1, (drag.origTrimEnd - drag.origTrimStart) / drag.speed);
        const maxStart = Math.max(0, totalDuration - 0.1);
        let nextStart = clamp(drag.origStart + deltaSec, 0, maxStart);
        const snapL = snapTime(nextStart);
        const snapR = snapTime(nextStart + len);
        if (snapL.snappedAt !== null && (snapR.snappedAt === null || Math.abs(snapL.value - nextStart) <= Math.abs(snapR.value - (nextStart + len)))) {
          nextStart = clamp(snapL.value, 0, maxStart);
          setSnapGuideTime(snapL.snappedAt);
        } else if (snapR.snappedAt !== null) {
          nextStart = clamp(snapR.value - len, 0, maxStart);
          setSnapGuideTime(snapR.snappedAt);
        } else {
          setSnapGuideTime(null);
        }
        let targetTrackId = drag.origTrackId;
        const el = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
        const row = el?.closest?.("[data-track-row][data-track-kind='video']") as HTMLElement | null;
        const hoveredId = row?.getAttribute("data-track-row");
        if (hoveredId && hoveredId !== PRIMARY_VIDEO_TRACK_ID) {
          targetTrackId = hoveredId;
          drag.origTrackId = hoveredId;
        }
        onExtraVideoTiming?.(
          drag.clipId,
          Math.round(nextStart * 100) / 100,
          drag.origTrimStart,
          drag.origTrimEnd,
          targetTrackId,
        );
        return;
      }
      if (drag.mode === "extra-video-start") {
        const maxTrimDelta = drag.origTrimEnd - drag.origTrimStart - MIN_CLIP_SEC;
        const trimDelta = clamp(deltaSec * drag.speed, -Math.min(drag.origStart * drag.speed, drag.origTrimStart), maxTrimDelta);
        const nextTrimStart = drag.origTrimStart + trimDelta;
        const nextStart = drag.origStart + trimDelta / drag.speed;
        onExtraVideoTiming?.(
          drag.clipId,
          Math.round(Math.max(0, nextStart) * 100) / 100,
          Math.round(Math.max(0, nextTrimStart) * 100) / 100,
          drag.origTrimEnd,
        );
        return;
      }
      if (drag.mode === "extra-video-end") {
        const nextTrimEnd = clamp(
          drag.origTrimEnd + deltaSec * drag.speed,
          drag.origTrimStart + MIN_CLIP_SEC,
          drag.assetDuration,
        );
        onExtraVideoTiming?.(
          drag.clipId,
          drag.origStart,
          drag.origTrimStart,
          Math.round(nextTrimEnd * 100) / 100,
        );
        return;
      }
    };

    const onUp = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      setSnapGuideTime(null);
      setReorderState(null);
      setTrackDragState(null);
      if (drag?.mode === "clip-reorder" && drag.active) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
        const { fromIndex, insertSlot } = drag;
        const toIndex = insertSlot > fromIndex ? insertSlot - 1 : insertSlot;
        if (onClipReorder && toIndex !== fromIndex) {
          onClipReorder(fromIndex, toIndex);
        }
      }
      if (drag?.mode === "track-reorder" && drag.targetTrackId && onReorderTracks) {
        onReorderTracks(drag.trackId, drag.targetTrackId);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [clientXToTime, pxPerSec, snapTime, totalDuration, onClipTrim, onClipReorder, onClipKeyframeTime, onExtraVideoKeyframeTime, onLayerTiming, onLayerTrackChange, onOverlayTiming, onOverlayKeyframeTime, onOverlayTrackChange, onAdjustmentTiming, onAdjustmentKeyframeTime, onKeyframeTime, onMusicOffset, onSfxTiming, onExtraVideoTiming, onReorderTracks, onTransitionChange, onSeek]);

  // Compute waveform bars shifted by musicOffset across the visible project duration.
  const displayedBars = useMemo(() => {
    if (!music || !waveform.length || music.duration <= 0.05) return [];
    const barCount = clamp(Math.round((safeTotal * pxPerSec) / 5), 24, 240);
    const out: number[] = [];
    for (let i = 0; i < barCount; i++) {
      const t = (i / barCount) * safeTotal;
      const looped = ((musicOffset + t) % music.duration + music.duration) % music.duration;
      const idx = Math.min(waveform.length - 1, Math.floor((looped / music.duration) * waveform.length));
      // Modulate gently by fade-in / fade-out envelope so fades are visually obvious.
      let env = 1;
      if (musicFadeIn > 0.05 && t < musicFadeIn) env = Math.min(env, clamp(t / musicFadeIn, 0.15, 1));
      if (musicFadeOut > 0.05 && t > safeTotal - musicFadeOut) {
        env = Math.min(env, clamp((safeTotal - t) / musicFadeOut, 0.15, 1));
      }
      out.push(Math.max(0.08, waveform[idx] * env));
    }
    return out;
  }, [music, waveform, safeTotal, pxPerSec, musicOffset, musicFadeIn, musicFadeOut]);

  const canDuplicate =
    (selection?.kind === "clip" && clips.length < MAX_CLIPS) ||
    selection?.kind === "text" ||
    selection?.kind === "adjustment" ||
    selection?.kind === "sfx";
  const canDelete =
    selection?.kind === "clip" ||
    selection?.kind === "extraVideo" ||
    selection?.kind === "text" ||
    selection?.kind === "adjustment" ||
    selection?.kind === "music" ||
    selection?.kind === "sfx";

  const isClipMuted = selectedClip
    ? Boolean(selectedClip.muted || (selectedClip.volume ?? 1) <= 0.001)
    : selectedSfx
      ? Boolean(selectedSfx.muted || selectedSfx.volume <= 0.001)
      : false;
  const playheadX = clamp(time, 0, Math.max(0, totalDuration)) * pxPerSec;
  const zoomPercent = Math.round((pxPerSec / 64) * 100);

  return (
    <section
      aria-label="Timeline"
      className="flex h-full min-h-0 flex-col border-t border-line bg-surface select-none"
    >
      {/* Nested Sequence Breadcrumb Bar */}
      {activeSequenceName && onExitNest && (
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-teal-500/30 bg-teal-500/10 px-2.5 sm:px-3">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={onExitNest}
              className="focus-ring inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-teal-600 transition hover:bg-teal-500/15 dark:text-teal-300 cursor-pointer"
            >
              <LucideChevronLeft className="h-3.5 w-3.5" />
              <span>Main Sequence</span>
            </button>
            <span className="text-muted">›</span>
            <span className="flex min-w-0 items-center gap-1.5 truncate text-ink">
              <span className="text-[9.5px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-300">
                NEST
              </span>
              <span className="truncate">{activeSequenceName}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onExitNest}
            className="focus-ring shrink-0 rounded-md border border-teal-500/40 bg-surface px-2 py-0.5 text-[10.5px] font-semibold text-teal-700 transition hover:bg-teal-500/15 dark:text-teal-200 cursor-pointer"
          >
            {isId ? "Selesai" : "Done"}
          </button>
        </div>
      )}

      {/* Timeline Action Toolbar */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-2.5 sm:px-3">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={onSplit}
            disabled={!canSplit || !clips.length}
            title={splitReason ?? t("studio.splitHint")}
            className="focus-ring inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-transparent px-2 text-[11.5px] font-semibold text-ink whitespace-nowrap transition hover:border-line hover:bg-ink/[0.05] disabled:opacity-35 cursor-pointer"
          >
            <ScissorsIcon className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t("studio.split")}</span>
          </button>

          <button
            type="button"
            onClick={onDuplicate}
            disabled={!canDuplicate}
            title={t("studio.duplicate")}
            className="focus-ring inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-transparent px-2 text-[11.5px] font-semibold text-ink whitespace-nowrap transition hover:border-line hover:bg-ink/[0.05] disabled:opacity-35 cursor-pointer"
          >
            <CopyIcon className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t("studio.duplicate")}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            disabled={!selectedClip && !selectedSfx && !clips.length}
            title={isClipMuted ? t("studio.unmuteClip") : t("studio.muteClip")}
            className={`focus-ring inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-transparent px-2 text-[11.5px] font-semibold whitespace-nowrap transition hover:border-line hover:bg-ink/[0.05] disabled:opacity-35 cursor-pointer ${
              isClipMuted ? "text-amber-500" : "text-ink"
            }`}
          >
            {isClipMuted ? (
              <VolumeMuteIcon className="h-3.5 w-3.5" />
            ) : (
              <VolumeIcon className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">
              {isClipMuted ? t("studio.unmuteClip") : t("studio.muteClip")}
            </span>
          </button>

          <button
            type="button"
            onClick={onDelete}
            disabled={!canDelete}
            title={t("studio.delete")}
            className="focus-ring inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-transparent px-2 text-[11.5px] font-semibold text-ink whitespace-nowrap transition hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-500 disabled:opacity-35 cursor-pointer"
          >
            <TrashIcon className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">{t("studio.delete")}</span>
          </button>

          {(onAddAdjustment || (onNestSelected && !activeSequenceName)) && (
            <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-line" />
          )}

          {onOpenCaptions && (
            <button
              type="button"
              onClick={onOpenCaptions}
              disabled={!clips.length && !sfxClips.length && !extraVideoClips.length}
              title={
                isId
                  ? "Auto-Caption speech-to-text dari audio timeline"
                  : "Speech-to-text auto-captions from timeline audio"
              }
              className="focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-accent/35 bg-accent/10 px-2 text-[11px] font-semibold text-accent whitespace-nowrap transition hover:bg-accent/20 disabled:opacity-35 cursor-pointer"
            >
              <Captions className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{isId ? "Caption" : "Captions"}</span>
            </button>
          )}

          {onAddAdjustment && (
            <button
              type="button"
              onClick={onAddAdjustment}
              disabled={!clips.length}
              title={isId ? "Tambah Adjustment Layer" : "Add Adjustment Layer"}
              className="focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/10 px-2 text-[11px] font-semibold text-violet-600 whitespace-nowrap transition hover:bg-violet-500/20 disabled:opacity-35 dark:text-violet-300 cursor-pointer"
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Adj</span>
            </button>
          )}

          {onNestSelected && !activeSequenceName && (
            <button
              type="button"
              onClick={onNestSelected}
              disabled={selectedClipKeys.length < 1 && selection?.kind !== "clip"}
              title={
                isId
                  ? "Gabungkan klip terpilih ke dalam Nest (Shift+Klik untuk pilih lebih dari 1)"
                  : "Nest selected clip(s) (Shift+click to select multiple)"
              }
              className="focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-teal-500/35 bg-teal-500/10 px-2 text-[11px] font-semibold text-teal-700 whitespace-nowrap transition hover:bg-teal-500/20 disabled:opacity-35 dark:text-teal-300 cursor-pointer"
            >
              <FolderInput className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {selectedClipKeys.length >= 2
                  ? `Nest (${selectedClipKeys.length})`
                  : "Nest"}
              </span>
            </button>
          )}
          {onAddTrack && (
            <>
              <button
                type="button"
                onClick={() => onAddTrack("video")}
                title={isId ? "Tambah Track Video Baru" : "Add Video Track"}
                className="focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-line bg-paper px-2 text-[11px] font-semibold text-ink whitespace-nowrap transition hover:border-accent hover:text-accent cursor-pointer"
              >
                <PlusIcon className="h-3 w-3" />
                <span>Video</span>
              </button>
              <button
                type="button"
                onClick={() => onAddTrack("text")}
                title={isId ? "Tambah Track Teks Baru" : "Add Text Track"}
                className="focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-line bg-paper px-2 text-[11px] font-semibold text-ink whitespace-nowrap transition hover:border-accent hover:text-accent cursor-pointer"
              >
                <PlusIcon className="h-3 w-3" />
                <span>{isId ? "Teks" : "Text"}</span>
              </button>
            </>
          )}
        </div>

        {/* Zoom & Fit Controls */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => zoomToAtAnchor(pxPerSec / 1.3)}
            disabled={pxPerSec <= MIN_PX_PER_SEC}
            title={`${t("studio.zoomOut")} (-)`}
            aria-label={t("studio.zoomOut")}
            className="focus-ring grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-ink/[0.06] hover:text-ink disabled:opacity-30 cursor-pointer"
          >
            <ZoomOutIcon className="h-3.5 w-3.5" />
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            aria-label={isId ? "Zoom timeline" : "Timeline zoom"}
            title={isId ? "Geser untuk zoom timeline (Ctrl+Scroll)" : "Drag to zoom timeline (Ctrl/Cmd+Scroll)"}
            value={Math.round(
              (Math.log(pxPerSec / MIN_PX_PER_SEC) /
                Math.log(MAX_PX_PER_SEC / MIN_PX_PER_SEC)) *
                100,
            )}
            onChange={(e) => {
              const pct = Number(e.target.value) / 100;
              const nextPx =
                MIN_PX_PER_SEC * Math.pow(MAX_PX_PER_SEC / MIN_PX_PER_SEC, pct);
              zoomToAtAnchor(nextPx);
            }}
            className="hidden h-1 w-16 cursor-pointer accent-accent sm:inline-block"
          />
          <span className="hidden w-10 text-center font-mono text-[10.5px] tabular-nums text-muted md:inline">
            {zoomPercent}%
          </span>
          <button
            type="button"
            onClick={() => zoomToAtAnchor(pxPerSec * 1.3)}
            disabled={pxPerSec >= MAX_PX_PER_SEC}
            title={`${t("studio.zoomIn")} (+)`}
            aria-label={t("studio.zoomIn")}
            className="focus-ring grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-ink/[0.06] hover:text-ink disabled:opacity-30 cursor-pointer"
          >
            <ZoomInIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={fitTimeline}
            title={`${t("studio.fit")} (0 / Shift+Z)`}
            className="focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-line bg-paper px-2 text-[10.5px] font-semibold text-ink whitespace-nowrap transition hover:border-line-strong cursor-pointer"
          >
            <FitIcon className="h-3 w-3" />
            <span>{t("studio.fit")}</span>
          </button>
          {onOpenShortcuts && (
            <button
              type="button"
              onClick={onOpenShortcuts}
              title={isId ? "Pintasan keyboard (?)" : "Keyboard shortcuts (?)"}
              aria-label={isId ? "Pintasan keyboard" : "Keyboard shortcuts"}
              className="focus-ring grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-line bg-paper text-muted transition hover:border-line-strong hover:text-ink cursor-pointer"
            >
              <KeyboardIcon className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Multi-Track Body */}
      <div className="flex min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-paper">
        {/* Sticky Left Track Labels */}
        <div className="sticky left-0 z-10 flex w-[112px] shrink-0 flex-col border-r border-line bg-surface sm:w-[144px]">
          <div className="h-6 shrink-0 border-b border-line" />
          {(adjustmentLayers.length > 0 || Boolean(onAddAdjustment)) && (
            <div className="flex h-8 shrink-0 items-center justify-between gap-1 border-b border-line/70 px-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-violet-500 sm:h-9 sm:px-2">
              <span className="flex min-w-0 items-center gap-1">
                <Layers className="h-3 w-3 shrink-0" />
                <span className="truncate">ADJ</span>
              </span>
              {onAddAdjustment && (
                <button
                  type="button"
                  onClick={onAddAdjustment}
                  disabled={!clips.length}
                  title={isId ? "Tambah Adjustment Layer" : "Add Adjustment Layer"}
                  aria-label={isId ? "Tambah Adjustment Layer" : "Add Adjustment Layer"}
                  className="focus-ring grid h-5 w-5 shrink-0 place-items-center rounded text-muted transition hover:bg-violet-500/15 hover:text-violet-500 disabled:opacity-30 cursor-pointer"
                >
                  <PlusIcon className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
          {displayTracks.map((track, visIdx) => {
            const isPrimaryVideo = track.id === PRIMARY_VIDEO_TRACK_ID;
            const isExtraVideo = track.kind === "video" && !isPrimaryVideo;
            const isPrimary =
              track.id === PRIMARY_VIDEO_TRACK_ID ||
              track.id === PRIMARY_OVERLAY_TRACK_ID ||
              track.id === PRIMARY_TEXT_TRACK_ID;
            const heightCls = isPrimaryVideo
              ? "h-12 sm:h-14"
              : isExtraVideo
                ? "h-10 sm:h-11"
                : "h-9 sm:h-10";
            const isDropTarget = trackDragState?.overId === track.id;
            const isDraggingThis = trackDragState?.dragId === track.id;
            const accentText =
              track.kind === "video"
                ? "text-sky-500"
                : track.kind === "text"
                  ? "text-accent"
                  : "text-amber-500";
            return (
              <div
                key={track.id}
                data-track-header={track.id}
                className={`group relative flex ${heightCls} shrink-0 items-center justify-between gap-0.5 border-b border-line/70 px-1 text-[10px] font-semibold transition-colors sm:px-1.5 ${
                  isDropTarget ? "border-t-2 border-t-accent bg-accent/10" : ""
                } ${isDraggingThis ? "opacity-45" : ""} ${track.hidden ? "opacity-55" : ""}`}
              >
                <div className="flex min-w-0 items-center gap-0.5">
                  {onReorderTracks && (
                    <span
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        dragRef.current = {
                          mode: "track-reorder",
                          trackId: track.id,
                          targetTrackId: null,
                        };
                        setTrackDragState({ dragId: track.id, overId: null });
                        event.preventDefault();
                      }}
                      title={isId ? "Geser untuk tukar posisi layer" : "Drag to reorder layer"}
                      className="grid h-5 w-4 shrink-0 cursor-ns-resize touch-none place-items-center text-muted hover:text-ink"
                    >
                      <GripVertical className="h-3 w-3" />
                    </span>
                  )}
                  <span className={`shrink-0 ${accentText}`}>
                    {track.kind === "video" ? (
                      <FilmIcon className="h-3 w-3" />
                    ) : track.kind === "text" ? (
                      <TypeIcon className="h-3 w-3" />
                    ) : (
                      <StickerIcon className="h-3 w-3" />
                    )}
                  </span>
                  <span className="truncate uppercase tracking-[0.04em] text-ink">
                    {track.label}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  {isExtraVideo && onExtraVideoAdd && (
                    <button
                      type="button"
                      onClick={() => onExtraVideoAdd(track.id)}
                      title={isId ? "Tambah video ke track ini" : "Add video to track"}
                      aria-label="Add video to track"
                      className="focus-ring grid h-4 w-4 place-items-center rounded text-muted transition hover:bg-sky-500/15 hover:text-sky-500 cursor-pointer"
                    >
                      <PlusIcon className="h-2.5 w-2.5" />
                    </button>
                  )}
                  {onMoveTrack && (
                    <span className="hidden flex-col sm:flex">
                      <button
                        type="button"
                        disabled={visIdx === 0}
                        onClick={() => onMoveTrack(track.id, "up")}
                        aria-label="Move layer up"
                        className="focus-ring grid h-2.5 w-3.5 place-items-center text-muted hover:text-ink disabled:opacity-20 cursor-pointer"
                      >
                        <LucideChevronUp className="h-2.5 w-2.5" />
                      </button>
                      <button
                        type="button"
                        disabled={visIdx === displayTracks.length - 1}
                        onClick={() => onMoveTrack(track.id, "down")}
                        aria-label="Move layer down"
                        className="focus-ring grid h-2.5 w-3.5 place-items-center text-muted hover:text-ink disabled:opacity-20 cursor-pointer"
                      >
                        <LucideChevronDown className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  )}
                  {onToggleTrackHidden && (
                    <button
                      type="button"
                      onClick={() => onToggleTrackHidden(track.id)}
                      title={track.hidden ? "Tampilkan track" : "Sembunyikan track"}
                      aria-label={track.hidden ? "Show track" : "Hide track"}
                      className="focus-ring grid h-4 w-4 place-items-center rounded text-muted transition hover:text-ink cursor-pointer"
                    >
                      {track.hidden ? (
                        <EyeOff className="h-2.5 w-2.5 text-amber-500" />
                      ) : (
                        <Eye className="h-2.5 w-2.5" />
                      )}
                    </button>
                  )}
                  {!isPrimary && onDeleteTrack && (
                    <button
                      type="button"
                      onClick={() => onDeleteTrack(track.id)}
                      title={isId ? "Hapus track" : "Delete track"}
                      aria-label="Delete track"
                      className="focus-ring grid h-4 w-4 place-items-center rounded text-muted transition hover:text-red-500 cursor-pointer"
                    >
                      <TrashIcon className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-line/70 px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted sm:h-10">
            <MusicIcon className="h-3 w-3 shrink-0" />
            <span className="truncate">{t("studio.trackAudio")}</span>
          </div>
          <div className="flex h-9 shrink-0 items-center justify-between gap-1 px-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted sm:h-10 sm:px-2">
            <span className={`flex min-w-0 items-center gap-1 ${sfxMuted ? "text-amber-500" : ""}`}>
              <MicIcon className="h-3 w-3 shrink-0" />
              <span className="truncate">SFX/VO</span>
            </span>
            <span className="flex shrink-0 items-center gap-0.5">
              {onToggleSfxMute && (
                <button
                  type="button"
                  onClick={onToggleSfxMute}
                  title={
                    sfxMuted
                      ? isId
                        ? "Aktifkan lane SFX/VO"
                        : "Unmute SFX/VO lane"
                      : isId
                        ? "Bisukan lane SFX/VO"
                        : "Mute SFX/VO lane"
                  }
                  aria-label={sfxMuted ? "Unmute SFX/VO lane" : "Mute SFX/VO lane"}
                  className={`focus-ring grid h-5 w-5 place-items-center rounded transition hover:bg-ink/[0.08] cursor-pointer ${
                    sfxMuted ? "text-amber-500" : "text-muted hover:text-ink"
                  }`}
                >
                  {sfxMuted ? (
                    <VolumeMuteIcon className="h-3 w-3" />
                  ) : (
                    <VolumeIcon className="h-3 w-3" />
                  )}
                </button>
              )}
              {onAddSfx && (
                <button
                  type="button"
                  onClick={onAddSfx}
                  title={isId ? "Tambah SFX / Voiceover" : "Add VO / SFX"}
                  aria-label={isId ? "Tambah SFX / Voiceover" : "Add VO / SFX"}
                  className="focus-ring grid h-5 w-5 place-items-center rounded text-muted transition hover:bg-ink/[0.08] hover:text-accent cursor-pointer"
                >
                  <PlusIcon className="h-3 w-3" />
                </button>
              )}
            </span>
          </div>
        </div>

        {/* Scrollable Track Area */}
        <div
          ref={scrollRef}
          onDragOver={(event) => {
            const types = event.dataTransfer.types;
            if (onTransitionChange && types.includes(TRANSITION_DRAG_TYPE)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
              if (!transitionDragActive) setTransitionDragActive(true);
              return;
            }
            if (!onDropMediaAsset || !types.includes(MEDIA_LIBRARY_DRAG_TYPE)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            const el = (event.target as HTMLElement | null)?.closest("[data-track-kind]");
            const next: "video" | "overlay" =
              el?.getAttribute("data-track-kind") === "overlay" ? "overlay" : "video";
            if (mediaDropTarget !== next) setMediaDropTarget(next);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setMediaDropTarget(null);
              setTransitionDragActive(false);
              setTransitionDropClipKey(null);
            }
          }}
          onDrop={(event) => {
            const types = event.dataTransfer.types;
            if (onTransitionChange && types.includes(TRANSITION_DRAG_TYPE)) {
              event.preventDefault();
              event.stopPropagation();
              const raw = event.dataTransfer.getData(TRANSITION_DRAG_TYPE);
              const hoveredKey = transitionDropClipKey;
              setTransitionDragActive(false);
              setTransitionDropClipKey(null);
              if (hoveredKey) {
                applyDroppedTransition(hoveredKey, raw);
                return;
              }
              const dropTime = clientXToTime(event.clientX);
              let nearest: { clipKey: string; distPx: number } | null = null;
              for (const it of timeline) {
                if (it.index === 0) continue;
                const seamCenter = it.offset + it.transitionIn / 2;
                const distPx = Math.abs(dropTime - seamCenter) * pxPerSec;
                const maxDist = Math.max(44, (it.transitionIn * pxPerSec) / 2 + 24);
                if (distPx <= maxDist && (!nearest || distPx < nearest.distPx)) {
                  nearest = { clipKey: it.clip.key, distPx };
                }
              }
              if (nearest) {
                applyDroppedTransition(nearest.clipKey, raw);
              }
              return;
            }
            if (!onDropMediaAsset || !types.includes(MEDIA_LIBRARY_DRAG_TYPE)) return;
            event.preventDefault();
            event.stopPropagation();
            const raw = event.dataTransfer.getData(MEDIA_LIBRARY_DRAG_TYPE);
            const target: "video" | "overlay" = mediaDropTarget ?? "video";
            setMediaDropTarget(null);
            if (!raw) return;
            try {
              const asset = JSON.parse(raw) as MediaAsset;
              if (!asset?.id || !asset?.url) return;
              const dropTime = clientXToTime(event.clientX);
              onDropMediaAsset(
                asset,
                target === "overlay" && asset.kind === "image" ? "overlay" : "video",
                dropTime,
              );
            } catch {
              // ignore malformed payload
            }
          }}
          className={`relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden transition ${
            mediaDropTarget || transitionDragActive ? "ring-2 ring-inset ring-accent/70 bg-accent/[0.04]" : ""
          }`}
        >
          {mediaDropTarget && (
            <div className="pointer-events-none sticky left-2 top-2 z-30 inline-flex rounded-md border border-accent/60 bg-surface/95 px-2.5 py-1 text-[10.5px] font-semibold text-accent shadow-md">
              {mediaDropTarget === "overlay"
                ? "Lepaskan untuk tambah ke Track Gambar / Overlay"
                : "Lepaskan untuk tambah ke Timeline Utama"}
            </div>
          )}
          {transitionDragActive && (
            <div className="pointer-events-none sticky left-2 top-2 z-30 inline-flex rounded-md border border-accent/70 bg-surface/95 px-2.5 py-1 text-[10.5px] font-semibold text-accent shadow-md">
              {isId
                ? "Lepaskan transisi di potongan antara dua klip"
                : "Drop transition on any cut between clips"}
            </div>
          )}
          <div
            ref={trackAreaRef}
            style={{ width: contentWidth }}
            className="relative flex flex-col"
          >
            {/* Ruler (click/drag to scrub) */}
            <div
              role="slider"
              tabIndex={clips.length > 0 ? 0 : -1}
              aria-label={t("preview.seek")}
              aria-valuemin={0}
              aria-valuemax={Number(safeTotal.toFixed(2))}
              aria-valuenow={Number(time.toFixed(2))}
              onPointerDown={(event) => {
                if (!clips.length) return;
                dragRef.current = { mode: "scrub" };
                onSeek(clientXToTime(event.clientX));
                event.preventDefault();
              }}
              className="relative h-6 shrink-0 cursor-ew-resize touch-none border-b border-line bg-surface/60"
            >
              {ticks.map((tick) => {
                const x = tick * pxPerSec;
                return (
                  <div
                    key={tick}
                    style={{ left: x }}
                    className="pointer-events-none absolute top-0 bottom-0 flex flex-col justify-between"
                  >
                    <span className="pl-1 pt-0.5 font-mono text-[9.5px] leading-none tabular-nums text-muted/85">
                      {formatTime(tick, step < 1)}
                    </span>
                    <span className="h-1.5 w-px bg-line-strong" />
                  </div>
                );
              })}
            </div>

            {/* Adjustment Layer Track */}
            {(adjustmentLayers.length > 0 || Boolean(onAddAdjustment)) && (
              <div className="relative h-8 shrink-0 border-b border-line/60 bg-paper sm:h-9">
                {adjustmentLayers.length === 0 && clips.length > 0 && onAddAdjustment && (
                  <button
                    type="button"
                    onClick={onAddAdjustment}
                    className="focus-ring absolute left-2 top-1 bottom-1 inline-flex items-center gap-1 rounded-md border border-dashed border-violet-500/40 px-2 text-[10px] font-medium text-muted transition hover:border-violet-500 hover:text-violet-500 cursor-pointer"
                  >
                    <PlusIcon className="h-3 w-3" />{" "}
                    {isId ? "Tambah Adjustment Layer" : "Add Adjustment Layer"}
                  </button>
                )}
                {adjustmentLayers.map((adj) => {
                  const isSelected = selection?.kind === "adjustment" && selection.id === adj.id;
                  const left = adj.start * pxPerSec;
                  const width = Math.max(28, (adj.end - adj.start) * pxPerSec);
                  return (
                    <div
                      key={adj.id}
                      style={{ left, width }}
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        onSelect({ kind: "adjustment", id: adj.id });
                        if (!onAdjustmentTiming) return;
                        dragRef.current = {
                          mode: "adj-move",
                          adjId: adj.id,
                          startX: event.clientX,
                          origStart: adj.start,
                          origEnd: adj.end,
                        };
                        event.preventDefault();
                      }}
                      title={`${adj.name} · ${formatTime(adj.end - adj.start, true)}`}
                      className={`group absolute top-1 bottom-1 flex touch-none items-center rounded-md border px-2 text-[10px] font-semibold transition-colors cursor-grab active:cursor-grabbing ${
                        isSelected
                          ? "z-10 border-violet-500 bg-violet-500/28 text-ink shadow-[0_0_0_1px_rgb(139,92,246)]"
                          : "border-violet-500/45 bg-violet-500/15 text-ink/90 hover:border-violet-500"
                      } ${adj.hidden ? "opacity-40" : ""}`}
                    >
                      <span
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          onSelect({ kind: "adjustment", id: adj.id });
                          if (!onAdjustmentTiming) return;
                          dragRef.current = {
                            mode: "adj-start",
                            adjId: adj.id,
                            startX: event.clientX,
                            origStart: adj.start,
                            origEnd: adj.end,
                          };
                          event.preventDefault();
                        }}
                        className={`absolute -left-1 top-0 bottom-0 w-2.5 cursor-ew-resize touch-none rounded-l-md ${
                          isSelected ? "bg-violet-500" : "bg-transparent group-hover:bg-violet-500/55"
                        }`}
                      />
                      <Layers className="mr-1 h-3 w-3 shrink-0 text-violet-500" />
                      <span className="truncate">{adj.name || "Adjustment"}</span>
                      {/* Keyframe diamond markers inside adjustment strip */}
                      {adj.keyframes?.map((kf) => {
                        const relX = clamp(
                          (kf.time - adj.start) * pxPerSec,
                          4,
                          Math.max(4, width - 4),
                        );
                        const isActive = Math.abs(time - kf.time) <= 0.08;
                        return (
                          <button
                            key={kf.id}
                            type="button"
                            title={`${formatTime(kf.time, true)}`}
                            style={{ left: relX }}
                            onClick={(event) => event.stopPropagation()}
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              onSelect({ kind: "adjustment", id: adj.id });
                              onSeek(kf.time);
                              dragRef.current = {
                                mode: "adj-kf-move",
                                adjId: adj.id,
                                keyframeId: kf.id,
                                adjStart: adj.start,
                                adjEnd: adj.end,
                                startX: event.clientX,
                                origTime: kf.time,
                              };
                              event.preventDefault();
                            }}
                            className={`absolute top-1/2 z-20 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[1px] border transition-transform cursor-ew-resize touch-none hover:scale-125 ${
                              isActive
                                ? "border-white bg-violet-500 scale-125"
                                : "border-violet-500 bg-surface"
                            }`}
                          />
                        );
                      })}
                      <span
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          onSelect({ kind: "adjustment", id: adj.id });
                          if (!onAdjustmentTiming) return;
                          dragRef.current = {
                            mode: "adj-end",
                            adjId: adj.id,
                            startX: event.clientX,
                            origStart: adj.start,
                            origEnd: adj.end,
                          };
                          event.preventDefault();
                        }}
                        className={`absolute -right-1 top-0 bottom-0 w-2.5 cursor-ew-resize touch-none rounded-r-md ${
                          isSelected ? "bg-violet-500" : "bg-transparent group-hover:bg-violet-500/55"
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {/* Dynamic Free-Layering Stackable Tracks (top-to-bottom visual order) */}
            {displayTracks.map((track) => {
              const isDropTarget = trackDragState?.overId === track.id;
              const dropCls = isDropTarget ? "border-t-2 border-t-accent bg-accent/5" : "";
              const hiddenCls = track.hidden ? "opacity-45" : "";

              if (track.kind === "text") {
                const trackLayers = layers.filter(
                  (l) => (l.trackId ?? PRIMARY_TEXT_TRACK_ID) === track.id,
                );
                return (
                  <div
                    key={track.id}
                    data-track-row={track.id}
                    data-track-kind="text"
                    className={`relative h-9 shrink-0 border-b border-line/60 bg-paper sm:h-10 ${dropCls} ${hiddenCls}`}
                  >
                    {track.id === PRIMARY_TEXT_TRACK_ID && layers.length === 0 && clips.length > 0 && (
                      <button
                        type="button"
                        onClick={onAddText}
                        className="focus-ring absolute left-2 top-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong/80 px-2 text-[10.5px] font-medium text-muted transition hover:border-accent hover:text-ink cursor-pointer"
                      >
                        <PlusIcon className="h-3 w-3" /> {t("studio.addTextQuick")}
                      </button>
                    )}
                    {trackLayers.map((layer) => {
                      const isSelected = selection?.kind === "text" && selection.id === layer.id;
                      const left = layer.start * pxPerSec;
                      const width = Math.max(24, (layer.end - layer.start) * pxPerSec);
                      return (
                        <div
                          key={layer.id}
                          style={{ left, width }}
                          onPointerDown={(event) => {
                            event.stopPropagation();
                            onSelect({ kind: "text", id: layer.id });
                            dragRef.current = {
                              mode: "text-move",
                              layerId: layer.id,
                              startX: event.clientX,
                              origStart: layer.start,
                              origEnd: layer.end,
                            };
                            event.preventDefault();
                          }}
                          title={t("studio.textBlockHint")}
                          className={`group absolute top-1.5 bottom-1.5 flex touch-none items-center rounded-md border px-2 text-[10.5px] font-semibold transition-colors cursor-grab active:cursor-grabbing ${
                            isSelected
                              ? "z-10 border-accent bg-accent/25 text-ink shadow-[0_0_0_1px_var(--color-accent)]"
                              : "border-line-strong/70 bg-surface text-ink/90 hover:border-accent/60"
                          }`}
                        >
                          <span
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              onSelect({ kind: "text", id: layer.id });
                              dragRef.current = {
                                mode: "text-start",
                                layerId: layer.id,
                                startX: event.clientX,
                                origStart: layer.start,
                                origEnd: layer.end,
                              };
                              event.preventDefault();
                            }}
                            className={`absolute -left-1 top-0 bottom-0 w-2.5 cursor-ew-resize touch-none rounded-l-md ${
                              isSelected
                                ? "bg-accent"
                                : "bg-transparent group-hover:bg-accent/55"
                            }`}
                          />
                          <span className="truncate px-1">{layer.text || "Teks"}</span>
                          {layer.keyframes?.map((kf) => {
                            const relX = clamp(
                              (kf.time - layer.start) * pxPerSec,
                              4,
                              Math.max(4, width - 4),
                            );
                            const isActive = Math.abs(time - kf.time) <= 0.08;
                            return (
                              <button
                                key={kf.id}
                                type="button"
                                title={`${formatTime(kf.time, true)} · ${t("text.kfDragHint")}`}
                                aria-label={`${t("text.keyframes")} ${formatTime(kf.time, true)}`}
                                style={{ left: relX }}
                                onClick={(event) => event.stopPropagation()}
                                onPointerDown={(event) => {
                                  event.stopPropagation();
                                  onSelect({ kind: "text", id: layer.id });
                                  onSeek(kf.time);
                                  dragRef.current = {
                                    mode: "keyframe-move",
                                    layerId: layer.id,
                                    keyframeId: kf.id,
                                    layerStart: layer.start,
                                    layerEnd: layer.end,
                                    startX: event.clientX,
                                    origTime: kf.time,
                                  };
                                  event.preventDefault();
                                }}
                                className={`absolute top-1/2 z-20 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[1.5px] border transition-transform cursor-ew-resize touch-none hover:scale-125 ${
                                  isActive
                                    ? "border-accent-ink bg-accent scale-125 shadow-[0_0_0_2px_var(--color-accent)]"
                                    : "border-accent bg-surface"
                                }`}
                              />
                            );
                          })}
                          <span
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              onSelect({ kind: "text", id: layer.id });
                              dragRef.current = {
                                mode: "text-end",
                                layerId: layer.id,
                                startX: event.clientX,
                                origStart: layer.start,
                                origEnd: layer.end,
                              };
                              event.preventDefault();
                            }}
                            className={`absolute -right-1 top-0 bottom-0 w-2.5 cursor-ew-resize touch-none rounded-r-md ${
                              isSelected
                                ? "bg-accent"
                                : "bg-transparent group-hover:bg-accent/55"
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              }

              if (track.kind === "overlay") {
                const trackOverlays = overlays.filter(
                  (o) => (o.trackId ?? PRIMARY_OVERLAY_TRACK_ID) === track.id,
                );
                return (
                  <div
                    key={track.id}
                    data-track-row={track.id}
                    data-track-kind="overlay"
                    className={`relative h-9 shrink-0 border-b border-line/60 bg-paper sm:h-10 ${dropCls} ${hiddenCls}`}
                  >
                    {trackOverlays.map((ov) => {
                      const isSelected = selection?.kind === "overlay" && selection.id === ov.id;
                      const left = ov.start * pxPerSec;
                      const width = Math.max(24, (ov.end - ov.start) * pxPerSec);
                      return (
                        <div
                          key={ov.id}
                          style={{ left, width }}
                          onPointerDown={(event) => {
                            event.stopPropagation();
                            onSelect({ kind: "overlay", id: ov.id });
                            dragRef.current = {
                              mode: "overlay-move",
                              overlayId: ov.id,
                              startX: event.clientX,
                              origStart: ov.start,
                              origEnd: ov.end,
                            };
                            event.preventDefault();
                          }}
                          className={`group absolute top-1.5 bottom-1.5 flex touch-none items-center gap-1 rounded-md border px-1.5 text-[10px] font-semibold transition-colors cursor-grab active:cursor-grabbing ${
                            isSelected
                              ? "z-10 border-accent bg-accent/25 text-ink shadow-[0_0_0_1px_var(--color-accent)]"
                              : "border-line-strong/70 bg-surface text-ink/90 hover:border-accent/60"
                          } ${ov.hidden ? "opacity-45" : ""}`}
                        >
                          <span
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              onSelect({ kind: "overlay", id: ov.id });
                              dragRef.current = {
                                mode: "overlay-start",
                                overlayId: ov.id,
                                startX: event.clientX,
                                origStart: ov.start,
                                origEnd: ov.end,
                              };
                              event.preventDefault();
                            }}
                            className={`absolute -left-1 top-0 bottom-0 w-2 cursor-ew-resize touch-none rounded-l-md ${
                              isSelected ? "bg-accent" : "bg-transparent group-hover:bg-accent/55"
                            }`}
                          />
                          <img src={ov.src} alt="" className="h-4 w-4 shrink-0 rounded-sm object-contain pointer-events-none" />
                          <span className="truncate">{ov.name}</span>
                          {ov.keyframes?.map((kf) => {
                            const relX = clamp(
                              (kf.time - ov.start) * pxPerSec,
                              4,
                              Math.max(4, width - 4),
                            );
                            const isActive = Math.abs(time - kf.time) <= 0.08;
                            return (
                              <button
                                key={kf.id}
                                type="button"
                                title={`${formatTime(kf.time, true)} · ${t("text.kfDragHint")}`}
                                aria-label={`Overlay keyframe ${formatTime(kf.time, true)}`}
                                style={{ left: relX }}
                                onClick={(event) => event.stopPropagation()}
                                onPointerDown={(event) => {
                                  event.stopPropagation();
                                  onSelect({ kind: "overlay", id: ov.id });
                                  onSeek(kf.time);
                                  dragRef.current = {
                                    mode: "overlay-kf-move",
                                    overlayId: ov.id,
                                    keyframeId: kf.id,
                                    overlayStart: ov.start,
                                    overlayEnd: ov.end,
                                    startX: event.clientX,
                                    origTime: kf.time,
                                  };
                                  event.preventDefault();
                                }}
                                className={`absolute top-1/2 z-20 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[1.5px] border transition-transform cursor-ew-resize touch-none hover:scale-125 ${
                                  isActive
                                    ? "border-accent-ink bg-accent scale-125 shadow-[0_0_0_2px_var(--color-accent)]"
                                    : "border-accent bg-surface"
                                }`}
                              />
                            );
                          })}
                          <span
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              onSelect({ kind: "overlay", id: ov.id });
                              dragRef.current = {
                                mode: "overlay-end",
                                overlayId: ov.id,
                                startX: event.clientX,
                                origStart: ov.start,
                                origEnd: ov.end,
                              };
                              event.preventDefault();
                            }}
                            className={`absolute -right-1 top-0 bottom-0 w-2 cursor-ew-resize touch-none rounded-r-md ${
                              isSelected ? "bg-accent" : "bg-transparent group-hover:bg-accent/55"
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              }

              if (track.kind === "video" && track.id !== PRIMARY_VIDEO_TRACK_ID) {
                const trackClips = extraVideoClips.filter((c) => c.trackId === track.id);
                return (
                  <div
                    key={track.id}
                    data-track-row={track.id}
                    data-track-kind="video"
                    className={`relative h-10 shrink-0 border-b border-line/60 bg-paper sm:h-11 ${dropCls} ${hiddenCls}`}
                  >
                    {trackClips.length === 0 && onExtraVideoAdd && (
                      <button
                        type="button"
                        onClick={() => onExtraVideoAdd(track.id)}
                        className="focus-ring absolute left-2 top-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-md border border-dashed border-sky-500/40 px-2 text-[10px] font-medium text-muted transition hover:border-sky-500 hover:text-sky-500 cursor-pointer"
                      >
                        <PlusIcon className="h-3 w-3" /> {isId ? "Tambah Video Layer" : "Add Video Clip"}
                      </button>
                    )}
                    {trackClips.map((fclip) => {
                      const isSelected = selection?.kind === "extraVideo" && selection.id === fclip.id;
                      const len = freeVideoClipLength(fclip);
                      const spd = Math.max(0.25, Math.min(2, fclip.speed ?? 1));
                      const assetDur = Math.max(len, fclip.asset.duration || len);
                      const left = fclip.start * pxPerSec;
                      const width = Math.max(28, len * pxPerSec);
                      return (
                        <div
                          key={fclip.id}
                          style={{ left, width }}
                          onPointerDown={(event) => {
                            event.stopPropagation();
                            onSelect({ kind: "extraVideo", id: fclip.id });
                            dragRef.current = {
                              mode: "extra-video-move",
                              clipId: fclip.id,
                              startX: event.clientX,
                              origStart: fclip.start,
                              origTrimStart: fclip.trimStart,
                              origTrimEnd: fclip.trimEnd,
                              assetDuration: assetDur,
                              speed: spd,
                              origTrackId: fclip.trackId,
                            };
                            event.preventDefault();
                          }}
                          className={`group absolute top-1 bottom-1 flex touch-none items-center justify-between gap-1 rounded-md border px-2 text-[10px] font-semibold transition-colors cursor-grab active:cursor-grabbing ${
                            isSelected
                              ? "z-10 border-sky-400 bg-sky-500/25 text-ink shadow-[0_0_0_1px_rgb(56,189,248)]"
                              : "border-sky-500/45 bg-sky-500/12 text-ink/90 hover:border-sky-400"
                          }`}
                        >
                          <span
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              onSelect({ kind: "extraVideo", id: fclip.id });
                              dragRef.current = {
                                mode: "extra-video-start",
                                clipId: fclip.id,
                                startX: event.clientX,
                                origStart: fclip.start,
                                origTrimStart: fclip.trimStart,
                                origTrimEnd: fclip.trimEnd,
                                assetDuration: assetDur,
                                speed: spd,
                                origTrackId: fclip.trackId,
                              };
                              event.preventDefault();
                            }}
                            className={`absolute -left-1 top-0 bottom-0 w-2 cursor-ew-resize touch-none rounded-l-md ${
                              isSelected ? "bg-sky-400" : "bg-transparent group-hover:bg-sky-400/55"
                            }`}
                          />
                          <span className="flex min-w-0 items-center gap-1 truncate">
                            <FilmIcon className="h-3 w-3 shrink-0 text-sky-400" />
                            <span className="truncate">{fclip.asset.name}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[9px] tabular-nums text-muted">
                            {formatTime(len, true)}
                          </span>
                          {fclip.transformKeyframes?.map((kf) => {
                            if (!kf || !Number.isFinite(kf.time)) return null;
                            const frac = len > 0 ? clamp(kf.time / len, 0, 1) : 0;
                            const relX = clamp(frac * width, 5, Math.max(5, width - 5));
                            const globalKfT = fclip.start + kf.time;
                            const isActive = Math.abs(time - globalKfT) <= 0.08;
                            return (
                              <button
                                key={kf.id}
                                type="button"
                                title={`${formatTime(kf.time, true)} · ${t("text.kfDragHint")}`}
                                aria-label={`Video layer keyframe ${formatTime(kf.time, true)}`}
                                style={{ left: relX }}
                                onClick={(event) => event.stopPropagation()}
                                onPointerDown={(event) => {
                                  event.stopPropagation();
                                  onSelect({ kind: "extraVideo", id: fclip.id });
                                  onSeek(globalKfT);
                                  dragRef.current = {
                                    mode: "extra-video-kf-move",
                                    clipId: fclip.id,
                                    keyframeId: kf.id,
                                    clipStart: fclip.start,
                                    clipLength: len,
                                    startX: event.clientX,
                                    origTime: kf.time,
                                  };
                                  event.preventDefault();
                                }}
                                className={`absolute top-1/2 z-20 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[1.5px] border transition-transform cursor-ew-resize touch-none hover:scale-125 ${
                                  isActive
                                    ? "border-white bg-sky-400 scale-125 shadow-[0_0_0_2px_rgb(56,189,248)]"
                                    : "border-sky-400 bg-surface"
                                }`}
                              />
                            );
                          })}
                          <span
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              onSelect({ kind: "extraVideo", id: fclip.id });
                              dragRef.current = {
                                mode: "extra-video-end",
                                clipId: fclip.id,
                                startX: event.clientX,
                                origStart: fclip.start,
                                origTrimStart: fclip.trimStart,
                                origTrimEnd: fclip.trimEnd,
                                assetDuration: assetDur,
                                speed: spd,
                                origTrackId: fclip.trackId,
                              };
                              event.preventDefault();
                            }}
                            className={`absolute -right-1 top-0 bottom-0 w-2 cursor-ew-resize touch-none rounded-r-md ${
                              isSelected ? "bg-sky-400" : "bg-transparent group-hover:bg-sky-400/55"
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              }

              // Primary sequential Video Track (video:0)
              return (
                <div
                  key={track.id}
                  data-track-row={track.id}
                  data-track-kind="video"
                  className={`relative h-12 shrink-0 border-b border-line/60 bg-paper sm:h-14 ${dropCls} ${hiddenCls}`}
                >
                  {clips.length === 0 && (
                    <div className="flex h-full items-center px-3 text-[11px] text-muted">
                      {t("studio.timelineEmpty")}
                    </div>
                  )}
                  {timeline.map((item) => {
                    const { clip, index, offset, length } = item;
                    const isSelected = selection?.kind === "clip" && selection.key === clip.key;
                    const isMultiSelected = selectedClipKeys.includes(clip.key);
                    const nestedSeq = clip.nestedId ? nestedSequences[clip.nestedId] : undefined;
                    const isNested = Boolean(clip.nestedId);
                    const isExpired = !isNested && expiredIds.has(clip.asset.id);
                    const isMuted = Boolean(clip.muted || (clip.volume ?? 1) <= 0.001);
                    const speed = clipSpeed(clip);
                    const left = offset * pxPerSec;
                    const width = Math.max(30, length * pxPerSec);
                    const hasTransition = clip.transition.type !== "none" && index > 0;
                    const isTransitionSelected =
                      selection?.kind === "transition" && selection.clipKey === clip.key;
                    const firstInnerAssetId = nestedSeq?.clips[0]?.asset.id;
                    const frames = isNested
                      ? firstInnerAssetId
                        ? filmstrips[firstInnerAssetId]
                        : undefined
                      : filmstrips[clip.asset.id];
                    const slotCount = Math.max(1, Math.min(12, Math.round(width / 38)));

                    const isDragging = reorderState?.clipKey === clip.key;
                    return (
                      <div key={clip.key}>
                        <div
                          style={{ left, width }}
                          onPointerDown={(event) => {
                            if (event.button !== 0 || clips.length < 2 || !onClipReorder) return;
                            if (event.shiftKey) return;
                            dragRef.current = {
                              mode: "clip-reorder",
                              clipKey: clip.key,
                              fromIndex: index,
                              startX: event.clientX,
                              active: false,
                              insertSlot: index,
                            };
                          }}
                          onClick={(event) => {
                            if (suppressClickRef.current) return;
                            if (event.shiftKey && onToggleSelectClip) {
                              onToggleSelectClip(clip.key, true);
                              onSelect({ kind: "clip", key: clip.key });
                              return;
                            }
                            if (onToggleSelectClip) {
                              onToggleSelectClip(clip.key, false);
                            }
                            onSelect({ kind: "clip", key: clip.key });
                          }}
                          onDoubleClick={() => {
                            if (isNested && clip.nestedId && onEnterNest) {
                              onEnterNest(clip.nestedId);
                            }
                          }}
                          title={
                            isNested
                              ? isId
                                ? "Klik ganda untuk masuk dan edit isi Nest"
                                : "Double-click to open and edit nested sequence"
                              : clips.length > 1 && onClipReorder
                                ? isId
                                  ? "Geser untuk urutkan · Shift+Klik untuk pilih beberapa"
                                  : "Drag to reorder · Shift+click to multi-select"
                                : undefined
                          }
                          className={`group absolute top-1 bottom-1 flex overflow-hidden rounded-lg border touch-none transition-all ${
                            clips.length > 1 && onClipReorder ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                          } ${
                            isDragging
                              ? "z-20 scale-[0.98] border-accent opacity-60 shadow-lg"
                              : isSelected || isMultiSelected
                                ? isNested
                                  ? "z-10 border-teal-400 shadow-[0_0_0_1.5px_rgb(45,212,191)]"
                                  : "z-10 border-accent shadow-[0_0_0_1px_var(--color-accent)]"
                                : isNested
                                  ? "border-teal-500/60 bg-teal-500/15 hover:border-teal-400"
                                  : isExpired
                                    ? "border-amber-500/60 bg-amber-500/15"
                                    : "border-line-strong/80 bg-surface hover:border-accent/60"
                          }`}
                        >
                          {clip.asset.kind === "image" && !isNested ? (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 flex overflow-hidden"
                            >
                              <img
                                src={clip.asset.url}
                                alt=""
                                draggable={false}
                                className="h-full w-full object-cover opacity-85"
                              />
                              <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/10 to-black/60" />
                              <span className="absolute right-1.5 top-1 rounded bg-black/55 px-1 py-0.5 font-mono text-[8px] font-semibold uppercase tracking-wider text-white/90">
                                IMG
                              </span>
                            </div>
                          ) : frames && frames.length > 0 ? (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 flex overflow-hidden"
                            >
                              {Array.from({ length: slotCount }, (_, i) => {
                                const frac = (i + 0.5) / slotCount;
                                const srcTime = clip.trimStart + frac * (clip.trimEnd - clip.trimStart);
                                const assetDur = Math.max(0.1, clip.asset.duration || 1);
                                const frameIdx = Math.min(
                                  frames.length - 1,
                                  Math.max(0, Math.floor((srcTime / assetDur) * frames.length)),
                                );
                                return (
                                  <img
                                    key={i}
                                    src={frames[frameIdx]}
                                    alt=""
                                    draggable={false}
                                    className="h-full min-w-0 flex-1 object-cover opacity-85"
                                  />
                                );
                              })}
                              <div
                                className={`absolute inset-0 ${
                                  isNested
                                    ? "bg-gradient-to-b from-teal-950/75 via-teal-950/25 to-teal-950/80"
                                    : "bg-gradient-to-b from-black/55 via-black/10 to-black/60"
                                }`}
                              />
                            </div>
                          ) : (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 opacity-20"
                              style={{
                                backgroundImage:
                                  "repeating-linear-gradient(90deg, transparent, transparent 22px, var(--color-line-strong) 22px, var(--color-line-strong) 23px)",
                              }}
                            />
                          )}

                          <span
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              onSelect({ kind: "clip", key: clip.key });
                              dragRef.current = {
                                mode: "clip-start",
                                clipKey: clip.key,
                                clipOffset: offset,
                                clipSpeed: speed,
                                startX: event.clientX,
                                origStart: clip.trimStart,
                                origEnd: clip.trimEnd,
                                assetDuration: clip.asset.duration,
                              };
                              event.preventDefault();
                            }}
                            className={`relative z-10 h-full w-2.5 shrink-0 cursor-ew-resize touch-none ${
                              isSelected
                                ? isNested
                                  ? "bg-teal-400"
                                  : "bg-accent"
                                : "bg-transparent group-hover:bg-accent/55"
                            }`}
                          />

                          <div
                            className={`relative flex min-w-0 flex-1 flex-col justify-between px-1.5 py-1 ${
                              frames && frames.length > 0 ? "text-white" : "text-ink"
                            }`}
                          >
                            <div className="flex min-w-0 items-center justify-between gap-1">
                              <span className="flex min-w-0 items-center gap-1 truncate text-[10px] font-semibold drop-shadow-sm">
                                {isNested && (
                                  <span className="shrink-0 rounded bg-teal-500/80 px-1 py-px text-[8px] font-bold uppercase tracking-wider text-white">
                                    NEST
                                  </span>
                                )}
                                <span className="truncate">
                                  {index + 1}. {isNested ? clip.nestedName ?? nestedSeq?.name ?? clip.asset.name : clip.asset.name}
                                </span>
                              </span>
                              <div className="flex shrink-0 items-center gap-0.5">
                                {isExpired && (
                                  <AlertIcon className="h-3 w-3 text-amber-400" />
                                )}
                                {isMuted && (
                                  <VolumeMuteIcon className="h-3 w-3 text-amber-400" />
                                )}
                              </div>
                            </div>
                            <div
                              className={`flex items-center justify-between gap-1 font-mono text-[9.5px] leading-none tabular-nums ${
                                frames && frames.length > 0 ? "text-white/90" : "text-muted"
                              }`}
                            >
                              <span>
                                {isNested && nestedSeq
                                  ? `${nestedSeq.clips.length} clips · ${formatTime(length, true)}`
                                  : formatTime(length, true)}
                              </span>
                              <span className="flex items-center gap-1">
                                {Math.abs(speed - 1) > 0.01 && (
                                  <span className="rounded bg-black/55 px-1 py-px text-[9px] text-[#c3f36b]">
                                    {speed}×
                                  </span>
                                )}
                                {!isMuted && (clip.volume ?? 1) < 0.99 && (
                                  <span>{Math.round((clip.volume ?? 1) * 100)}%</span>
                                )}
                              </span>
                            </div>
                          </div>

                          <span
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              onSelect({ kind: "clip", key: clip.key });
                              dragRef.current = {
                                mode: "clip-end",
                                clipKey: clip.key,
                                clipOffset: offset,
                                clipSpeed: speed,
                                startX: event.clientX,
                                origStart: clip.trimStart,
                                origEnd: clip.trimEnd,
                                assetDuration: clip.asset.duration,
                              };
                              event.preventDefault();
                            }}
                            className={`relative z-10 h-full w-2.5 shrink-0 cursor-ew-resize touch-none ${
                              isSelected
                                ? "bg-accent"
                                : "bg-transparent group-hover:bg-accent/55"
                            }`}
                          />
                        </div>

                        {clip.transformKeyframes?.map((kf) => {
                          if (!kf || !Number.isFinite(kf.time)) return null;
                          const frac = length > 0 ? clamp(kf.time / length, 0, 1) : 0;
                          const relX = clamp(frac * width, 6, Math.max(6, width - 6));
                          const globalKfT = offset + kf.time;
                          const isActive = Math.abs(time - globalKfT) <= 0.08;
                          return (
                            <button
                              key={kf.id}
                              type="button"
                              title={`${formatTime(kf.time, true)} · ${t("text.kfDragHint")}`}
                              aria-label={`Video keyframe ${formatTime(kf.time, true)}`}
                              style={{ left: left + relX }}
                              onClick={(event) => event.stopPropagation()}
                              onPointerDown={(event) => {
                                event.stopPropagation();
                                onSelect({ kind: "clip", key: clip.key });
                                onSeek(globalKfT);
                                dragRef.current = {
                                  mode: "clip-kf-move",
                                  clipKey: clip.key,
                                  keyframeId: kf.id,
                                  clipOffset: offset,
                                  clipLength: length,
                                  startX: event.clientX,
                                  origTime: kf.time,
                                };
                                event.preventDefault();
                              }}
                              className={`absolute bottom-2 z-20 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[1.5px] border transition-transform cursor-ew-resize touch-none hover:scale-125 ${
                                isActive
                                  ? "border-accent-ink bg-accent scale-125 shadow-[0_0_0_2px_var(--color-accent)]"
                                  : "border-accent bg-surface"
                              }`}
                            />
                          );
                        })}

                        {index > 0 && (() => {
                          const trName = hasTransition
                            ? TRANSITIONS.find((tr) => tr.id === clip.transition.type)?.name ?? clip.transition.type
                            : null;
                          const curEasing = clip.transition.easing ?? "easeInOutCubic";
                          const tip = trName
                            ? `${trName} · ${item.transitionIn.toFixed(2).replace(/\.?0+$/, "")}s · ${curEasing}`
                            : t("studio.transitionTitle");
                          const isPopoverOpen = openSeam?.clipKey === clip.key;
                          const overlapWidth = hasTransition ? Math.max(12, item.transitionIn * pxPerSec) : 0;
                          const isDropHover = transitionDropClipKey === clip.key;
                          const openSeamPopover = (anchorEl: HTMLElement) => {
                            onSelect({ kind: "transition", clipKey: clip.key });
                            if (!onTransitionChange) return;
                            if (isPopoverOpen) {
                              setOpenSeam(null);
                              return;
                            }
                            const rect = anchorEl.getBoundingClientRect();
                            const popW = 276;
                            const leftPos = clamp(
                              rect.left + rect.width / 2 - popW / 2,
                              8,
                              window.innerWidth - popW - 8,
                            );
                            const bottomPos = Math.max(8, window.innerHeight - rect.top + 8);
                            setOpenSeam({ clipKey: clip.key, left: leftPos, bottom: bottomPos });
                          };
                          return (
                            <>
                              {/* Active transition overlap band with edge-resize duration handles & easing curve glyph */}
                              {hasTransition && (
                                <div
                                  data-seam-btn
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openSeamPopover(event.currentTarget);
                                  }}
                                  onDragOver={(event) => {
                                    if (!onTransitionChange || !event.dataTransfer.types.includes(TRANSITION_DRAG_TYPE)) return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    event.dataTransfer.dropEffect = "copy";
                                    if (!transitionDragActive) setTransitionDragActive(true);
                                    if (transitionDropClipKey !== clip.key) setTransitionDropClipKey(clip.key);
                                  }}
                                  onDragLeave={(event) => {
                                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                                      setTransitionDropClipKey((prev) => (prev === clip.key ? null : prev));
                                    }
                                  }}
                                  onDrop={(event) => {
                                    if (!onTransitionChange || !event.dataTransfer.types.includes(TRANSITION_DRAG_TYPE)) return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    const raw = event.dataTransfer.getData(TRANSITION_DRAG_TYPE);
                                    setTransitionDragActive(false);
                                    setTransitionDropClipKey(null);
                                    applyDroppedTransition(clip.key, raw);
                                  }}
                                  style={{
                                    left,
                                    width: overlapWidth,
                                    backgroundImage:
                                      "repeating-linear-gradient(-45deg, color-mix(in srgb, var(--color-accent) 30%, transparent), color-mix(in srgb, var(--color-accent) 30%, transparent) 4px, color-mix(in srgb, var(--color-accent) 10%, transparent) 4px, color-mix(in srgb, var(--color-accent) 10%, transparent) 8px)",
                                  }}
                                  title={`${tip} · ${isId ? "Geser tepi untuk ubah durasi" : "Drag edges to resize duration"}`}
                                  className={`group/tr absolute top-1 bottom-1 z-[15] flex items-end justify-center rounded-md border backdrop-blur-[1px] transition cursor-pointer ${
                                    isDropHover
                                      ? "border-accent bg-accent/25 shadow-[0_0_0_2px_var(--color-accent)]"
                                      : isTransitionSelected || isPopoverOpen
                                        ? "border-accent shadow-[0_0_0_1.5px_var(--color-accent)]"
                                        : "border-accent/60 hover:border-accent"
                                  }`}
                                >
                                  {overlapWidth >= 46 && (
                                    <span className="pointer-events-none mb-1 inline-flex items-center gap-1 rounded bg-surface/90 px-1 py-0.5 font-mono text-[8.5px] font-semibold leading-none text-accent shadow-sm">
                                      <EasingCurveGlyph
                                        easing={curEasing}
                                        bezier={clip.transition.bezier}
                                        className="h-2.5 w-3.5 shrink-0"
                                      />
                                      {overlapWidth >= 82 && (
                                        <span>{item.transitionIn.toFixed(2).replace(/\.?0+$/, "")}s</span>
                                      )}
                                    </span>
                                  )}

                                  {onTransitionChange && (
                                    <>
                                      <span
                                        onPointerDown={(event) => {
                                          event.stopPropagation();
                                          onSelect({ kind: "transition", clipKey: clip.key });
                                          dragRef.current = {
                                            mode: "transition-duration",
                                            clipKey: clip.key,
                                            edge: "left",
                                            startX: event.clientX,
                                            origDuration: clip.transition.duration,
                                            type: clip.transition.type,
                                            easing: clip.transition.easing,
                                            bezier: clip.transition.bezier,
                                          };
                                          event.preventDefault();
                                        }}
                                        onClick={(event) => event.stopPropagation()}
                                        aria-label={isId ? "Ubah durasi transisi (kiri)" : "Resize transition duration (left)"}
                                        className="absolute -left-1 top-0 bottom-0 z-10 w-2.5 cursor-ew-resize touch-none rounded-l-md bg-transparent transition hover:bg-accent/70 group-hover/tr:bg-accent/40"
                                      />
                                      <span
                                        onPointerDown={(event) => {
                                          event.stopPropagation();
                                          onSelect({ kind: "transition", clipKey: clip.key });
                                          dragRef.current = {
                                            mode: "transition-duration",
                                            clipKey: clip.key,
                                            edge: "right",
                                            startX: event.clientX,
                                            origDuration: clip.transition.duration,
                                            type: clip.transition.type,
                                            easing: clip.transition.easing,
                                            bezier: clip.transition.bezier,
                                          };
                                          event.preventDefault();
                                        }}
                                        onClick={(event) => event.stopPropagation()}
                                        aria-label={isId ? "Ubah durasi transisi (kanan)" : "Resize transition duration (right)"}
                                        className="absolute -right-1 top-0 bottom-0 z-10 w-2.5 cursor-ew-resize touch-none rounded-r-md bg-transparent transition hover:bg-accent/70 group-hover/tr:bg-accent/40"
                                      />
                                    </>
                                  )}
                                </div>
                              )}

                              {/* Drag-and-drop seam target overlay */}
                              {onTransitionChange && (transitionDragActive || isDropHover) && (
                                <div
                                  onDragOver={(event) => {
                                    if (!event.dataTransfer.types.includes(TRANSITION_DRAG_TYPE)) return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    event.dataTransfer.dropEffect = "copy";
                                    if (!transitionDragActive) setTransitionDragActive(true);
                                    if (transitionDropClipKey !== clip.key) setTransitionDropClipKey(clip.key);
                                  }}
                                  onDragLeave={(event) => {
                                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                                      setTransitionDropClipKey((prev) => (prev === clip.key ? null : prev));
                                    }
                                  }}
                                  onDrop={(event) => {
                                    if (!event.dataTransfer.types.includes(TRANSITION_DRAG_TYPE)) return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    const raw = event.dataTransfer.getData(TRANSITION_DRAG_TYPE);
                                    setTransitionDragActive(false);
                                    setTransitionDropClipKey(null);
                                    applyDroppedTransition(clip.key, raw);
                                  }}
                                  style={{
                                    left: left + (hasTransition ? overlapWidth / 2 : 0),
                                    width: Math.max(52, overlapWidth + 12),
                                  }}
                                  className={`absolute top-0.5 bottom-0.5 z-[25] flex -translate-x-1/2 items-center justify-center rounded-lg border-2 border-dashed transition ${
                                    isDropHover
                                      ? "border-accent bg-accent/25 shadow-[0_0_14px_color-mix(in_srgb,var(--color-accent)_45%,transparent)] scale-[1.03]"
                                      : "border-accent/65 bg-accent/10"
                                  }`}
                                >
                                  <span className="pointer-events-none rounded bg-surface/95 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wide text-accent shadow-sm">
                                    {isDropHover ? (isId ? "Lepas" : "Drop") : "+"}
                                  </span>
                                </div>
                              )}

                              <button
                                type="button"
                                data-seam-btn
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openSeamPopover(event.currentTarget);
                                }}
                                onDragOver={(event) => {
                                  if (!onTransitionChange || !event.dataTransfer.types.includes(TRANSITION_DRAG_TYPE)) return;
                                  event.preventDefault();
                                  event.stopPropagation();
                                  event.dataTransfer.dropEffect = "copy";
                                  if (!transitionDragActive) setTransitionDragActive(true);
                                  if (transitionDropClipKey !== clip.key) setTransitionDropClipKey(clip.key);
                                }}
                                onDrop={(event) => {
                                  if (!onTransitionChange || !event.dataTransfer.types.includes(TRANSITION_DRAG_TYPE)) return;
                                  event.preventDefault();
                                  event.stopPropagation();
                                  const raw = event.dataTransfer.getData(TRANSITION_DRAG_TYPE);
                                  setTransitionDragActive(false);
                                  setTransitionDropClipKey(null);
                                  applyDroppedTransition(clip.key, raw);
                                }}
                                title={tip}
                                aria-label={tip}
                                aria-expanded={isPopoverOpen}
                                style={{ left: left + overlapWidth / 2 }}
                                className={`focus-ring absolute top-1/2 z-20 grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-[6px] border shadow-sm transition cursor-pointer ${
                                  isDropHover || isTransitionSelected || isPopoverOpen
                                    ? "border-accent bg-accent text-accent-ink scale-110"
                                    : hasTransition
                                      ? "border-accent bg-surface text-accent hover:bg-accent hover:text-accent-ink"
                                      : "border-line-strong bg-surface/95 text-muted hover:border-accent hover:text-ink"
                                }`}
                              >
                                <TransitionIcon className="h-3 w-3" />
                              </button>
                            </>
                          );
                        })()}
                      </div>
                    );
                  })}

                  {reorderState && timeline.length > 0 && (() => {
                    const slot = reorderState.insertSlot;
                    const x =
                      slot <= 0
                        ? 0
                        : slot >= timeline.length
                          ? timeline[timeline.length - 1].end * pxPerSec
                          : timeline[slot].offset * pxPerSec;
                    return (
                      <div
                        aria-hidden="true"
                        style={{ left: x }}
                        className="pointer-events-none absolute top-0 bottom-0 z-30 w-[3px] -translate-x-1/2 rounded-full bg-accent shadow-[0_0_8px_var(--color-accent)]"
                      >
                        <span className="absolute -top-0.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-accent" />
                      </div>
                    );
                  })()}
                </div>
              );
            })}

            {/* Audio / Music Track with decoded waveform preview */}
            <div className="relative h-9 shrink-0 border-b border-line/60 bg-paper sm:h-10">
              {music ? (
                <div
                  style={{
                    left: 0,
                    width: Math.max(40, safeTotal * pxPerSec),
                  }}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    onSelect({ kind: "music" });
                    dragRef.current = {
                      mode: "music-offset",
                      startX: event.clientX,
                      origOffset: musicOffset,
                      musicDuration: music.duration,
                    };
                    event.preventDefault();
                  }}
                  title={t("studio.audioBlockHint")}
                  className={`absolute top-1 bottom-1 flex touch-none items-center justify-between gap-2 overflow-hidden rounded-md border px-2 text-[10.5px] font-medium cursor-grab active:cursor-grabbing ${
                    selection?.kind === "music"
                      ? "z-10 border-accent bg-accent/15 text-ink shadow-[0_0_0_1px_var(--color-accent)]"
                      : "border-line-strong/70 bg-surface text-ink/90 hover:border-accent/60"
                  }`}
                >
                  {/* Waveform SVG bars */}
                  {displayedBars.length > 0 && (
                    <svg
                      aria-hidden="true"
                      viewBox={`0 0 ${displayedBars.length} 24`}
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute inset-0 h-full w-full opacity-55"
                    >
                      {displayedBars.map((amp, i) => {
                        const h = Math.max(2, amp * 20);
                        return (
                          <rect
                            key={i}
                            x={i + 0.18}
                            y={(24 - h) / 2}
                            width={0.62}
                            height={h}
                            rx={0.25}
                            className="fill-accent"
                          />
                        );
                      })}
                    </svg>
                  )}

                  <span className="relative z-10 flex min-w-0 items-center gap-1.5 truncate rounded bg-surface/75 px-1.5 py-0.5 backdrop-blur-[2px]">
                    <MusicIcon className="h-3 w-3 shrink-0 text-accent" />
                    <span className="truncate">{music.name}</span>
                  </span>
                  <span className="relative z-10 shrink-0 rounded bg-surface/75 px-1.5 py-0.5 font-mono text-[9.5px] tabular-nums text-muted backdrop-blur-[2px]">
                    +{formatTime(musicOffset, true)}
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onAddMusic}
                  className="focus-ring absolute left-2 top-1 bottom-1 inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong/80 px-2 text-[10.5px] font-medium text-muted transition hover:border-accent hover:text-ink cursor-pointer"
                >
                  <PlusIcon className="h-3 w-3" /> {t("studio.addMusicQuick")}
                </button>
              )}
            </div>

            {/* Secondary Audio Lane: SFX & Voiceover */}
            <div
              className={`relative h-9 shrink-0 bg-paper sm:h-10 ${sfxMuted ? "opacity-55" : ""}`}
            >
              {sfxClips.length === 0 && onAddSfx && (
                <button
                  type="button"
                  onClick={onAddSfx}
                  className="focus-ring absolute left-2 top-1 bottom-1 inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong/80 px-2 text-[10.5px] font-medium text-muted transition hover:border-accent hover:text-ink cursor-pointer"
                >
                  <PlusIcon className="h-3 w-3" /> {isId ? "Tambah SFX / VO" : "Add VO / SFX"}
                </button>
              )}
              {sfxClips.map((sfx) => {
                const isSelected = selection?.kind === "sfx" && selection.id === sfx.id;
                const dur = sfxClipLength(sfx);
                const assetDur = Math.max(dur, sfx.asset.duration || dur);
                const left = sfx.start * pxPerSec;
                const width = Math.max(28, dur * pxPerSec);
                const isMuted = Boolean(sfxMuted || sfx.muted || sfx.volume <= 0.001 || sfxVolume <= 0.001);
                const isVo = sfx.kind === "voiceover";
                const rawPeaks = sfxWaveforms[sfx.asset.id];
                const bars = (() => {
                  if (!rawPeaks || !rawPeaks.length) return [];
                  const barCount = clamp(Math.round(width / 4), 8, 96);
                  const out: number[] = [];
                  for (let i = 0; i < barCount; i++) {
                    const srcTime = sfx.trimStart + (i / barCount) * dur;
                    const idx = Math.min(
                      rawPeaks.length - 1,
                      Math.max(0, Math.floor((srcTime / assetDur) * rawPeaks.length)),
                    );
                    out.push(Math.max(0.12, rawPeaks[idx] ?? 0.12));
                  }
                  return out;
                })();
                const effPct = Math.round(sfx.volume * sfxVolume * 100);
                return (
                  <div
                    key={sfx.id}
                    style={{ left, width }}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      onSelect({ kind: "sfx", id: sfx.id });
                      if (!onSfxTiming) return;
                      dragRef.current = {
                        mode: "sfx-move",
                        sfxId: sfx.id,
                        startX: event.clientX,
                        origStart: sfx.start,
                        origTrimStart: sfx.trimStart,
                        origTrimEnd: sfx.trimEnd,
                        assetDuration: assetDur,
                      };
                      event.preventDefault();
                    }}
                    title={`${sfx.label} · ${formatTime(dur, true)} · ${isMuted ? "muted" : `${effPct}%`}`}
                    className={`group absolute top-1 bottom-1 flex touch-none items-center justify-between gap-1 overflow-hidden rounded-md border px-2 text-[10px] font-semibold transition-colors cursor-grab active:cursor-grabbing ${
                      isSelected
                        ? "z-10 border-accent bg-accent/20 text-ink shadow-[0_0_0_1px_var(--color-accent)]"
                        : isVo
                          ? "border-emerald-500/45 bg-emerald-500/12 text-ink hover:border-accent"
                          : "border-sky-500/45 bg-sky-500/12 text-ink hover:border-accent"
                    } ${isMuted ? "opacity-55" : ""}`}
                  >
                    {/* Decoded waveform bars inside SFX/VO block */}
                    {bars.length > 0 && (
                      <svg
                        aria-hidden="true"
                        viewBox={`0 0 ${bars.length} 24`}
                        preserveAspectRatio="none"
                        className="pointer-events-none absolute inset-0 h-full w-full opacity-45"
                      >
                        {bars.map((amp, i) => {
                          const h = Math.max(2, amp * 19);
                          return (
                            <rect
                              key={i}
                              x={i + 0.2}
                              y={(24 - h) / 2}
                              width={0.6}
                              height={h}
                              rx={0.25}
                              className={isVo ? "fill-emerald-500" : "fill-sky-500"}
                            />
                          );
                        })}
                      </svg>
                    )}

                    <span
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        onSelect({ kind: "sfx", id: sfx.id });
                        if (!onSfxTiming) return;
                        dragRef.current = {
                          mode: "sfx-start",
                          sfxId: sfx.id,
                          startX: event.clientX,
                          origStart: sfx.start,
                          origTrimStart: sfx.trimStart,
                          origTrimEnd: sfx.trimEnd,
                          assetDuration: assetDur,
                        };
                        event.preventDefault();
                      }}
                      className={`absolute -left-1 top-0 bottom-0 z-10 w-2 cursor-ew-resize touch-none rounded-l-md ${
                        isSelected ? "bg-accent" : "bg-transparent group-hover:bg-accent/55"
                      }`}
                    />
                    <span className="relative z-10 flex min-w-0 items-center gap-1 rounded bg-surface/75 px-1 py-0.5 backdrop-blur-[1px]">
                      {isVo ? (
                        <MicIcon className="h-3 w-3 shrink-0 text-emerald-500" />
                      ) : (
                        <VolumeIcon className="h-3 w-3 shrink-0 text-sky-500" />
                      )}
                      <span className="truncate">{sfx.label}</span>
                    </span>
                    <span className="relative z-10 flex shrink-0 items-center gap-1 rounded bg-surface/75 px-1 py-0.5 font-mono text-[9px] tabular-nums text-muted backdrop-blur-[1px]">
                      {isMuted && <VolumeMuteIcon className="h-2.5 w-2.5 text-amber-500" />}
                      {!isMuted && effPct !== 100 && <span>{effPct}%</span>}
                      {width >= 78 && <span>{formatTime(dur, true)}</span>}
                    </span>
                    <span
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        onSelect({ kind: "sfx", id: sfx.id });
                        if (!onSfxTiming) return;
                        dragRef.current = {
                          mode: "sfx-end",
                          sfxId: sfx.id,
                          startX: event.clientX,
                          origStart: sfx.start,
                          origTrimStart: sfx.trimStart,
                          origTrimEnd: sfx.trimEnd,
                          assetDuration: assetDur,
                        };
                        event.preventDefault();
                      }}
                      className={`absolute -right-1 top-0 bottom-0 z-10 w-2 cursor-ew-resize touch-none rounded-r-md ${
                        isSelected ? "bg-accent" : "bg-transparent group-hover:bg-accent/55"
                      }`}
                    />
                  </div>
                );
              })}
            </div>

            {/* Magnetic Snap Guide Line */}
            {snapGuideTime !== null && (
              <div
                aria-hidden="true"
                style={{ left: snapGuideTime * pxPerSec }}
                className="pointer-events-none absolute top-6 bottom-0 z-20 w-px -translate-x-1/2 bg-accent/90 shadow-[0_0_6px_var(--color-accent)]"
              />
            )}

            {/* Playhead */}
            {clips.length > 0 && (
              <div
                style={{ left: playheadX }}
                className="pointer-events-none absolute top-0 bottom-0 z-30 w-[2px] -translate-x-1/2 bg-accent"
              >
                <span className="absolute -left-[5px] top-0 h-3 w-3 rounded-b-sm rounded-t-[2px] bg-accent shadow-sm" />
              </div>
            )}
          </div>
        </div>
      </div>
      {/* Floating inline quick-picker popover anchored above the clicked seam */}
      {openSeam && onTransitionChange && (() => {
        const seamIdx = clips.findIndex((c) => c.key === openSeam.clipKey);
        const seamClip = seamIdx > 0 ? clips[seamIdx] : null;
        if (!seamClip) return null;
        const seamActive = seamClip.transition.type !== "none";
        return (
          <div
            ref={popoverRef}
            data-modal-dialog
            role="dialog"
            aria-label={isId ? "Pilih transisi cepat" : "Quick transition picker"}
            style={{ left: openSeam.left, bottom: openSeam.bottom }}
            className="fixed z-50 w-[276px] rounded-xl border border-line-strong bg-surface p-2.5 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between border-b border-line pb-1.5">
              <span className="font-mono text-[10.5px] font-semibold text-ink">
                {seamIdx} → {seamIdx + 1} ·{" "}
                <span className="text-accent">
                  {seamActive
                    ? TRANSITIONS.find((tr) => tr.id === seamClip.transition.type)?.name ??
                      seamClip.transition.type
                    : t("transition.cut")}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setOpenSeam(null)}
                aria-label={isId ? "Tutup" : "Close"}
                className="grid h-5 w-5 place-items-center rounded text-muted hover:bg-ink/[0.06] hover:text-ink cursor-pointer"
              >
                <XIcon className="h-3 w-3" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {QUICK_TRANSITIONS.map((opt) => {
                const selected = seamClip.transition.type === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onTransitionChange(seamClip.key, {
                        type: opt.id,
                        duration: seamClip.transition.duration || 0.6,
                        easing: seamClip.transition.easing ?? "easeInOutCubic",
                        bezier: seamClip.transition.bezier,
                      });
                      if (opt.id !== "none" && onTransitionPreview) {
                        window.setTimeout(() => onTransitionPreview(seamClip.key), 50);
                      }
                    }}
                    className={`focus-ring truncate rounded-md px-1.5 py-1.5 text-[10px] font-semibold transition cursor-pointer ${
                      selected
                        ? "bg-accent text-accent-ink"
                        : "bg-paper text-ink/85 hover:bg-ink/[0.06] hover:text-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 flex items-center gap-2 border-t border-line pt-2">
              <input
                type="range"
                min={0.15}
                max={MAX_TRANSITION}
                step={0.05}
                disabled={!seamActive}
                value={seamClip.transition.duration}
                onChange={(event) =>
                  onTransitionChange(seamClip.key, {
                    ...seamClip.transition,
                    duration: Number(event.target.value),
                  })
                }
                className="focus-ring flex-1 disabled:opacity-35"
                aria-label={isId ? "Durasi transisi" : "Transition duration"}
              />
              <span className="w-9 text-right font-mono text-[10px] tabular-nums text-muted">
                {seamClip.transition.duration.toFixed(2)}s
              </span>
            </div>

            <div className={`mt-2 ${!seamActive ? "pointer-events-none opacity-45" : ""}`}>
              <EasingControlButton
                label={isId ? "Kurva easing" : "Ease curve"}
                value={seamClip.transition.easing ?? "easeInOutCubic"}
                bezier={seamClip.transition.bezier}
                onChange={(nextEasing, nextBezier) =>
                  onTransitionChange(seamClip.key, {
                    ...seamClip.transition,
                    easing: nextEasing,
                    bezier: nextBezier,
                  })
                }
              />
            </div>

            <div className="mt-2 flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1">
                {onTransitionPreview && (
                  <button
                    type="button"
                    disabled={!seamActive}
                    onClick={() => onTransitionPreview(seamClip.key)}
                    title={t("transition.previewAria")}
                    className="focus-ring inline-flex h-6 items-center gap-1 rounded-md border border-line bg-paper px-2 text-[10px] font-semibold text-accent transition hover:border-accent disabled:opacity-35 cursor-pointer"
                  >
                    <PlayIcon className="h-2.5 w-2.5" />
                    <span>{isId ? "Tes" : "Play"}</span>
                  </button>
                )}
                {onTransitionApplyAll && clips.length > 2 && (
                  <button
                    type="button"
                    onClick={() => onTransitionApplyAll({ ...seamClip.transition })}
                    className="focus-ring h-6 rounded-md border border-line bg-paper px-2 text-[10px] font-semibold text-ink transition hover:border-accent cursor-pointer"
                  >
                    {isId ? "Semua" : "All cuts"}
                  </button>
                )}
              </div>
              {onOpenTransitions && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenSeam(null);
                    onOpenTransitions();
                  }}
                  className="focus-ring h-6 rounded-md px-2 text-[10px] font-semibold text-muted transition hover:bg-ink/[0.05] hover:text-ink cursor-pointer"
                >
                  {isId ? `Lainnya (${TRANSITIONS.length})` : `More (${TRANSITIONS.length})`}
                </button>
              )}
            </div>
          </div>
        );
      })()}
    </section>
  );
}
