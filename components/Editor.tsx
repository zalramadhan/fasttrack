"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PreviewStage, { type PreviewHandle } from "./PreviewStage";
import SourceCard from "./SourceCard";
import AudioPanel from "./AudioPanel";
import TransitionPanel from "./TransitionPanel";
import VideoFramePanel from "./VideoFramePanel";
import TextPanel from "./TextPanel";
import OverlayPanel from "./OverlayPanel";
import ExportPanel, { bitrateForQuality, type ExportQuality, type ExportUIState } from "./ExportPanel";
import { exportVideo, type ExportCodec, type ExportFormat, type GifExportOptions } from "@/lib/export-client";
import StudioTimeline, { type StudioSelection } from "./StudioTimeline";
import StudioInspector from "./StudioInspector";
import ShortcutsModal from "./ShortcutsModal";
import EffectsLibraryPanel, { type EffectTargetKind } from "./EffectsLibraryPanel";
import AiToolsPanel, { type AiToolSubTab } from "./AiToolsPanel";
import { Sparkles, Wand2 } from "lucide-react";
import { clamp, formatTime, uid } from "@/lib/format";
import { ensureFont } from "@/lib/fonts";
import { probeImage, probeVideo, uploadMedia } from "@/lib/media";
import { CARD_TEMPLATES, type CardTemplate } from "@/lib/presets";
import {
  buildTimeline,
  clipLength,
  clipSpeed,
  createDefaultAdjustmentLayer,
  DEFAULT_IMAGE_CLIP_DURATION,
  DEFAULT_TRACKS,
  DEFAULT_TRANSITION,
  DEFAULT_VIDEO_FRAME,
  effectiveClipSourceDuration,
  freeVideoClipLength,
  MAX_CLIPS,
  MAX_DURATION,
  nestedSequenceDuration,
  normalizeTracks,
  outputSize,
  PRIMARY_OVERLAY_TRACK_ID,
  PRIMARY_TEXT_TRACK_ID,
  PRIMARY_VIDEO_TRACK_ID,
  sampleOverlayKeyframes,
  sampleTextKeyframes,
  sortAdjustmentKeyframes,
  sortBlurKeyframes,
  sortEffectKeyframes,
  sortKeyframes,
  sortTransformKeyframes,
  timelineDuration,
  timelineIndexAt,
  type AdjustmentLayer,
  type AspectRatio,
  type Clip,
  type ClipTransition,
  type EditorStep,
  type FreeVideoClip,
  type ImageOverlay,
  type LayerEffect,
  type MediaAsset,
  type NestedSequence,
  type NormalizedTextKeyframe,
  type PosterizeFps,
  type PresetSoundRef,
  type PreviewQuality,
  type SavedPreset,
  type SavedProject,
  type SfxBookmark,
  type SfxCategory,
  type SfxClip,
  type TextAnimation,
  type TextKeyframe,
  type TextLayer,
  type TrackDescriptor,
  type VideoFrame,
} from "@/lib/types";
import {
  readLocalSavedPresets,
  readLocalSfxBookmarks,
  VALIDATION_LIMITS,
  writeLocalSavedPresets,
  writeLocalSfxBookmarks,
} from "@/lib/local-store";
import {
  AlertIcon,
  CopyIcon,
  DownloadIcon,
  FilmIcon,
  FrameIcon,
  HelpIcon,
  KeyboardIcon,
  MenuIcon,
  MusicIcon,
  RedoIcon,
  RefreshIcon,
  ResetIcon,
  SaveIcon,
  ScissorsIcon,
  SlidersIcon,
  SpinnerIcon,
  StickerIcon,
  TemplateIcon,
  TransitionIcon,
  TrashIcon,
  TypeIcon,
  UndoIcon,
  VolumeIcon,
  VolumeMuteIcon,
  XIcon,
} from "./icons";
import ThemeToggle from "./ThemeToggle";
import LanguageToggle from "./LanguageToggle";
import OnboardingTutorial from "./OnboardingTutorial";
import { Wordmark } from "./Logo";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { isLoopEffect } from "@/lib/text-animations";

const initialState: ExportUIState = {
  running: false,
  stage: "idle",
  frame: 0,
  totalFrames: 0,
  encode: 0,
  error: null,
  downloadUrl: null,
  fileName: null,
  startedAt: null,
};

type HistorySnapshot = {
  clips: Clip[];
  music: MediaAsset | null;
  videoFrame: VideoFrame;
  ratio: AspectRatio;
  layers: TextLayer[];
  overlays?: ImageOverlay[];
  adjustmentLayers?: AdjustmentLayer[];
  nestedSequences?: Record<string, NestedSequence>;
  tracks?: TrackDescriptor[];
  extraVideoClips?: FreeVideoClip[];
  sfxClips?: SfxClip[];
  sourceVolume: number;
  muted: boolean;
  musicVolume: number;
  musicOffset: number;
  musicFadeIn: number;
  musicFadeOut: number;
  sfxVolume?: number;
  sfxMuted?: boolean;
};

type ToolTab = "media" | "text" | "stickers" | "effects" | "ai" | "templates" | "transitions" | "audio" | "frame";
type MobileSheet = ToolTab | "inspector" | null;

const MAX_HISTORY = 40;
const MIN_SPLIT_GAP = 0.2;

const TOOL_ITEMS: {
  id: ToolTab;
  labelKey: MessageKey;
  icon: (p: { className?: string }) => React.ReactNode;
}[] = [
  { id: "media", labelKey: "studio.toolMedia", icon: FilmIcon },
  { id: "text", labelKey: "studio.toolText", icon: TypeIcon },
  { id: "stickers", labelKey: "studio.toolStickers", icon: StickerIcon },
  { id: "effects", labelKey: "studio.toolEffects", icon: Sparkles },
  { id: "ai", labelKey: "studio.toolAi", icon: Wand2 },
  { id: "templates", labelKey: "studio.toolTemplates", icon: TemplateIcon },
  { id: "transitions", labelKey: "studio.toolTransitions", icon: TransitionIcon },
  { id: "audio", labelKey: "studio.toolAudio", icon: MusicIcon },
  { id: "frame", labelKey: "studio.toolFrame", icon: FrameIcon },
];

function makeLayer(start: number, end: number, text: string): TextLayer {
  return {
    id: uid("layer"),
    text,
    fontFamily: "Inter",
    fontSize: 92,
    fontWeight: 700,
    letterSpacing: 0,
    lineHeight: 1.15,
    color: "#ffffff",
    outlineWidth: 0,
    outlineColor: "#000000",
    transform: "none",
    align: "center",
    x: 0.5,
    y: 0.5,
    maxWidth: 0.86,
    start,
    end,
    enter: "fade",
    exit: "none",
    animDuration: 0.45,
    loopSpeed: 1,
  };
}

type Props = {
  /** Project restored from browser localStorage. */
  initialProject?: SavedProject | null;
  /** Error from the queued source that was handed over before the editor opened. */
  initialError?: string | null;
  onSaveProject: (project: SavedProject) => Promise<void>;
};

export default function Editor({
  initialProject,
  initialError,
  onSaveProject,
}: Props) {
  const { t, errorText, lang } = useI18n();
  const saved = initialProject ?? null;

  const [clips, setClips] = useState<Clip[]>(() => saved?.clips ?? []);
  const [mediaBin, setMediaBin] = useState<MediaAsset[]>(() => {
    const initial = Array.isArray(saved?.mediaBin) ? saved!.mediaBin : [];
    const seen = new Set(initial.map((a) => a.id));
    const merged = [...initial];
    for (const c of saved?.clips ?? []) {
      if (c?.asset && !seen.has(c.asset.id)) {
        seen.add(c.asset.id);
        merged.push(c.asset);
      }
    }
    return merged;
  });
  const [music, setMusic] = useState<MediaAsset | null>(() => saved?.music ?? null);
  const [videoFrame, setVideoFrame] = useState<VideoFrame>(
    () => saved?.videoFrame ?? DEFAULT_VIDEO_FRAME,
  );
  const [ratio, setRatio] = useState<AspectRatio>(() => saved?.ratio ?? "9:16");
  const [layers, setLayers] = useState<TextLayer[]>(() => saved?.layers ?? []);
  const [overlays, setOverlays] = useState<ImageOverlay[]>(() => saved?.overlays ?? []);
  const [adjustmentLayers, setAdjustmentLayers] = useState<AdjustmentLayer[]>(
    () => saved?.adjustmentLayers ?? [],
  );
  const [nestedSequences, setNestedSequences] = useState<Record<string, NestedSequence>>(
    () => saved?.nestedSequences ?? {},
  );
  const [tracks, setTracks] = useState<TrackDescriptor[]>(() => normalizeTracks(saved?.tracks));
  const [extraVideoClips, setExtraVideoClips] = useState<FreeVideoClip[]>(
    () => saved?.extraVideoClips ?? [],
  );
  const [activeSequenceId, setActiveSequenceId] = useState<string>("main");
  const [selectedClipKeys, setSelectedClipKeys] = useState<string[]>([]);
  const [savedPresets, setSavedPresets] = useState<SavedPreset[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(false);
  const [sfxBookmarks, setSfxBookmarks] = useState<SfxBookmark[]>([]);
  const [effectTargetKind, setEffectTargetKind] = useState<EffectTargetKind>("clip");
  const [sfxClips, setSfxClips] = useState<SfxClip[]>(() => saved?.sfxClips ?? []);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => saved?.selectedId ?? null,
  );
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [selection, setSelection] = useState<StudioSelection>(() => {
    if (saved?.selectedId) return { kind: "text", id: saved.selectedId };
    if (saved?.clips?.length) return { kind: "clip", key: saved.clips[0].key };
    return null;
  });
  const [activeTool, setActiveTool] = useState<ToolTab>("media");
  const [aiSubTab, setAiSubTab] = useState<AiToolSubTab>("bg");
  const [mobileSheet, setMobileSheet] = useState<MobileSheet>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [shortcutToast, setShortcutToast] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(() => saved?.time ?? 0);
  const [resolution, setResolution] = useState<360 | 720 | 1080>(() =>
    saved?.resolution === 720 ? 720 : 1080,
  );
  const [fps, setFps] = useState<30 | 60>(() => (saved?.fps === 60 ? 60 : 30));
  const [exportName, setExportName] = useState<string>(() => saved?.exportName ?? "");
  const [exportFormat, setExportFormat] = useState<ExportFormat>("auto");
  const [exportCodec, setExportCodec] = useState<ExportCodec>("auto");
  const [gifOptions, setGifOptions] = useState<GifExportOptions>({ width: 480, fps: 12 });
  const clipboardRef = useRef<
    | { kind: "clip"; item: Clip }
    | { kind: "text"; item: TextLayer }
    | { kind: "overlay"; item: ImageOverlay }
    | { kind: "sfx"; item: SfxClip }
    | { kind: "adjustment"; item: AdjustmentLayer }
    | { kind: "extraVideo"; item: FreeVideoClip }
    | null
  >(null);
  const [timelineZoomCmd, setTimelineZoomCmd] = useState<{
    id: number;
    action: "in" | "out" | "fit";
  } | null>(null);
  const [openAutoCaptionSignal, setOpenAutoCaptionSignal] = useState(0);
  const triggerTimelineZoom = useCallback((action: "in" | "out" | "fit") => {
    setTimelineZoomCmd({ id: Date.now() + Math.random(), action });
  }, []);
  const [previewQuality, setPreviewQuality] = useState<PreviewQuality>(
    () => saved?.previewQuality ?? "full",
  );
  const [quality, setQuality] = useState<ExportQuality>(
    () => saved?.quality ?? "standard",
  );
  const [step] = useState<EditorStep>(() => saved?.step ?? "trim");
  const [sourceVolume, setSourceVolume] = useState(() => saved?.sourceVolume ?? 1);
  const [muted, setMuted] = useState(() => saved?.muted ?? false);
  const [musicVolume, setMusicVolume] = useState(() => saved?.musicVolume ?? 0.7);
  const [musicOffset, setMusicOffset] = useState(() => saved?.musicOffset ?? 0);
  const [musicFadeIn, setMusicFadeIn] = useState(() => saved?.musicFadeIn ?? 0);
  const [musicFadeOut, setMusicFadeOut] = useState(() => saved?.musicFadeOut ?? 0);
  const [sfxVolume, setSfxVolume] = useState(() => saved?.sfxVolume ?? 1);
  const [sfxMuted, setSfxMuted] = useState(() => saved?.sfxMuted ?? false);
  const [sourceBusy, setSourceBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [exportState, setExportState] = useState<ExportUIState>(initialState);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [autoSavedNotice, setAutoSavedNotice] = useState(false);
  const [expiredIds, setExpiredIds] = useState<Set<string>>(() => new Set());
  const [replacingMusic, setReplacingMusic] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const saveNoticeTimer = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const shortcutToastTimerRef = useRef<number | null>(null);
  const handleSaveRef = useRef<() => Promise<void>>(async () => {});
  const addLayerRef = useRef<() => void>(() => {});
  const musicReplaceInputRef = useRef<HTMLInputElement | null>(null);
  const quickUploadInputRef = useRef<HTMLInputElement | null>(null);
  const extraVideoUploadInputRef = useRef<HTMLInputElement | null>(null);
  const pendingExtraTrackIdRef = useRef<string | null>(null);

  const previewRef = useRef<PreviewHandle | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const previewStopRef = useRef<number | null>(null);
  const transitionTypesRef = useRef<Map<string, string> | null>(null);
  const checkedMediaIdsRef = useRef<Set<string>>(new Set());
  const clipsRef = useRef<Clip[]>(clips);
  clipsRef.current = clips;
  const selectionRef = useRef<StudioSelection>(selection);
  selectionRef.current = selection;
  const timeRef = useRef(0);
  timeRef.current = time;
  const showShortcutToastRef = useRef<(msg: string) => void>(() => {});
  const clearPreviewStopRef = useRef<() => void>(() => {});

  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef(-1);
  const applyingHistoryRef = useRef(false);
  const autoSaveInitializedRef = useRef(false);
  const lastSavedJsonRef = useRef<string>("");

  const activeSequenceRef = useRef<string>(activeSequenceId);
  activeSequenceRef.current = activeSequenceId;
  const nestedSequencesRef = useRef<Record<string, NestedSequence>>(nestedSequences);
  nestedSequencesRef.current = nestedSequences;

  const activeClips = useMemo(
    () =>
      activeSequenceId === "main"
        ? clips
        : nestedSequences[activeSequenceId]?.clips ?? [],
    [activeSequenceId, clips, nestedSequences],
  );
  const activeSequenceName = useMemo(
    () =>
      activeSequenceId === "main"
        ? null
        : nestedSequences[activeSequenceId]?.name ?? "Nested Sequence",
    [activeSequenceId, nestedSequences],
  );

  const setActiveClips = useCallback((updater: (prev: Clip[]) => Clip[]) => {
    const seqId = activeSequenceRef.current;
    if (seqId === "main") {
      setClips(updater);
      return;
    }
    setNestedSequences((prev) => {
      const seq = prev[seqId];
      if (!seq) return prev;
      const nextClips = updater(seq.clips);
      if (nextClips === seq.clips) return prev;
      return {
        ...prev,
        [seqId]: { ...seq, clips: nextClips },
      };
    });
  }, []);

  const timeline = useMemo(() => buildTimeline(activeClips), [activeClips]);
  const totalDuration = useMemo(() => timelineDuration(timeline), [timeline]);
  const mainTimeline = useMemo(() => buildTimeline(clips), [clips]);
  const mainDuration = useMemo(() => timelineDuration(mainTimeline), [mainTimeline]);
  const exportSize = outputSize(ratio, resolution);
  const bitrateMbps = bitrateForQuality(quality);

  const updateSelection = useCallback((next: StudioSelection) => {
    setSelection((prev) => {
      if (prev === next) return prev;
      if (!prev || !next || prev.kind !== next.kind) return next;
      if (prev.kind === "clip" && next.kind === "clip" && prev.key === next.key) return prev;
      if (prev.kind === "text" && next.kind === "text" && prev.id === next.id) return prev;
      if (prev.kind === "overlay" && next.kind === "overlay" && prev.id === next.id) return prev;
      if (prev.kind === "adjustment" && next.kind === "adjustment" && prev.id === next.id) return prev;
      if (prev.kind === "sfx" && next.kind === "sfx" && prev.id === next.id) return prev;
      if (prev.kind === "extraVideo" && next.kind === "extraVideo" && prev.id === next.id) return prev;
      if (
        prev.kind === "transition" &&
        next.kind === "transition" &&
        prev.clipKey === next.clipKey
      ) {
        return prev;
      }
      if (prev.kind === "music" && next.kind === "music") return prev;
      return next;
    });
    if (next?.kind === "text") {
      setSelectedId((prev) => (prev === next.id ? prev : next.id));
      setSelectedOverlayId((prev) => (prev === null ? prev : null));
    } else if (next?.kind === "overlay") {
      setSelectedOverlayId((prev) => (prev === next.id ? prev : next.id));
      setSelectedId((prev) => (prev === null ? prev : null));
    } else {
      setSelectedId((prev) => (prev === null ? prev : null));
      setSelectedOverlayId((prev) => (prev === null ? prev : null));
    }
  }, []);

  useEffect(() => {
    if (resolution === 360) setResolution(720);
  }, [resolution]);

  useEffect(() => {
    void ensureFont("Inter", 400);
    void ensureFont("Inter", 500);
    void ensureFont("Inter", 600);
  }, []);

  useEffect(() => {
    for (const layer of layers) {
      void ensureFont(layer.fontFamily, 400);
      void ensureFont(layer.fontFamily, layer.fontWeight);
    }
  }, [layers]);

  // Keep text timing and selection consistent whenever clips change.
  useEffect(() => {
    setTime((prev) => {
      const next = clamp(prev, 0, Math.max(0, totalDuration - 0.05));
      return next === prev ? prev : next;
    });
    setLayers((prev) => {
      if (!prev.length) return prev;
      let changed = false;
      const next = prev.map((layer) => {
        const start = clamp(layer.start, 0, Math.max(0, totalDuration - 0.1));
        const end = clamp(layer.end, start + 0.1, Math.max(start + 0.1, totalDuration));
        if (start === layer.start && end === layer.end) return layer;
        changed = true;
        return { ...layer, start, end };
      });
      return changed ? next : prev;
    });
    setOverlays((prev) => {
      if (!prev.length) return prev;
      let changed = false;
      const next = prev.map((overlay) => {
        const start = clamp(overlay.start, 0, Math.max(0, totalDuration - 0.1));
        const end = clamp(overlay.end, start + 0.1, Math.max(start + 0.1, totalDuration));
        if (start === overlay.start && end === overlay.end) return overlay;
        changed = true;
        return { ...overlay, start, end };
      });
      return changed ? next : prev;
    });
    setSfxClips((prev) => {
      if (!prev.length) return prev;
      const maxStart = Math.max(0, totalDuration - 0.1);
      let changed = false;
      const next = prev.map((sfx) => {
        const start = clamp(sfx.start, 0, maxStart);
        if (start === sfx.start) return sfx;
        changed = true;
        return { ...sfx, start };
      });
      return changed ? next : prev;
    });
    setAdjustmentLayers((prev) => {
      if (!prev.length) return prev;
      let changed = false;
      const next = prev.map((adj) => {
        const start = clamp(adj.start, 0, Math.max(0, mainDuration - 0.1));
        const end = clamp(adj.end, start + 0.1, Math.max(start + 0.1, mainDuration));
        if (start === adj.start && end === adj.end) return adj;
        changed = true;
        return { ...adj, start, end };
      });
      return changed ? next : prev;
    });
  }, [totalDuration, mainDuration]);

  useEffect(() => {
    if (!selection) return;
    if (selection.kind === "clip" || selection.kind === "transition") {
      const targetKey = selection.kind === "clip" ? selection.key : selection.clipKey;
      if (!activeClips.some((c) => c.key === targetKey)) {
        updateSelection(activeClips.length ? { kind: "clip", key: activeClips[0].key } : null);
      }
    } else if (selection.kind === "text") {
      if (!layers.some((l) => l.id === selection.id)) {
        updateSelection(null);
      }
    } else if (selection.kind === "overlay") {
      if (!overlays.some((o) => o.id === selection.id)) {
        updateSelection(null);
      }
    } else if (selection.kind === "adjustment") {
      if (!adjustmentLayers.some((a) => a.id === selection.id)) {
        updateSelection(null);
      }
    } else if (selection.kind === "sfx") {
      if (!sfxClips.some((s) => s.id === selection.id)) {
        updateSelection(null);
      }
    } else if (selection.kind === "extraVideo") {
      if (!extraVideoClips.some((c) => c.id === selection.id)) {
        updateSelection(null);
      }
    } else if (selection.kind === "music" && !music) {
      updateSelection(null);
    }
  }, [activeClips, layers, overlays, adjustmentLayers, sfxClips, extraVideoClips, music, selection, updateSelection]);

  // Load saved text+animation+sound presets from localStorage.
  useEffect(() => {
    setSavedPresets(readLocalSavedPresets());
    setPresetsLoading(false);
  }, []);

  // Load bookmarked SFX collection from localStorage.
  useEffect(() => {
    setSfxBookmarks(readLocalSfxBookmarks());
  }, []);

  // Keep Effect Library target aligned with the user's latest timeline selection.
  useEffect(() => {
    if (selection?.kind === "text") setEffectTargetKind("text");
    else if (selection?.kind === "overlay") setEffectTargetKind("overlay");
    else if (selection?.kind === "adjustment") setEffectTargetKind("adjustment");
    else if (selection?.kind === "extraVideo") setEffectTargetKind("extraVideo");
    else if (selection?.kind === "clip") setEffectTargetKind("clip");
  }, [selection]);

  // Media files live directly in browser object URLs; no server HEAD expiry checks needed.

  const editableSnapshotJson = useMemo(() => {
    const snapshot: HistorySnapshot = {
      clips,
      music,
      videoFrame,
      ratio,
      layers,
      overlays,
      adjustmentLayers,
      nestedSequences,
      tracks,
      extraVideoClips,
      sfxClips,
      sourceVolume,
      muted,
      musicVolume,
      musicOffset,
      musicFadeIn,
      musicFadeOut,
      sfxVolume,
      sfxMuted,
    };
    return JSON.stringify(snapshot);
  }, [
    clips,
    music,
    videoFrame,
    ratio,
    layers,
    overlays,
    adjustmentLayers,
    nestedSequences,
    tracks,
    extraVideoClips,
    sfxClips,
    sourceVolume,
    muted,
    musicVolume,
    musicOffset,
    musicFadeIn,
    musicFadeOut,
    sfxVolume,
    sfxMuted,
  ]);

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(
      historyIndexRef.current >= 0 &&
        historyIndexRef.current < historyRef.current.length - 1,
    );
  }, []);

  useEffect(() => {
    if (historyIndexRef.current === -1) {
      historyRef.current = [editableSnapshotJson];
      historyIndexRef.current = 0;
      syncHistoryFlags();
      return;
    }
    if (applyingHistoryRef.current) {
      applyingHistoryRef.current = false;
      syncHistoryFlags();
      return;
    }
    const timer = window.setTimeout(() => {
      const current = historyRef.current[historyIndexRef.current];
      if (current === editableSnapshotJson) return;
      const sliced = historyRef.current.slice(0, historyIndexRef.current + 1);
      sliced.push(editableSnapshotJson);
      if (sliced.length > MAX_HISTORY) sliced.shift();
      historyRef.current = sliced;
      historyIndexRef.current = sliced.length - 1;
      syncHistoryFlags();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [editableSnapshotJson, syncHistoryFlags]);

  const applyHistoryEntry = useCallback(
    (index: number) => {
      const raw = historyRef.current[index];
      if (!raw) return;
      try {
        const snap = JSON.parse(raw) as HistorySnapshot;
        applyingHistoryRef.current = true;
        historyIndexRef.current = index;
        setClips(snap.clips);
        setMusic(snap.music);
        setVideoFrame(snap.videoFrame);
        setRatio(snap.ratio);
        setLayers(snap.layers);
        setOverlays(snap.overlays ?? []);
        setAdjustmentLayers(snap.adjustmentLayers ?? []);
        setNestedSequences(snap.nestedSequences ?? {});
        setTracks(normalizeTracks(snap.tracks));
        setExtraVideoClips(snap.extraVideoClips ?? []);
        setSfxClips(snap.sfxClips ?? []);
        setSourceVolume(snap.sourceVolume);
        setMuted(snap.muted);
        setMusicVolume(snap.musicVolume);
        setMusicOffset(snap.musicOffset);
        setMusicFadeIn(snap.musicFadeIn ?? 0);
        setMusicFadeOut(snap.musicFadeOut ?? 0);
        setSfxVolume(snap.sfxVolume ?? 1);
        setSfxMuted(snap.sfxMuted ?? false);
        setExportState(initialState);
        syncHistoryFlags();
        requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
      } catch {
        // Ignore corrupt history entry.
      }
    },
    [syncHistoryFlags],
  );

  const handleUndo = useCallback(() => {
    if (historyIndexRef.current <= 0) return;
    applyHistoryEntry(historyIndexRef.current - 1);
  }, [applyHistoryEntry]);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    applyHistoryEntry(historyIndexRef.current + 1);
  }, [applyHistoryEntry]);

  // Compute split eligibility at current playhead.
  const splitStatus = useMemo(() => {
    if (!timeline.length) return { canSplit: false, reason: null as string | null, item: null as (typeof timeline)[number] | null, local: 0 };
    if (activeClips.length >= MAX_CLIPS) {
      return {
        canSplit: false,
        reason: t("studio.splitDisabledMax", { count: MAX_CLIPS }),
        item: null,
        local: 0,
      };
    }
    const idx = timelineIndexAt(timeline, time);
    const item = timeline[idx];
    if (!item) return { canSplit: false, reason: null, item: null, local: 0 };
    const local = time - item.offset;
    if (local < MIN_SPLIT_GAP || item.length - local < MIN_SPLIT_GAP) {
      return {
        canSplit: false,
        reason: t("studio.splitDisabledEdge"),
        item,
        local,
      };
    }
    return { canSplit: true, reason: null, item, local };
  }, [timeline, activeClips.length, time, t]);

  const splitAtPlayhead = useCallback(() => {
    if (!splitStatus.canSplit || !splitStatus.item) return;
    const { item, local } = splitStatus;
    const splitPoint = Math.round((item.clip.trimStart + local * clipSpeed(item.clip)) * 100) / 100;
    if (
      splitPoint - item.clip.trimStart < MIN_SPLIT_GAP ||
      item.clip.trimEnd - splitPoint < MIN_SPLIT_GAP
    ) {
      return;
    }
    const first: Clip = { ...item.clip, trimEnd: splitPoint };
    const second: Clip = {
      key: uid("clip"),
      asset: item.clip.asset,
      trimStart: splitPoint,
      trimEnd: item.clip.trimEnd,
      transition: { type: "none", duration: 0.6 },
      volume: item.clip.volume,
      muted: item.clip.muted,
      speed: item.clip.speed,
      flipH: item.clip.flipH,
      flipV: item.clip.flipV,
      rotate: item.clip.rotate,
      zoom: item.clip.zoom,
      nestedId: item.clip.nestedId,
      nestedName: item.clip.nestedName,
    };
    setActiveClips((prev) => {
      if (prev.length >= MAX_CLIPS) return prev;
      const idx = prev.findIndex((c) => c.key === item.clip.key);
      if (idx === -1) return prev;
      const next = [...prev];
      next.splice(idx, 1, first, second);
      return next;
    });
    updateSelection({ kind: "clip", key: second.key });
    setExportState(initialState);
    requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
  }, [splitStatus, setActiveClips, updateSelection]);

  const duplicateClip = useCallback(
    (key: string) => {
      if (activeClips.length >= MAX_CLIPS) {
        setError(t("editor.projectMax", { count: MAX_CLIPS }));
        return;
      }
      const copyKey = uid("clip");
      setActiveClips((prev) => {
        if (prev.length >= MAX_CLIPS) return prev;
        const idx = prev.findIndex((c) => c.key === key);
        if (idx === -1) return prev;
        const target = prev[idx];
        const copy: Clip = {
          ...target,
          key: copyKey,
          transition: { type: "none", duration: 0.6 },
        };
        const next = [...prev];
        next.splice(idx + 1, 0, copy);
        return next;
      });
      updateSelection({ kind: "clip", key: copyKey });
      setExportState(initialState);
    },
    [activeClips.length, setActiveClips, t, updateSelection],
  );

  const updateClipVolume = useCallback(
    (key: string, volume: number) => {
      const clamped = clamp(volume, 0, 1);
      setActiveClips((prev) =>
        prev.map((clip) =>
          clip.key === key
            ? { ...clip, volume: clamped, muted: clamped <= 0.001 ? true : false }
            : clip,
        ),
      );
      setExportState(initialState);
    },
    [setActiveClips],
  );

  const updateClipSpeed = useCallback(
    (key: string, speed: number) => {
      const clamped = Math.round(clamp(speed, 0.5, 2) * 100) / 100;
      setActiveClips((prev) =>
        prev.map((clip) => (clip.key === key ? { ...clip, speed: clamped } : clip)),
      );
      setExportState(initialState);
      requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
    },
    [setActiveClips],
  );

  const updateClipTransform = useCallback(
    (
      key: string,
      patch: Partial<
        Pick<
          Clip,
          | "flipH"
          | "flipV"
          | "rotate"
          | "zoom"
          | "posterizeFps"
          | "blur"
          | "blurKeyframes"
          | "transformKeyframes"
        >
      >,
    ) => {
      setActiveClips((prev) =>
        prev.map((clip) => (clip.key === key ? { ...clip, ...patch } : clip)),
      );
      setExportState(initialState);
    },
    [setActiveClips],
  );

  const updateClipKeyframeTime = useCallback(
    (key: string, keyframeId: string, nextLocalTime: number) => {
      setActiveClips((prev) =>
        prev.map((clip) => {
          if (clip.key !== key || !clip.transformKeyframes?.length) return clip;
          const maxT = Math.max(0, clipLength(clip));
          const clamped = Math.round(clamp(nextLocalTime, 0, maxT) * 100) / 100;
          return {
            ...clip,
            transformKeyframes: sortTransformKeyframes(
              clip.transformKeyframes.map((kf) =>
                kf.id === keyframeId ? { ...kf, time: clamped } : kf,
              ),
            ),
          };
        }),
      );
      setExportState(initialState);
    },
    [setActiveClips],
  );

  const toggleClipMute = useCallback(
    (key: string) => {
      setActiveClips((prev) =>
        prev.map((clip) => {
          if (clip.key !== key) return clip;
          const currentlyMuted = Boolean(clip.muted || (clip.volume ?? 1) <= 0.001);
          return {
            ...clip,
            muted: !currentlyMuted,
            volume: currentlyMuted && (clip.volume ?? 1) <= 0.001 ? 1 : (clip.volume ?? 1),
          };
        }),
      );
      setExportState(initialState);
    },
    [setActiveClips],
  );

  const removeClip = useCallback(
    (key: string) => {
      setActiveClips((prev) => prev.filter((clip) => clip.key !== key));
      setSelectedClipKeys((prev) => prev.filter((k) => k !== key));
      setExportState(initialState);
      requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
    },
    [setActiveClips],
  );

  const duplicateLayer = useCallback(
    (id: string) => {
      const copyId = uid("layer");
      setLayers((prev) => {
        const target = prev.find((layer) => layer.id === id);
        if (!target) return prev;
        const copy: TextLayer = { ...target, id: copyId, y: clamp(target.y + 0.08, 0, 1) };
        return [...prev, copy];
      });
      updateSelection({ kind: "text", id: copyId });
    },
    [updateSelection],
  );

  const deleteLayer = useCallback((id: string) => {
    setLayers((prev) => prev.filter((layer) => layer.id !== id));
    setSelectedId((prev) => (prev === id ? null : prev));
    setSelection((prev) => (prev?.kind === "text" && prev.id === id ? null : prev));
  }, []);

  const reorderLayer = useCallback((id: string, direction: "up" | "down") => {
    setLayers((prev) => {
      const idx = prev.findIndex((l) => l.id === id);
      if (idx < 0) return prev;
      const target = direction === "up" ? idx + 1 : idx - 1;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
    setExportState(initialState);
  }, []);

  const updateOverlayKeyframeTime = useCallback(
    (overlayId: string, keyframeId: string, nextTime: number) => {
      setOverlays((prev) =>
        prev.map((ov) => {
          if (ov.id !== overlayId || !ov.keyframes?.length) return ov;
          const clamped = Math.round(clamp(nextTime, ov.start, ov.end) * 100) / 100;
          return {
            ...ov,
            keyframes: sortKeyframes(
              ov.keyframes.map((kf) =>
                kf.id === keyframeId ? { ...kf, time: clamped } : kf,
              ),
            ),
          };
        }),
      );
      setExportState(initialState);
    },
    [],
  );

  const batchAddLayers = useCallback(
    (
      items: { text: string; start: number; end: number }[],
      stylePatch?: Partial<TextLayer>,
      options?: { replaceExisting?: boolean },
    ) => {
      if (!items.length) return;
      if (stylePatch?.fontFamily) {
        void ensureFont(stylePatch.fontFamily, stylePatch.fontWeight ?? 700);
      }
      const batchId = stylePatch ? "auto-caption" : undefined;
      const created: TextLayer[] = items.map((item) => ({
        ...makeLayer(item.start, item.end, item.text),
        fontSize: 64,
        y: 0.82,
        bgColor: "#000000",
        bgOpacity: 0.62,
        bgPadding: 20,
        bgRadius: 16,
        ...(stylePatch ?? {}),
        ...(batchId ? { captionBatchId: batchId } : {}),
      }));
      setLayers((prev) => {
        const base = options?.replaceExisting
          ? prev.filter((layer) => !layer.captionBatchId)
          : prev;
        return [...base, ...created];
      });
      updateSelection({ kind: "text", id: created[0].id });
      setTime(created[0].start);
      setExportState(initialState);
    },
    [updateSelection],
  );

  const addOverlay = useCallback(
    (overlay: ImageOverlay) => {
      setOverlays((prev) => [...prev, overlay]);
      updateSelection({ kind: "overlay", id: overlay.id });
      setExportState(initialState);
    },
    [updateSelection],
  );

  const updateOverlay = useCallback((id: string, patch: Partial<ImageOverlay>) => {
    setOverlays((prev) => prev.map((ov) => (ov.id === id ? { ...ov, ...patch } : ov)));
    setExportState(initialState);
  }, []);

  const duplicateOverlay = useCallback(
    (id: string) => {
      const copyId = uid("ov");
      setOverlays((prev) => {
        const target = prev.find((ov) => ov.id === id);
        if (!target) return prev;
        return [
          ...prev,
          { ...target, id: copyId, x: clamp(target.x + 0.05, 0, 1), y: clamp(target.y + 0.05, 0, 1) },
        ];
      });
      updateSelection({ kind: "overlay", id: copyId });
      setExportState(initialState);
    },
    [updateSelection],
  );

  const deleteOverlay = useCallback((id: string) => {
    setOverlays((prev) => prev.filter((ov) => ov.id !== id));
    setSelectedOverlayId((prev) => (prev === id ? null : prev));
    setSelection((prev) => (prev?.kind === "overlay" && prev.id === id ? null : prev));
    setExportState(initialState);
  }, []);

  const reorderOverlay = useCallback((id: string, direction: "up" | "down") => {
    setOverlays((prev) => {
      const idx = prev.findIndex((o) => o.id === id);
      if (idx < 0) return prev;
      const target = direction === "up" ? idx + 1 : idx - 1;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
    setExportState(initialState);
  }, []);

  const updateOverlayTiming = useCallback((id: string, start: number, end: number) => {
    setOverlays((prev) =>
      prev.map((ov) => {
        if (ov.id !== id) return ov;
        if (!ov.keyframes?.length) return { ...ov, start, end };
        const oldDur = ov.end - ov.start;
        const newDur = end - start;
        const isPureMove = Math.abs(oldDur - newDur) < 0.02;
        const delta = start - ov.start;
        return {
          ...ov,
          start,
          end,
          keyframes: sortKeyframes(
            ov.keyframes.map((kf) => ({
              ...kf,
              time: Math.round(clamp(isPureMove ? kf.time + delta : kf.time, start, end) * 100) / 100,
            })),
          ),
        };
      }),
    );
    setExportState(initialState);
  }, []);

  const addSfxClip = useCallback(
    (clip: SfxClip) => {
      setSfxClips((prev) => [...prev, clip]);
      updateSelection({ kind: "sfx", id: clip.id });
      setExportState(initialState);
    },
    [updateSelection],
  );

  const updateSfxClip = useCallback((id: string, patch: Partial<SfxClip>) => {
    setSfxClips((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    setExportState(initialState);
  }, []);

  const updateSfxTiming = useCallback(
    (id: string, start: number, trimStart: number, trimEnd: number) => {
      setSfxClips((prev) =>
        prev.map((s) => (s.id === id ? { ...s, start, trimStart, trimEnd } : s)),
      );
      setExportState(initialState);
    },
    [],
  );

  const deleteSfxClip = useCallback(
    (id: string) => {
      setSfxClips((prev) => prev.filter((s) => s.id !== id));
      if (selectionRef.current?.kind === "sfx" && selectionRef.current.id === id) {
        updateSelection(null);
      }
      setExportState(initialState);
    },
    [updateSelection],
  );

  const duplicateSfxClip = useCallback(
    (id: string) => {
      setSfxClips((prev) => {
        const src = prev.find((s) => s.id === id);
        if (!src) return prev;
        const copy: SfxClip = {
          ...src,
          id: uid("sfx"),
          start: Number(Math.min(Math.max(0, totalDuration - 0.1), src.start + 0.5).toFixed(2)),
          label: `${src.label} copy`.slice(0, 32),
        };
        queueMicrotask(() => updateSelection({ kind: "sfx", id: copy.id }));
        return [...prev, copy];
      });
      setExportState(initialState);
    },
    [totalDuration, updateSelection],
  );

  const toggleSfxMute = useCallback((id: string) => {
    setSfxClips((prev) =>
      prev.map((s) => (s.id === id ? { ...s, muted: !s.muted } : s)),
    );
    setExportState(initialState);
  }, []);

  const addAdjustmentLayer = useCallback(() => {
    if (!mainDuration && !clipsRef.current.length) return;
    const dur = Math.max(0.5, mainDuration || totalDuration || 5);
    const start = Math.round(clamp(timeRef.current, 0, Math.max(0, dur - 0.5)) * 100) / 100;
    const end = Math.round(clamp(start + Math.min(3, dur), start + 0.3, dur) * 100) / 100;
    const created = createDefaultAdjustmentLayer(
      uid("adj"),
      `Adjustment ${adjustmentLayers.length + 1}`,
      start,
      end,
    );
    setAdjustmentLayers((prev) => [...prev, created]);
    updateSelection({ kind: "adjustment", id: created.id });
    setExportState(initialState);
  }, [adjustmentLayers.length, mainDuration, totalDuration, updateSelection]);

  const updateAdjustmentLayer = useCallback((id: string, patch: Partial<AdjustmentLayer>) => {
    setAdjustmentLayers((prev) =>
      prev.map((adj) => (adj.id === id ? { ...adj, ...patch } : adj)),
    );
    setExportState(initialState);
  }, []);

  const updateAdjustmentTiming = useCallback((id: string, start: number, end: number) => {
    setAdjustmentLayers((prev) =>
      prev.map((adj) => {
        if (adj.id !== id) return adj;
        if (!adj.keyframes?.length) return { ...adj, start, end };
        const oldDur = adj.end - adj.start;
        const newDur = end - start;
        const isPureMove = Math.abs(oldDur - newDur) < 0.02;
        const delta = start - adj.start;
        return {
          ...adj,
          start,
          end,
          keyframes: sortAdjustmentKeyframes(
            adj.keyframes.map((kf) => ({
              ...kf,
              time: Math.round(clamp(isPureMove ? kf.time + delta : kf.time, start, end) * 100) / 100,
            })),
          ),
        };
      }),
    );
    setExportState(initialState);
  }, []);

  const updateAdjustmentKeyframeTime = useCallback((id: string, kfId: string, kfTime: number) => {
    setAdjustmentLayers((prev) =>
      prev.map((adj) => {
        if (adj.id !== id || !adj.keyframes?.length) return adj;
        return {
          ...adj,
          keyframes: sortAdjustmentKeyframes(
            adj.keyframes.map((kf) =>
              kf.id === kfId
                ? { ...kf, time: Math.round(clamp(kfTime, adj.start, adj.end) * 100) / 100 }
                : kf,
            ),
          ),
        };
      }),
    );
    setExportState(initialState);
  }, []);

  const duplicateAdjustmentLayer = useCallback(
    (id: string) => {
      const copyId = uid("adj");
      setAdjustmentLayers((prev) => {
        const src = prev.find((a) => a.id === id);
        if (!src) return prev;
        return [...prev, { ...src, id: copyId, name: `${src.name} copy`.slice(0, 32) }];
      });
      updateSelection({ kind: "adjustment", id: copyId });
      setExportState(initialState);
    },
    [updateSelection],
  );

  const deleteAdjustmentLayer = useCallback((id: string) => {
    setAdjustmentLayers((prev) => prev.filter((a) => a.id !== id));
    setSelection((prev) => (prev?.kind === "adjustment" && prev.id === id ? null : prev));
    setExportState(initialState);
  }, []);

  const handleAddTrack = useCallback((kind: "video" | "text") => {
    setTracks((prev) => {
      const normalized = normalizeTracks(prev);
      if (normalized.length >= VALIDATION_LIMITS.MAX_TRACKS) return normalized;
      const prefix = kind === "video" ? "video:" : "text:";
      const labelPrefix = kind === "video" ? "V" : "T";
      const used = new Set(
        normalized
          .filter((tr) => tr.kind === kind)
          .map((tr) => Number.parseInt(tr.id.slice(prefix.length), 10))
          .filter((n) => Number.isFinite(n)),
      );
      let nextNum = 2;
      while (used.has(nextNum - 1)) nextNum += 1;
      const newTrack: TrackDescriptor = {
        id: `${prefix}${nextNum - 1}`,
        kind,
        label: `${labelPrefix}${nextNum}`,
      };
      return [...normalized, newTrack];
    });
    setExportState(initialState);
  }, []);

  const handleDeleteTrack = useCallback((trackId: string) => {
    if (
      trackId === PRIMARY_VIDEO_TRACK_ID ||
      trackId === PRIMARY_OVERLAY_TRACK_ID ||
      trackId === PRIMARY_TEXT_TRACK_ID
    ) {
      return;
    }
    setTracks((prev) => normalizeTracks(prev).filter((tr) => tr.id !== trackId));
    setLayers((prev) =>
      prev.some((l) => l.trackId === trackId)
        ? prev.map((l) => (l.trackId === trackId ? { ...l, trackId: PRIMARY_TEXT_TRACK_ID } : l))
        : prev,
    );
    setOverlays((prev) =>
      prev.some((o) => o.trackId === trackId)
        ? prev.map((o) => (o.trackId === trackId ? { ...o, trackId: PRIMARY_OVERLAY_TRACK_ID } : o))
        : prev,
    );
    setExtraVideoClips((prev) => prev.filter((c) => c.trackId !== trackId));
    setSelection((prev) => (prev?.kind === "extraVideo" ? null : prev));
    setExportState(initialState);
  }, []);

  const handleToggleTrackHidden = useCallback((trackId: string) => {
    setTracks((prev) =>
      normalizeTracks(prev).map((tr) =>
        tr.id === trackId ? { ...tr, hidden: !tr.hidden } : tr,
      ),
    );
    setExportState(initialState);
  }, []);

  const handleMoveTrack = useCallback((trackId: string, direction: "up" | "down") => {
    setTracks((prev) => {
      const list = [...normalizeTracks(prev)];
      const idx = list.findIndex((tr) => tr.id === trackId);
      if (idx === -1) return list;
      const target = direction === "up" ? idx + 1 : idx - 1;
      if (target < 0 || target >= list.length) return list;
      const [moved] = list.splice(idx, 1);
      list.splice(target, 0, moved);
      return list;
    });
    setExportState(initialState);
  }, []);

  const handleReorderTracks = useCallback((fromId: string, toId: string) => {
    if (fromId === toId) return;
    setTracks((prev) => {
      const list = [...normalizeTracks(prev)];
      const fromIdx = list.findIndex((tr) => tr.id === fromId);
      const toIdx = list.findIndex((tr) => tr.id === toId);
      if (fromIdx === -1 || toIdx === -1) return list;
      const [moved] = list.splice(fromIdx, 1);
      list.splice(toIdx, 0, moved);
      return list;
    });
    setExportState(initialState);
  }, []);

  const handleExtraVideoAdd = useCallback((trackId: string) => {
    if (extraVideoClips.length >= VALIDATION_LIMITS.MAX_EXTRA_VIDEO_CLIPS) {
      setError(`Maksimal ${VALIDATION_LIMITS.MAX_EXTRA_VIDEO_CLIPS} klip video layer tambahan.`);
      return;
    }
    pendingExtraTrackIdRef.current = trackId;
    extraVideoUploadInputRef.current?.click();
  }, [extraVideoClips.length]);

  const handleExtraVideoFilePicked = useCallback(
    async (file: File | undefined | null) => {
      const trackId = pendingExtraTrackIdRef.current;
      pendingExtraTrackIdRef.current = null;
      if (!file || !trackId) return;
      if (extraVideoClips.length >= VALIDATION_LIMITS.MAX_EXTRA_VIDEO_CLIPS) {
        setError(`Maksimal ${VALIDATION_LIMITS.MAX_EXTRA_VIDEO_CLIPS} klip video layer tambahan.`);
        return;
      }
      setSourceBusy(true);
      setError(null);
      try {
        const asset = await uploadMedia(file, "video");
        const meta = await probeVideo(asset.url);
        const duration = Number.isFinite(meta.duration) ? meta.duration : 0;
        if (!duration) throw new Error(t("editor.durationUnreadable"));
        checkedMediaIdsRef.current.add(asset.id);
        const created: FreeVideoClip = {
          id: uid("fv"),
          trackId,
          asset: { ...asset, duration, width: meta.width, height: meta.height },
          start: Math.round(Math.max(0, timeRef.current) * 100) / 100,
          trimStart: 0,
          trimEnd: Math.max(0.2, Math.min(duration, 15)),
          speed: 1,
          volume: 1,
          muted: false,
          opacity: 1,
          zoom: 1,
          rotate: 0,
          flipH: false,
          flipV: false,
          blur: 0,
        };
        setExtraVideoClips((prev) =>
          prev.length >= VALIDATION_LIMITS.MAX_EXTRA_VIDEO_CLIPS ? prev : [...prev, created],
        );
        updateSelection({ kind: "extraVideo", id: created.id });
        setExportState(initialState);
        requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
      } catch (err) {
        setError(err instanceof Error ? errorText(err.message) : t("common.uploadFailed"));
      } finally {
        setSourceBusy(false);
      }
    },
    [errorText, extraVideoClips.length, t, updateSelection],
  );

  const handleExtraVideoChange = useCallback((id: string, patch: Partial<FreeVideoClip>) => {
    setExtraVideoClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    setExportState(initialState);
    requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
  }, []);

  const handleExtraVideoTiming = useCallback(
    (id: string, start: number, trimStart: number, trimEnd: number, trackId?: string) => {
      setExtraVideoClips((prev) =>
        prev.map((c) => {
          if (c.id !== id) return c;
          const nextStart = Math.max(0, Math.round(start * 100) / 100);
          const nextTrimStart = Math.max(0, Math.round(trimStart * 100) / 100);
          const nextTrimEnd = Math.max(nextTrimStart + 0.1, Math.round(trimEnd * 100) / 100);
          const nextLen = freeVideoClipLength({
            ...c,
            trimStart: nextTrimStart,
            trimEnd: nextTrimEnd,
          });
          return {
            ...c,
            start: nextStart,
            trimStart: nextTrimStart,
            trimEnd: nextTrimEnd,
            ...(trackId ? { trackId } : {}),
            ...(c.blurKeyframes?.length
              ? {
                  blurKeyframes: sortBlurKeyframes(
                    c.blurKeyframes.map((kf) => ({
                      ...kf,
                      time: clamp(kf.time, 0, nextLen),
                    })),
                  ),
                }
              : {}),
            ...(c.transformKeyframes?.length
              ? {
                  transformKeyframes: sortTransformKeyframes(
                    c.transformKeyframes.map((kf) => ({
                      ...kf,
                      time: clamp(kf.time, 0, nextLen),
                    })),
                  ),
                }
              : {}),
            ...(c.effects?.some((fx) => fx.keyframes?.length)
              ? {
                  effects: c.effects.map((fx) =>
                    fx.keyframes?.length
                      ? {
                          ...fx,
                          keyframes: sortEffectKeyframes(
                            fx.keyframes.map((kf) => ({
                              ...kf,
                              time: clamp(kf.time, 0, nextLen),
                            })),
                          ),
                        }
                      : fx,
                  ),
                }
              : {}),
          };
        }),
      );
      setExportState(initialState);
    },
    [],
  );

  const handleExtraVideoDelete = useCallback(
    (id: string) => {
      setExtraVideoClips((prev) => prev.filter((c) => c.id !== id));
      if (selectionRef.current?.kind === "extraVideo" && selectionRef.current.id === id) {
        updateSelection(null);
      }
      setExportState(initialState);
    },
    [updateSelection],
  );

  const duplicateExtraVideo = useCallback(
    (id: string) => {
      if (extraVideoClips.length >= VALIDATION_LIMITS.MAX_EXTRA_VIDEO_CLIPS) return;
      const copyId = uid("fv");
      setExtraVideoClips((prev) => {
        if (prev.length >= VALIDATION_LIMITS.MAX_EXTRA_VIDEO_CLIPS) return prev;
        const src = prev.find((c) => c.id === id);
        if (!src) return prev;
        return [
          ...prev,
          { ...src, id: copyId, start: Math.round((src.start + 0.5) * 100) / 100 },
        ];
      });
      updateSelection({ kind: "extraVideo", id: copyId });
      setExportState(initialState);
    },
    [extraVideoClips.length, updateSelection],
  );

  const handleLayerTrackChange = useCallback((layerId: string, trackId: string) => {
    setLayers((prev) =>
      prev.map((l) => (l.id === layerId ? { ...l, trackId } : l)),
    );
    setExportState(initialState);
  }, []);

  const handleOverlayTrackChange = useCallback((overlayId: string, trackId: string) => {
    setOverlays((prev) =>
      prev.map((o) => (o.id === overlayId ? { ...o, trackId } : o)),
    );
    setExportState(initialState);
  }, []);

  const copySelected = useCallback((): string | null => {
    const sel = selectionRef.current;
    if (!sel) return null;
    const clone = <T,>(v: T): T =>
      typeof structuredClone === "function"
        ? structuredClone(v)
        : (JSON.parse(JSON.stringify(v)) as T);

    const isId = lang === "id";
    if (sel.kind === "clip") {
      const target = clipsRef.current.find((c) => c.key === sel.key);
      if (!target) return null;
      clipboardRef.current = { kind: "clip", item: clone(target) };
      return isId ? "Klip disalin" : "Clip copied";
    }
    if (sel.kind === "text") {
      const target = layers.find((l) => l.id === sel.id);
      if (!target) return null;
      clipboardRef.current = { kind: "text", item: clone(target) };
      return isId ? "Teks disalin" : "Text copied";
    }
    if (sel.kind === "overlay") {
      const target = overlays.find((o) => o.id === sel.id);
      if (!target) return null;
      clipboardRef.current = { kind: "overlay", item: clone(target) };
      return isId ? "Overlay disalin" : "Overlay copied";
    }
    if (sel.kind === "sfx") {
      const target = sfxClips.find((s) => s.id === sel.id);
      if (!target) return null;
      clipboardRef.current = { kind: "sfx", item: clone(target) };
      return isId ? "SFX/VO disalin" : "SFX/VO copied";
    }
    if (sel.kind === "adjustment") {
      const target = adjustmentLayers.find((a) => a.id === sel.id);
      if (!target) return null;
      clipboardRef.current = { kind: "adjustment", item: clone(target) };
      return isId ? "Adjustment disalin" : "Adjustment copied";
    }
    if (sel.kind === "extraVideo") {
      const target = extraVideoClips.find((f) => f.id === sel.id);
      if (!target) return null;
      clipboardRef.current = { kind: "extraVideo", item: clone(target) };
      return isId ? "Video tambahan disalin" : "Overlay video copied";
    }
    return null;
  }, [adjustmentLayers, extraVideoClips, lang, layers, overlays, sfxClips]);

  const pasteAtPlayhead = useCallback((): string | null => {
    const entry = clipboardRef.current;
    if (!entry) return null;
    const isId = lang === "id";
    const at = Math.max(0, Math.round(timeRef.current * 100) / 100);
    const maxDur = Math.max(1, totalDuration);

    if (entry.kind === "clip") {
      const newKey = uid("clip");
      const copy: Clip = { ...entry.item, key: newKey };
      setClips((prev) => {
        const next = [...prev];
        const tl = buildTimeline(prev);
        const curIdx = tl.length ? timelineIndexAt(tl, timeRef.current) : -1;
        next.splice(curIdx >= 0 ? curIdx + 1 : next.length, 0, copy);
        return next;
      });
      setExportState(initialState);
      updateSelection({ kind: "clip", key: newKey });
      return isId ? "Klip ditempel" : "Clip pasted";
    }
    if (entry.kind === "text") {
      const dur = Math.max(0.4, entry.item.end - entry.item.start);
      const start = Math.min(at, Math.max(0, maxDur - 0.3));
      const end = Math.round((start + dur) * 100) / 100;
      const delta = start - entry.item.start;
      const newId = uid("layer");
      const copy: TextLayer = {
        ...entry.item,
        id: newId,
        start,
        end,
        keyframes: entry.item.keyframes?.map((kf) => ({
          ...kf,
          id: uid("kf"),
          time: Math.max(0, Math.round((kf.time + delta) * 100) / 100),
        })),
      };
      setLayers((prev) => [...prev, copy]);
      setExportState(initialState);
      updateSelection({ kind: "text", id: newId });
      return isId ? `Teks ditempel di ${formatTime(start, true)}` : `Text pasted at ${formatTime(start, true)}`;
    }
    if (entry.kind === "overlay") {
      const dur = Math.max(0.4, entry.item.end - entry.item.start);
      const start = Math.min(at, Math.max(0, maxDur - 0.3));
      const end = Math.round((start + dur) * 100) / 100;
      const delta = start - entry.item.start;
      const newId = uid("ov");
      const copy: ImageOverlay = {
        ...entry.item,
        id: newId,
        start,
        end,
        keyframes: entry.item.keyframes?.map((kf) => ({
          ...kf,
          id: uid("kf"),
          time: Math.max(0, Math.round((kf.time + delta) * 100) / 100),
        })),
      };
      setOverlays((prev) => [...prev, copy]);
      setExportState(initialState);
      updateSelection({ kind: "overlay", id: newId });
      return isId ? `Overlay ditempel di ${formatTime(start, true)}` : `Overlay pasted at ${formatTime(start, true)}`;
    }
    if (entry.kind === "sfx") {
      const newId = uid("sfx");
      const start = Math.min(at, Math.max(0, maxDur - 0.2));
      const copy: SfxClip = {
        ...entry.item,
        id: newId,
        start,
      };
      setSfxClips((prev) => [...prev, copy]);
      setExportState(initialState);
      updateSelection({ kind: "sfx", id: newId });
      return isId ? `SFX/VO ditempel di ${formatTime(start, true)}` : `SFX/VO pasted at ${formatTime(start, true)}`;
    }
    if (entry.kind === "adjustment") {
      const dur = Math.max(0.4, entry.item.end - entry.item.start);
      const start = Math.min(at, Math.max(0, maxDur - 0.3));
      const end = Math.round((start + dur) * 100) / 100;
      const newId = uid("adj");
      const copy: AdjustmentLayer = {
        ...entry.item,
        id: newId,
        start,
        end,
      };
      setAdjustmentLayers((prev) => [...prev, copy]);
      setExportState(initialState);
      updateSelection({ kind: "adjustment", id: newId });
      return isId ? `Adjustment ditempel di ${formatTime(start, true)}` : `Adjustment pasted at ${formatTime(start, true)}`;
    }
    if (entry.kind === "extraVideo") {
      const newId = uid("fv");
      const start = Math.min(at, Math.max(0, maxDur - 0.2));
      const copy: FreeVideoClip = {
        ...entry.item,
        id: newId,
        start,
      };
      setExtraVideoClips((prev) => [...prev, copy]);
      setExportState(initialState);
      updateSelection({ kind: "extraVideo", id: newId });
      return isId ? `Video ditempel di ${formatTime(start, true)}` : `Video pasted at ${formatTime(start, true)}`;
    }
    return null;
  }, [lang, totalDuration, updateSelection]);

  const duplicateSelected = useCallback(() => {
    const sel = selectionRef.current;
    if (sel?.kind === "clip") duplicateClip(sel.key);
    else if (sel?.kind === "text") duplicateLayer(sel.id);
    else if (sel?.kind === "overlay") duplicateOverlay(sel.id);
    else if (sel?.kind === "adjustment") duplicateAdjustmentLayer(sel.id);
    else if (sel?.kind === "sfx") duplicateSfxClip(sel.id);
    else if (sel?.kind === "extraVideo") duplicateExtraVideo(sel.id);
  }, [
    duplicateClip,
    duplicateLayer,
    duplicateOverlay,
    duplicateAdjustmentLayer,
    duplicateSfxClip,
    duplicateExtraVideo,
  ]);

  const toggleMuteSelected = useCallback(() => {
    const sel = selectionRef.current;
    if (sel?.kind === "clip") toggleClipMute(sel.key);
    else if (sel?.kind === "sfx") toggleSfxMute(sel.id);
    else if (sel?.kind === "extraVideo") {
      setExtraVideoClips((prev) =>
        prev.map((c) => (c.id === sel.id ? { ...c, muted: !c.muted } : c)),
      );
      setExportState(initialState);
    } else setMuted((prev) => !prev);
  }, [toggleClipMute, toggleSfxMute]);

  const deleteSelected = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel) return;
    if (sel.kind === "text") deleteLayer(sel.id);
    else if (sel.kind === "overlay") deleteOverlay(sel.id);
    else if (sel.kind === "adjustment") deleteAdjustmentLayer(sel.id);
    else if (sel.kind === "sfx") deleteSfxClip(sel.id);
    else if (sel.kind === "extraVideo") handleExtraVideoDelete(sel.id);
    else if (sel.kind === "clip") removeClip(sel.key);
    else if (sel.kind === "music") {
      setMusic(null);
      setMusicOffset(0);
      updateSelection(null);
      setExportState(initialState);
    }
  }, [
    deleteLayer,
    deleteOverlay,
    deleteAdjustmentLayer,
    deleteSfxClip,
    handleExtraVideoDelete,
    removeClip,
    updateSelection,
  ]);

  // --- Nest Video handlers ---
  const toggleSelectClip = useCallback((clipKey: string, additive: boolean) => {
    if (!additive) {
      setSelectedClipKeys([clipKey]);
      return;
    }
    setSelectedClipKeys((prev) =>
      prev.includes(clipKey) ? prev.filter((k) => k !== clipKey) : [...prev, clipKey],
    );
  }, []);

  const nestSelectedClips = useCallback(() => {
    if (activeSequenceRef.current !== "main") return;
    const targetKeys =
      selectedClipKeys.length > 0
        ? selectedClipKeys
        : selectionRef.current?.kind === "clip"
          ? [selectionRef.current.key]
          : [];
    if (!targetKeys.length) return;
    const current = clipsRef.current;
    const ordered = current.filter((c) => targetKeys.includes(c.key));
    if (!ordered.length || ordered.some((c) => Boolean(c.nestedId))) return;

    const firstIdx = current.findIndex((c) => c.key === ordered[0].key);
    const seqNum = Object.keys(nestedSequencesRef.current).length + 1;
    const nestId = uid("nest");
    const nestName = `Nested Sequence ${seqNum}`;
    const innerClips: Clip[] = ordered.map((c, idx) => ({
      ...c,
      transition: idx === 0 ? { type: "none", duration: 0.6 } : { ...c.transition },
    }));
    const newSeq: NestedSequence = { id: nestId, name: nestName, clips: innerClips };
    const dur = Math.max(0.2, nestedSequenceDuration(newSeq));
    const firstAsset = ordered[0].asset;
    const syntheticAsset: MediaAsset = {
      id: `nest_asset_${nestId}`,
      name: nestName,
      url: firstAsset.url,
      kind: "video",
      duration: dur,
      width: firstAsset.width,
      height: firstAsset.height,
    };
    const nestClip: Clip = {
      key: uid("clip"),
      asset: syntheticAsset,
      trimStart: 0,
      trimEnd: dur,
      transition: { ...ordered[0].transition },
      volume: 1,
      muted: false,
      speed: 1,
      nestedId: nestId,
      nestedName: nestName,
    };
    setNestedSequences((prev) => ({ ...prev, [nestId]: newSeq }));
    setClips((prev) => {
      const next: Clip[] = [];
      let inserted = false;
      for (let i = 0; i < prev.length; i++) {
        const c = prev[i];
        if (targetKeys.includes(c.key)) {
          if (!inserted && i >= firstIdx) {
            next.push(nestClip);
            inserted = true;
          }
          continue;
        }
        next.push(c);
      }
      return inserted ? next : prev;
    });
    setSelectedClipKeys([]);
    updateSelection({ kind: "clip", key: nestClip.key });
    setExportState(initialState);
    showShortcutToastRef.current(
      lang === "id"
        ? `${nestName} dibuat (${innerClips.length} klip)`
        : `Created ${nestName} (${innerClips.length} clips)`,
    );
  }, [lang, selectedClipKeys, updateSelection]);

  const enterNest = useCallback(
    (nestedId: string) => {
      const seq = nestedSequencesRef.current[nestedId];
      if (!seq) return;
      clearPreviewStopRef.current();
      setPlaying(false);
      setSelectedClipKeys([]);
      setActiveSequenceId(nestedId);
      setTime(0);
      updateSelection(seq.clips.length ? { kind: "clip", key: seq.clips[0].key } : null);
      requestAnimationFrame(() => previewRef.current?.seek(0));
    },
    [updateSelection],
  );

  const exitNest = useCallback(() => {
    const seqId = activeSequenceRef.current;
    if (seqId === "main") return;
    clearPreviewStopRef.current();
    setPlaying(false);
    const seq = nestedSequencesRef.current[seqId];
    if (seq) {
      const newDur = Math.max(0.2, nestedSequenceDuration(seq));
      setClips((prev) =>
        prev.map((c) =>
          c.nestedId === seqId
            ? {
                ...c,
                asset: { ...c.asset, duration: newDur },
                trimStart: clamp(c.trimStart, 0, Math.max(0, newDur - 0.2)),
                trimEnd: clamp(c.trimEnd, Math.min(newDur, c.trimStart + 0.2), newDur),
              }
            : c,
        ),
      );
    }
    setActiveSequenceId("main");
    setTime(0);
    setSelectedClipKeys([]);
    const parent = clipsRef.current.find((c) => c.nestedId === seqId);
    updateSelection(parent ? { kind: "clip", key: parent.key } : null);
    requestAnimationFrame(() => previewRef.current?.seek(0));
  }, [updateSelection]);

  const unnestClip = useCallback(
    (clipKey: string) => {
      const parent = clipsRef.current.find((c) => c.key === clipKey);
      if (!parent?.nestedId) return;
      const nestId = parent.nestedId;
      const seq = nestedSequencesRef.current[nestId];
      if (!seq || !seq.clips.length) {
        setClips((prev) => prev.filter((c) => c.key !== clipKey));
        return;
      }
      const restored: Clip[] = seq.clips.map((c, idx) => ({
        ...c,
        key: uid("clip"),
        transition: idx === 0 ? { ...parent.transition } : { ...c.transition },
      }));
      setClips((prev) => {
        const idx = prev.findIndex((c) => c.key === clipKey);
        if (idx === -1) return prev;
        const next = [...prev];
        next.splice(idx, 1, ...restored);
        const stillUsed = next.some((c) => c.nestedId === nestId);
        if (!stillUsed) {
          queueMicrotask(() => {
            setNestedSequences((old) => {
              const copy = { ...old };
              delete copy[nestId];
              return copy;
            });
          });
        }
        return next;
      });
      setSelectedClipKeys([]);
      updateSelection({ kind: "clip", key: restored[0].key });
      setExportState(initialState);
      showShortcutToastRef.current(lang === "id" ? "Nest dibuka kembali" : "Unnested clips");
    },
    [lang, updateSelection],
  );

  // --- Cloud / Local Saved Presets (Text + Animation + Sound) ---
  const handleSavePreset = useCallback(
    async (input: {
      layer: TextLayer;
      name: string;
      includeText: boolean;
      includeAnimation: boolean;
      sound: PresetSoundRef | null;
    }) => {
      const { layer, name, includeText, includeAnimation, sound } = input;
      const dur = Math.max(0.1, layer.end - layer.start);
      const normKfs: NormalizedTextKeyframe[] | undefined =
        includeAnimation && layer.keyframes?.length
          ? layer.keyframes.map((kf) => ({
              ratio: Math.round(clamp((kf.time - layer.start) / dur, 0, 1) * 1000) / 1000,
              x: kf.x,
              y: kf.y,
              scale: kf.scale,
              opacity: kf.opacity,
              rotation: kf.rotation,
              easing: kf.easing,
            }))
          : undefined;

      const now = Date.now();
      const preset: SavedPreset = {
        id: uid("preset"),
        name: name.trim().slice(0, 40),
        createdAt: now,
        updatedAt: now,
        ownerId: "local",
        includesText: includeText,
        includesAnimation: includeAnimation,
        includesSound: Boolean(sound),
        textPatch: includeText
          ? {
              fontFamily: layer.fontFamily,
              fontSize: layer.fontSize,
              fontWeight: layer.fontWeight,
              letterSpacing: layer.letterSpacing,
              lineHeight: layer.lineHeight,
              color: layer.color,
              outlineWidth: layer.outlineWidth,
              outlineColor: layer.outlineColor,
              transform: layer.transform,
              align: layer.align,
              maxWidth: layer.maxWidth,
              bgColor: layer.bgColor,
              bgOpacity: layer.bgOpacity,
              bgPadding: layer.bgPadding,
              bgRadius: layer.bgRadius,
              shadowColor: layer.shadowColor,
              shadowBlur: layer.shadowBlur,
              shadowOpacity: layer.shadowOpacity,
              rotation: layer.rotation,
            }
          : undefined,
        animation: includeAnimation
          ? {
              enter: layer.enter,
              exit: layer.exit,
              animDuration: layer.animDuration,
              loopSpeed: layer.loopSpeed ?? 1,
              ...(normKfs ? { keyframes: normKfs } : {}),
            }
          : undefined,
        sound: sound ?? undefined,
      };

      const nextLocal = [preset, ...savedPresets.filter((p) => p.id !== preset.id)].slice(0, 100);
      writeLocalSavedPresets(nextLocal);
      setSavedPresets(nextLocal);
      showShortcutToastRef.current(
        lang === "id"
          ? `Preset "${preset.name}" tersimpan lokal`
          : `Saved "${preset.name}" locally`,
      );
    },
    [lang, savedPresets],
  );

  const handleApplyPreset = useCallback(
    async (preset: SavedPreset, targetLayerId: string | null) => {
      const target =
        (targetLayerId ? layers.find((l) => l.id === targetLayerId) : null) ??
        layers[0] ??
        null;
      if (!target) return;

      const patch: Partial<TextLayer> = {};
      if (preset.textPatch) {
        Object.assign(patch, preset.textPatch);
        if (preset.textPatch.fontFamily) {
          void ensureFont(preset.textPatch.fontFamily, preset.textPatch.fontWeight ?? 700);
        }
      }
      if (preset.animation) {
        patch.enter = preset.animation.enter;
        patch.exit = preset.animation.exit;
        patch.animDuration = preset.animation.animDuration;
        if (preset.animation.loopSpeed !== undefined) {
          patch.loopSpeed = preset.animation.loopSpeed;
        }
        if (preset.animation.keyframes?.length) {
          const dur = Math.max(0.1, target.end - target.start);
          patch.keyframes = sortKeyframes(
            preset.animation.keyframes.map((nk) => ({
              id: uid("kf"),
              time: Math.round((target.start + clamp(nk.ratio, 0, 1) * dur) * 100) / 100,
              x: nk.x,
              y: nk.y,
              scale: nk.scale,
              opacity: nk.opacity,
              rotation: nk.rotation,
              easing: nk.easing,
            })),
          );
        }
      }
      setLayers((prev) => prev.map((l) => (l.id === target.id ? { ...l, ...patch } : l)));

      if (preset.sound) {
        const s = preset.sound;
        if (!s.url) {
          showShortcutToastRef.current(
            lang === "id"
              ? "Preset diterapkan · File SFX tidak tersedia di perangkat ini"
              : "Preset applied · Linked SFX file missing on this device",
          );
          return;
        }
        const attached: SfxClip = {
          id: uid("sfx"),
          asset: {
            id: s.assetId,
            name: s.label,
            url: s.url,
            kind: "audio",
            duration: s.duration,
          },
          label: s.label,
          kind: s.kind,
          start: Math.round(clamp(target.start + (s.offset ?? 0), 0, Math.max(0, mainDuration - 0.1)) * 100) / 100,
          trimStart: s.trimStart,
          trimEnd: s.trimEnd,
          volume: s.volume,
          fadeIn: s.fadeIn,
          fadeOut: s.fadeOut,
          muted: false,
        };
        setSfxClips((prev) => [...prev, attached]);
        showShortcutToastRef.current(
          lang === "id"
            ? `Preset "${preset.name}" + SFX diterapkan`
            : `Applied "${preset.name}" + SFX`,
        );
      } else {
        showShortcutToastRef.current(
          lang === "id" ? `Preset "${preset.name}" diterapkan` : `Applied "${preset.name}"`,
        );
      }
      setExportState(initialState);
    },
    [lang, layers, mainDuration],
  );

  const handleRenamePreset = useCallback(
    async (id: string, name: string) => {
      const clean = name.trim().slice(0, 40);
      if (!clean) return;
      const existing = savedPresets.find((p) => p.id === id);
      if (!existing) return;
      const updated: SavedPreset = { ...existing, name: clean, updatedAt: Date.now() };
      const next = savedPresets.map((p) => (p.id === id ? updated : p));
      setSavedPresets(next);
      writeLocalSavedPresets(next);
    },
    [savedPresets],
  );

  const handleDeletePreset = useCallback(
    async (id: string) => {
      const next = savedPresets.filter((p) => p.id !== id);
      setSavedPresets(next);
      writeLocalSavedPresets(next);
    },
    [savedPresets],
  );

  const handleToggleSfxBookmark = useCallback(
    async (input: {
      source: "builtin" | "upload";
      label: string;
      category: SfxCategory;
      duration: number;
      builtinId?: string;
      assetId?: string;
      url?: string;
    }) => {
      const existing = sfxBookmarks.find((b) =>
        input.source === "builtin"
          ? b.source === "builtin" && b.builtinId === input.builtinId
          : b.source === "upload" && b.assetId === input.assetId,
      );
      if (existing) {
        const next = sfxBookmarks.filter((b) => b.id !== existing.id);
        setSfxBookmarks(next);
        writeLocalSfxBookmarks(next);
        return;
      }

      const created: SfxBookmark = {
        id: uid("bm"),
        ownerId: "local",
        label: input.label.slice(0, 60) || "SFX",
        category: input.category,
        source: input.source,
        builtinId: input.builtinId,
        assetId: input.assetId,
        url: input.url,
        duration: Math.max(0, Math.min(300, input.duration || 0)),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      const next = [created, ...sfxBookmarks].slice(0, 100);
      setSfxBookmarks(next);
      writeLocalSfxBookmarks(next);
    },
    [sfxBookmarks],
  );

  const handleDeleteSfxBookmark = useCallback(
    async (id: string) => {
      const next = sfxBookmarks.filter((b) => b.id !== id);
      setSfxBookmarks(next);
      writeLocalSfxBookmarks(next);
    },
    [sfxBookmarks],
  );

  const updateExtraVideoKeyframeTime = useCallback(
    (id: string, keyframeId: string, nextLocalTime: number) => {
      setExtraVideoClips((prev) =>
        prev.map((c) => {
          if (c.id !== id || !c.transformKeyframes?.length) return c;
          const maxT = Math.max(0, freeVideoClipLength(c));
          const clamped = Math.round(clamp(nextLocalTime, 0, maxT) * 100) / 100;
          return {
            ...c,
            transformKeyframes: sortTransformKeyframes(
              c.transformKeyframes.map((kf) =>
                kf.id === keyframeId ? { ...kf, time: clamped } : kf,
              ),
            ),
          };
        }),
      );
      setExportState(initialState);
    },
    [],
  );

  const handleUpdateLayerEffects = useCallback(
    (kind: EffectTargetKind, targetId: string, effects: LayerEffect[]) => {
      if (kind === "clip") {
        setActiveClips((prev) =>
          prev.map((c) => (c.key === targetId ? { ...c, effects } : c)),
        );
      } else if (kind === "extraVideo") {
        setExtraVideoClips((prev) =>
          prev.map((c) => (c.id === targetId ? { ...c, effects } : c)),
        );
      } else if (kind === "overlay") {
        setOverlays((prev) => prev.map((o) => (o.id === targetId ? { ...o, effects } : o)));
      } else if (kind === "text") {
        setLayers((prev) => prev.map((l) => (l.id === targetId ? { ...l, effects } : l)));
      } else if (kind === "adjustment") {
        setAdjustmentLayers((prev) =>
          prev.map((a) => (a.id === targetId ? { ...a, effects } : a)),
        );
      }
      setExportState(initialState);
    },
    [setActiveClips],
  );

  const handleUpdatePosterizeFps = useCallback(
    (kind: EffectTargetKind, targetId: string, posterizeFps: PosterizeFps) => {
      if (kind === "clip") {
        setActiveClips((prev) =>
          prev.map((c) => (c.key === targetId ? { ...c, posterizeFps } : c)),
        );
      } else if (kind === "extraVideo") {
        setExtraVideoClips((prev) =>
          prev.map((c) => (c.id === targetId ? { ...c, posterizeFps } : c)),
        );
      } else if (kind === "overlay") {
        setOverlays((prev) => prev.map((o) => (o.id === targetId ? { ...o, posterizeFps } : o)));
      } else if (kind === "text") {
        setLayers((prev) => prev.map((l) => (l.id === targetId ? { ...l, posterizeFps } : l)));
      } else if (kind === "adjustment") {
        setAdjustmentLayers((prev) =>
          prev.map((a) => (a.id === targetId ? { ...a, posterizeFps } : a)),
        );
      }
      setExportState(initialState);
    },
    [setActiveClips],
  );

  const showShortcutToast = useCallback((message: string) => {
    setShortcutToast(message);
    if (shortcutToastTimerRef.current !== null) {
      window.clearTimeout(shortcutToastTimerRef.current);
    }
    shortcutToastTimerRef.current = window.setTimeout(() => {
      shortcutToastTimerRef.current = null;
      setShortcutToast(null);
    }, 1300);
  }, []);
  showShortcutToastRef.current = showShortcutToast;

  useEffect(() => {
    return () => {
      if (shortcutToastTimerRef.current !== null) {
        window.clearTimeout(shortcutToastTimerRef.current);
      }
    };
  }, []);

  // Professional NLE keyboard shortcuts.
  useEffect(() => {
    const isId = lang === "id";
    const seekByTo = (nextTime: number) => {
      const clamped = clamp(nextTime, 0, Math.max(0, totalDuration - 0.05));
      if (previewStopRef.current !== null) {
        window.clearTimeout(previewStopRef.current);
        previewStopRef.current = null;
      }
      setPlaying(false);
      setTime(clamped);
      previewRef.current?.seek(clamped);
      return clamped;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inEditable = Boolean(
        target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable),
      );
      const hasMod = event.metaKey || event.ctrlKey;
      const lowerKey = event.key.toLowerCase();

      if (event.key === "Escape") {
        if (shortcutsOpen) {
          event.preventDefault();
          setShortcutsOpen(false);
        } else if (exportOpen && !exportState.running) {
          event.preventDefault();
          setExportOpen(false);
        } else if (mobileMenu) {
          event.preventDefault();
          setMobileMenu(false);
        } else if (!inEditable && selectionRef.current) {
          event.preventDefault();
          updateSelection(null);
        } else if (inEditable && target) {
          target.blur();
        }
        return;
      }

      if (hasMod && !event.altKey && lowerKey === "s") {
        event.preventDefault();
        if (clipsRef.current.length && !saving) {
          void handleSaveRef.current();
          showShortcutToast(isId ? "Menyimpan project..." : "Saving project...");
        }
        return;
      }

      if (inEditable) return;

      const isModalOpen = exportOpen || shortcutsOpen;
      const inModal = Boolean(target?.closest?.("[data-modal-dialog]"));

      if (hasMod && !event.altKey) {
        if (lowerKey === "e") {
          if (clipsRef.current.length && !shortcutsOpen) {
            event.preventDefault();
            setExportOpen(true);
          }
          return;
        }
        if (isModalOpen) return;

        if (lowerKey === "z" && !event.shiftKey) {
          event.preventDefault();
          if (canUndo) {
            handleUndo();
            showShortcutToast("Undo");
          }
        } else if ((lowerKey === "z" && event.shiftKey) || lowerKey === "y") {
          event.preventDefault();
          if (canRedo) {
            handleRedo();
            showShortcutToast("Redo");
          }
        } else if (lowerKey === "b") {
          if (!clipsRef.current.length) return;
          event.preventDefault();
          if (splitStatus.canSplit) {
            splitAtPlayhead();
            showShortcutToast(isId ? "Klip dipotong" : "Split clip");
          } else if (splitStatus.reason) {
            showShortcutToast(splitStatus.reason);
          }
        } else if (lowerKey === "c") {
          const msg = copySelected();
          if (msg) {
            event.preventDefault();
            showShortcutToast(msg);
          }
        } else if (lowerKey === "v") {
          if (clipboardRef.current) {
            event.preventDefault();
            const msg = pasteAtPlayhead();
            if (msg) showShortcutToast(msg);
          }
        } else if (lowerKey === "d") {
          const sel = selectionRef.current;
          if (!sel || sel.kind === "music") return;
          event.preventDefault();
          duplicateSelected();
          if (sel.kind === "clip") {
            showShortcutToast(isId ? "Klip diduplikat" : "Clip duplicated");
          } else if (sel.kind === "text") {
            showShortcutToast(isId ? "Teks diduplikat" : "Text duplicated");
          } else {
            showShortcutToast(isId ? "Overlay diduplikat" : "Overlay duplicated");
          }
        } else if (event.key === "=" || event.key === "+") {
          event.preventDefault();
          triggerTimelineZoom("in");
        } else if (event.key === "-") {
          event.preventDefault();
          triggerTimelineZoom("out");
        } else if (event.key === "0") {
          event.preventDefault();
          triggerTimelineZoom("fit");
        }
        return;
      }

      if (event.altKey) return;

      // Shortcuts guide toggle (?)
      if (event.key === "?" || (event.code === "Slash" && event.shiftKey)) {
        if (exportOpen) return;
        event.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (isModalOpen || inModal) return;

      if (event.code === "Space") {
        if (target?.tagName === "A") return;
        if (!clipsRef.current.length) return;
        event.preventDefault();
        if (previewStopRef.current !== null) {
          window.clearTimeout(previewStopRef.current);
          previewStopRef.current = null;
        }
        setPlaying((prev) => !prev);
      } else if (lowerKey === "k") {
        if (!clipsRef.current.length) return;
        event.preventDefault();
        if (previewStopRef.current !== null) {
          window.clearTimeout(previewStopRef.current);
          previewStopRef.current = null;
        }
        setPlaying(false);
        showShortcutToast(isId ? "Jeda" : "Paused");
      } else if (lowerKey === "j" || lowerKey === "l") {
        if (!clipsRef.current.length || totalDuration <= 0) return;
        event.preventDefault();
        const stepSec = event.shiftKey ? 2 : 1;
        const delta = lowerKey === "j" ? -stepSec : stepSec;
        seekByTo(timeRef.current + delta);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        if (!clipsRef.current.length || totalDuration <= 0) return;
        event.preventDefault();
        const delta = (event.shiftKey ? 2 : 0.5) * (event.key === "ArrowLeft" ? -1 : 1);
        seekByTo(timeRef.current + delta);
      } else if ((event.key === "," || event.key === ".") && !event.shiftKey) {
        if (!clipsRef.current.length || totalDuration <= 0) return;
        event.preventDefault();
        const frameStep = 1 / fps;
        seekByTo(timeRef.current + (event.key === "," ? -frameStep : frameStep));
      } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        if (!clipsRef.current.length || totalDuration <= 0) return;
        event.preventDefault();
        const rawPoints = [0, ...timeline.map((it) => it.offset), totalDuration].sort((a, b) => a - b);
        const cutPoints: number[] = [];
        for (const p of rawPoints) {
          if (!cutPoints.length || p - cutPoints[cutPoints.length - 1] > 0.02) {
            cutPoints.push(p);
          }
        }
        const cur = timeRef.current;
        if (event.key === "ArrowUp") {
          const prevCut = [...cutPoints].reverse().find((p) => p < cur - 0.04) ?? 0;
          seekByTo(prevCut);
        } else {
          const nextCut =
            cutPoints.find((p) => p > cur + 0.04) ?? Math.max(0, totalDuration - 0.05);
          seekByTo(nextCut);
        }
      } else if (event.key === "Home") {
        if (!clipsRef.current.length) return;
        event.preventDefault();
        seekByTo(0);
      } else if (event.key === "End") {
        if (!clipsRef.current.length || totalDuration <= 0) return;
        event.preventDefault();
        seekByTo(totalDuration);
      } else if (lowerKey === "s") {
        if (!clipsRef.current.length) return;
        event.preventDefault();
        if (splitStatus.canSplit) {
          splitAtPlayhead();
          showShortcutToast(isId ? "Klip dipotong" : "Split clip");
        } else if (splitStatus.reason) {
          showShortcutToast(splitStatus.reason);
        }
      } else if (event.key === "Delete" || event.key === "Backspace") {
        const sel = selectionRef.current;
        if (!sel) return;
        event.preventDefault();
        deleteSelected();
        if (sel.kind === "clip") {
          showShortcutToast(isId ? "Klip dihapus" : "Clip deleted");
        } else if (sel.kind === "text") {
          showShortcutToast(isId ? "Teks dihapus" : "Text deleted");
        } else if (sel.kind === "overlay") {
          showShortcutToast(isId ? "Overlay dihapus" : "Overlay deleted");
        } else if (sel.kind === "sfx") {
          showShortcutToast(isId ? "SFX/VO dihapus" : "SFX/VO deleted");
        } else {
          showShortcutToast(isId ? "Musik dihapus" : "Music removed");
        }
      } else if (lowerKey === "m") {
        if (!clipsRef.current.length) return;
        event.preventDefault();
        const sel = selectionRef.current;
        if (sel?.kind === "clip") {
          const targetClip = clipsRef.current.find((c) => c.key === sel.key);
          const wasMuted = Boolean(
            targetClip && (targetClip.muted || (targetClip.volume ?? 1) <= 0.001),
          );
          toggleMuteSelected();
          showShortcutToast(
            wasMuted
              ? isId
                ? "Audio klip aktif"
                : "Clip unmuted"
              : isId
                ? "Audio klip dibisukan"
                : "Clip muted",
          );
        } else {
          const wasMuted = muted;
          toggleMuteSelected();
          showShortcutToast(
            wasMuted
              ? isId
                ? "Audio aktif"
                : "Unmuted"
              : isId
                ? "Audio dibisukan"
                : "Muted",
          );
        }
      } else if (lowerKey === "t") {
        if (!clipsRef.current.length) return;
        event.preventDefault();
        addLayerRef.current();
        setActiveTool("text");
        showShortcutToast(isId ? "Layer teks ditambah" : "Text added");
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        triggerTimelineZoom("in");
      } else if (event.key === "-") {
        event.preventDefault();
        triggerTimelineZoom("out");
      } else if (event.key === "0" || (lowerKey === "z" && event.shiftKey)) {
        event.preventDefault();
        triggerTimelineZoom("fit");
        showShortcutToast(isId ? "Timeline fit" : "Fit timeline");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    lang,
    shortcutsOpen,
    exportOpen,
    exportState.running,
    mobileMenu,
    saving,
    canUndo,
    canRedo,
    handleUndo,
    handleRedo,
    totalDuration,
    fps,
    timeline,
    splitStatus.canSplit,
    splitStatus.reason,
    splitAtPlayhead,
    duplicateSelected,
    deleteSelected,
    toggleMuteSelected,
    muted,
    updateSelection,
    showShortcutToast,
    triggerTimelineZoom,
    copySelected,
    pasteAtPlayhead,
  ]);

  const buildProjectPayload = useCallback(
    (): SavedProject => ({
      version: 1,
      clips,
      music,
      videoFrame,
      ratio,
      layers,
      overlays,
      adjustmentLayers,
      nestedSequences,
      tracks,
      extraVideoClips,
      sfxClips,
      selectedId,
      time,
      resolution,
      fps,
      exportName,
      quality,
      step,
      sourceVolume,
      muted,
      musicVolume,
      musicOffset,
      musicFadeIn,
      musicFadeOut,
      sfxVolume,
      sfxMuted,
      previewQuality,
      mediaBin,
    }),
    [
      clips,
      mediaBin,
      music,
      videoFrame,
      ratio,
      layers,
      overlays,
      adjustmentLayers,
      nestedSequences,
      tracks,
      extraVideoClips,
      sfxClips,
      selectedId,
      time,
      resolution,
      fps,
      exportName,
      quality,
      step,
      sourceVolume,
      muted,
      musicVolume,
      musicOffset,
      musicFadeIn,
      musicFadeOut,
      sfxVolume,
      sfxMuted,
      previewQuality,
    ],
  );

  // Auto-save edits after a short debounce whenever clips exist.
  useEffect(() => {
    const project = buildProjectPayload();
    const json = JSON.stringify({
      clips: project.clips,
      music: project.music,
      videoFrame: project.videoFrame,
      ratio: project.ratio,
      layers: project.layers,
      overlays: project.overlays,
      adjustmentLayers: project.adjustmentLayers,
      nestedSequences: project.nestedSequences,
      tracks: project.tracks,
      extraVideoClips: project.extraVideoClips,
      sfxClips: project.sfxClips,
      sfxVolume: project.sfxVolume,
      sfxMuted: project.sfxMuted,
      resolution: project.resolution,
      quality: project.quality,
      sourceVolume: project.sourceVolume,
      muted: project.muted,
      musicVolume: project.musicVolume,
      musicOffset: project.musicOffset,
      musicFadeIn: project.musicFadeIn,
      musicFadeOut: project.musicFadeOut,
      mediaBin: project.mediaBin,
    });

    if (!autoSaveInitializedRef.current) {
      autoSaveInitializedRef.current = true;
      lastSavedJsonRef.current = json;
      return;
    }
    if ((!project.clips.length && !(project.mediaBin?.length ?? 0)) || json === lastSavedJsonRef.current) return;

    const timer = window.setTimeout(() => {
      lastSavedJsonRef.current = json;
      setSaving(true);
      void onSaveProject(project)
        .then(() => {
          setAutoSavedNotice(true);
          if (saveNoticeTimer.current !== null) {
            window.clearTimeout(saveNoticeTimer.current);
          }
          saveNoticeTimer.current = window.setTimeout(() => {
            saveNoticeTimer.current = null;
            setAutoSavedNotice(false);
          }, 2200);
        })
        .catch(() => {
          // Keep manual Save available for retry if background sync fails.
        })
        .finally(() => {
          setSaving(false);
        });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [buildProjectPayload, onSaveProject]);

  const handleImportAsset = useCallback(
    async (asset: MediaAsset) => {
      setSourceBusy(true);
      setError(null);
      try {
        let duration = 0;
        let width: number | undefined;
        let height: number | undefined;
        if (asset.kind === "image") {
          const meta = await probeImage(asset.url);
          duration = DEFAULT_IMAGE_CLIP_DURATION;
          width = meta.width;
          height = meta.height;
        } else {
          const meta = await probeVideo(asset.url);
          duration = Number.isFinite(meta.duration) ? meta.duration : 0;
          width = meta.width;
          height = meta.height;
        }
        if (!duration) throw new Error(t("editor.durationUnreadable"));

        const full: MediaAsset = {
          ...asset,
          duration,
          width,
          height,
        };
        checkedMediaIdsRef.current.add(full.id);
        setMediaBin((prev) =>
          prev.some((a) => a.id === full.id)
            ? prev.map((a) => (a.id === full.id ? full : a))
            : [...prev, full],
        );
        showShortcutToast(`Masuk ke Import Media: ${full.name}`);
      } catch (err) {
        setError(err instanceof Error ? errorText(err.message) : t("common.videoUnreadable"));
      } finally {
        setSourceBusy(false);
      }
    },
    [errorText, showShortcutToast, t],
  );

  const handleAddSource = useCallback(
    async (asset: MediaAsset) => {
      const currentClips = clipsRef.current;
      if (currentClips.length >= MAX_CLIPS) {
        setError(t("editor.projectMax", { count: MAX_CLIPS }));
        return;
      }
      setSourceBusy(true);
      setError(null);
      try {
        let duration = Number.isFinite(asset.duration) && asset.duration > 0 ? asset.duration : 0;
        let width: number | undefined = asset.width;
        let height: number | undefined = asset.height;
        if (!duration || !width || !height) {
          if (asset.kind === "image") {
            const meta = await probeImage(asset.url);
            duration = DEFAULT_IMAGE_CLIP_DURATION;
            width = meta.width;
            height = meta.height;
          } else {
            const meta = await probeVideo(asset.url);
            duration = Number.isFinite(meta.duration) ? meta.duration : 0;
            width = meta.width;
            height = meta.height;
          }
        }
        if (!duration) throw new Error(t("editor.durationUnreadable"));

        const full: MediaAsset = {
          ...asset,
          duration,
          width,
          height,
        };
        setMediaBin((prev) =>
          prev.some((a) => a.id === full.id)
            ? prev.map((a) => (a.id === full.id ? full : a))
            : [...prev, full],
        );

        const latestClips = clipsRef.current;
        if (latestClips.length >= MAX_CLIPS) {
          setError(t("editor.projectMax", { count: MAX_CLIPS }));
          return;
        }
        const currentTotal = latestClips.reduce(
          (sum, clip) => sum + Math.max(0, clip.trimEnd - clip.trimStart),
          0,
        );
        const room = MAX_DURATION - currentTotal;
        if (room < 0.5) throw new Error(t("editor.tooLong"));

        checkedMediaIdsRef.current.add(full.id);
        const clip: Clip = {
          key: uid("clip"),
          asset: full,
          trimStart: 0,
          trimEnd: Math.max(0.5, Math.min(duration, 15, room)),
          transition: { ...DEFAULT_TRANSITION },
          volume: full.kind === "image" ? 0 : 1,
          muted: full.kind === "image",
        };
        const nextClips = [...latestClips, clip];
        clipsRef.current = nextClips;
        setClips(nextClips);
        setExportState(initialState);

        if (latestClips.length === 0) {
          const firstLayer = makeLayer(0, Math.min(5, clip.trimEnd), t("text.sample"));
          setPlaying(false);
          setTime(0);
          setLayers((prev) => (prev.length ? prev : [firstLayer]));
          updateSelection({ kind: "clip", key: clip.key });
          requestAnimationFrame(() => previewRef.current?.seek(0));
        } else {
          updateSelection({ kind: "clip", key: clip.key });
          requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
        }
      } catch (err) {
        setError(err instanceof Error ? errorText(err.message) : t("common.videoUnreadable"));
      } finally {
        setSourceBusy(false);
      }
    },
    [errorText, t, updateSelection],
  );

  const handleDeleteFromLibrary = useCallback(
    (assetId: string, removeUsages: boolean) => {
      setMediaBin((prev) => prev.filter((a) => a.id !== assetId));
      if (removeUsages) {
        setActiveClips((prev) => prev.filter((clip) => clip.asset.id !== assetId));
        setSelectedClipKeys([]);
        setExportState(initialState);
        requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
      }
      showShortcutToast(
        removeUsages ? "Media & klip timeline dihapus" : "Media dihapus dari library",
      );
    },
    [setActiveClips, showShortcutToast],
  );

  const handleDropMediaAsset = useCallback(
    (asset: MediaAsset, target: "video" | "overlay", dropTime: number) => {
      if (target === "overlay" && asset.kind === "image") {
        const start = Math.max(0, Math.round(dropTime * 100) / 100);
        const dur = DEFAULT_IMAGE_CLIP_DURATION;
        const ov: ImageOverlay = {
          id: uid("ov"),
          kind: "image",
          name: asset.name,
          src: asset.url,
          aspect:
            asset.width && asset.height && asset.height > 0
              ? asset.width / asset.height
              : undefined,
          start,
          end: Math.max(start + 0.5, start + dur),
          x: 0.5,
          y: 0.5,
          scale: 0.45,
          rotation: 0,
          opacity: 1,
          enter: "none",
          exit: "none",
          animDuration: 0.4,
          loopSpeed: 1,
          trackId: PRIMARY_OVERLAY_TRACK_ID,
        };
        setOverlays((prev) => [...prev, ov]);
        updateSelection({ kind: "overlay", id: ov.id });
        showShortcutToast(`Gambar ditaruh di Track Overlay: ${asset.name}`);
        return;
      }
      void handleAddSource(asset);
    },
    [handleAddSource, showShortcutToast, updateSelection],
  );

  const handleQuickUploadFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || !files.length) return;
      setSourceBusy(true);
      setError(null);
      try {
        for (const file of Array.from(files)) {
          const isImg = file.type.startsWith("image/");
          const asset = await uploadMedia(file, isImg ? "image" : "video");
          await handleImportAsset(asset);
        }
        setActiveTool("media");
        setMobileSheet("media");
      } catch (err) {
        setError(err instanceof Error ? errorText(err.message) : t("common.uploadFailed"));
      } finally {
        setSourceBusy(false);
      }
    },
    [errorText, handleImportAsset, t],
  );

  const handleLoadSample = useCallback(async () => {
    setSampleBusy(true);
    setError("Silakan upload video atau gambar langsung dari perangkat Anda.");
    setSampleBusy(false);
  }, []);

  const handleReplaceClip = useCallback(
    async (key: string, asset: MediaAsset) => {
      setSourceBusy(true);
      setError(null);
      try {
        const meta = await probeVideo(asset.url);
        const duration = Number.isFinite(meta.duration) ? meta.duration : 0;
        if (!duration) throw new Error(t("editor.durationUnreadable"));
        checkedMediaIdsRef.current.add(asset.id);
        const oldClip = clipsRef.current.find((c) => c.key === key);
        const full: MediaAsset = {
          ...asset,
          duration,
          width: meta.width,
          height: meta.height,
        };
        setClips((prev) =>
          prev.map((clip) => {
            if (clip.key !== key) return clip;
            const trimStart = clamp(clip.trimStart, 0, Math.max(0, duration - 0.5));
            const trimEnd = clamp(
              Math.max(clip.trimEnd, trimStart + 0.5),
              trimStart + 0.5,
              duration,
            );
            return { ...clip, asset: full, trimStart, trimEnd };
          }),
        );
        if (oldClip) {
          setExpiredIds((prev) => {
            if (!prev.has(oldClip.asset.id)) return prev;
            const next = new Set(prev);
            next.delete(oldClip.asset.id);
            return next;
          });
        }
        setExportState(initialState);
        requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
      } catch (err) {
        setError(err instanceof Error ? errorText(err.message) : t("common.videoUnreadable"));
        throw err;
      } finally {
        setSourceBusy(false);
      }
    },
    [errorText, t],
  );

  const handleReplaceMusic = useCallback(
    async (file: File | undefined | null) => {
      if (!file) return;
      setReplacingMusic(true);
      setError(null);
      try {
        const previousId = music?.id;
        const asset = await uploadMedia(file, "audio");
        checkedMediaIdsRef.current.add(asset.id);
        setMusic(asset);
        setMusicOffset(0);
        if (previousId) {
          setExpiredIds((prev) => {
            if (!prev.has(previousId)) return prev;
            const next = new Set(prev);
            next.delete(previousId);
            return next;
          });
        }
        setExportState(initialState);
      } catch (err) {
        setError(err instanceof Error ? errorText(err.message) : t("common.uploadFailed"));
      } finally {
        setReplacingMusic(false);
      }
    },
    [errorText, music?.id, t],
  );

  const reorderClips = useCallback(
    (fromIndex: number, toIndex: number) => {
      setActiveClips((prev) => {
        if (
          fromIndex === toIndex ||
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= prev.length ||
          toIndex >= prev.length
        ) {
          return prev;
        }
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next;
      });
      setExportState(initialState);
      requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
    },
    [setActiveClips],
  );

  const updateClipTrim = useCallback(
    (key: string, start: number, end: number) => {
      setActiveClips((prev) => {
        const target = prev.find((clip) => clip.key === key);
        if (!target) return prev;
        const others = prev
          .filter((clip) => clip.key !== key)
          .reduce((sum, clip) => sum + Math.max(0, clip.trimEnd - clip.trimStart), 0);
        const maxLength = Math.max(0.2, MAX_DURATION - others);
        const sourceDuration = Math.max(
          0.2,
          effectiveClipSourceDuration(target, nestedSequencesRef.current),
        );
        const nextStart = clamp(start, 0, Math.max(0, sourceDuration - 0.2));
        let nextEnd = clamp(end, nextStart + 0.2, sourceDuration);
        if (nextEnd - nextStart > maxLength) nextEnd = nextStart + maxLength;
        return prev.map((clip) => {
          if (clip.key !== key) return clip;
          const nextLen = Math.max(0.1, clipLength({ ...clip, trimStart: nextStart, trimEnd: nextEnd }));
          return {
            ...clip,
            trimStart: nextStart,
            trimEnd: nextEnd,
            ...(clip.blurKeyframes?.length
              ? {
                  blurKeyframes: sortBlurKeyframes(
                    clip.blurKeyframes.map((kf) => ({ ...kf, time: clamp(kf.time, 0, nextLen) })),
                  ),
                }
              : {}),
            ...(clip.transformKeyframes?.length
              ? {
                  transformKeyframes: sortTransformKeyframes(
                    clip.transformKeyframes.map((kf) => ({
                      ...kf,
                      time: clamp(kf.time, 0, nextLen),
                    })),
                  ),
                }
              : {}),
            ...(clip.effects?.some((fx) => fx.keyframes?.length)
              ? {
                  effects: clip.effects.map((fx) =>
                    fx.keyframes?.length
                      ? {
                          ...fx,
                          keyframes: sortEffectKeyframes(
                            fx.keyframes.map((kf) => ({ ...kf, time: clamp(kf.time, 0, nextLen) })),
                          ),
                        }
                      : fx,
                  ),
                }
              : {}),
          };
        });
      });
      setExportState(initialState);
      requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
    },
    [setActiveClips],
  );

  const updateClipTransition = useCallback(
    (key: string, transition: ClipTransition) => {
      setActiveClips((prev) =>
        prev.map((clip) => (clip.key === key ? { ...clip, transition } : clip)),
      );
      setExportState(initialState);
      requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
    },
    [setActiveClips],
  );

  const applyTransitionToAll = useCallback(
    (transition: ClipTransition) => {
      setActiveClips((prev) =>
        prev.map((clip, idx) => (idx === 0 ? clip : { ...clip, transition: { ...transition } })),
      );
      setExportState(initialState);
      requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
    },
    [setActiveClips],
  );

  const clearPreviewStop = useCallback(() => {
    if (previewStopRef.current !== null) {
      window.clearTimeout(previewStopRef.current);
      previewStopRef.current = null;
    }
  }, []);
  clearPreviewStopRef.current = clearPreviewStop;

  useEffect(() => () => clearPreviewStop(), [clearPreviewStop]);

  useEffect(
    () => () => {
      if (saveNoticeTimer.current !== null) {
        window.clearTimeout(saveNoticeTimer.current);
      }
    },
    [],
  );

  const playPreview = useCallback(
    (start: number, seconds: number) => {
      clearPreviewStop();
      const from = Math.max(0, start);
      setPlaying(false);
      setTime(from);
      previewRef.current?.seek(from);
      setPlaying(true);
      previewStopRef.current = window.setTimeout(() => {
        previewStopRef.current = null;
        setPlaying(false);
      }, Math.max(700, seconds * 1000));
    },
    [clearPreviewStop],
  );

  const previewTransition = useCallback(
    (key: string) => {
      const index = clips.findIndex((clip) => clip.key === key);
      const item = timeline[index];
      if (!item || index === 0) return;
      playPreview(item.offset, Math.max(0.9, item.transitionIn + 0.75));
    },
    [clips, timeline, playPreview],
  );

  const previewLayerAnimation = useCallback(
    (id: string, direction: "enter" | "exit", effect: TextAnimation) => {
      const target = layers.find((layer) => layer.id === id);
      if (!target) return;
      const anim = clamp(target.animDuration, 0.1, 1.5);
      const preRoll = direction === "enter" ? 0.25 : 0.3;
      const anchor = direction === "enter" ? target.start : target.end - anim;
      const length = isLoopEffect(effect) ? 2.2 : preRoll + anim + 0.6;
      playPreview(Math.max(0, anchor - preRoll), length);
    },
    [layers, playPreview],
  );

  useEffect(() => {
    const previous = transitionTypesRef.current;
    transitionTypesRef.current = new Map(
      clips.map((clip) => [clip.key, clip.transition.type]),
    );
    if (!previous) return;

    const changed = clips.find((clip) => {
      const before = previous.get(clip.key);
      return before !== undefined && before !== clip.transition.type;
    });
    if (!changed || changed.transition.type === "none") return;

    const index = clips.findIndex((clip) => clip.key === changed.key);
    const item = timeline[index];
    if (!item || index === 0) return;

    const timer = window.setTimeout(() => {
      playPreview(item.offset, Math.max(0.9, item.transitionIn + 0.75));
    }, 60);
    return () => window.clearTimeout(timer);
  }, [clips, timeline, playPreview]);

  const updateLayer = useCallback((id: string, patch: Partial<TextLayer>) => {
    setLayers((prev) =>
      prev.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)),
    );
    setExportState(initialState);
  }, []);

  const updateLayerTiming = useCallback((id: string, start: number, end: number) => {
    setLayers((prev) =>
      prev.map((layer) => {
        if (layer.id !== id) return layer;
        if (!layer.keyframes?.length) return { ...layer, start, end };
        const oldDur = layer.end - layer.start;
        const newDur = end - start;
        const isPureMove = Math.abs(oldDur - newDur) < 0.02;
        const delta = start - layer.start;
        const nextKfs = sortKeyframes(
          layer.keyframes.map((kf) => ({
            ...kf,
            time: Math.round(clamp(isPureMove ? kf.time + delta : kf.time, start, end) * 100) / 100,
          })),
        );
        return { ...layer, start, end, keyframes: nextKfs };
      }),
    );
    setExportState(initialState);
  }, []);

  const updateKeyframeTime = useCallback(
    (layerId: string, keyframeId: string, nextTime: number) => {
      setLayers((prev) =>
        prev.map((layer) => {
          if (layer.id !== layerId || !layer.keyframes?.length) return layer;
          const clamped = Math.round(clamp(nextTime, layer.start, layer.end) * 100) / 100;
          const nextKfs = sortKeyframes(
            layer.keyframes.map((kf) =>
              kf.id === keyframeId ? { ...kf, time: clamped } : kf,
            ),
          );
          return { ...layer, keyframes: nextKfs };
        }),
      );
      setExportState(initialState);
    },
    [],
  );

  const moveLayer = useCallback((id: string, x: number, y: number) => {
    const tNow = Math.round(timeRef.current * 100) / 100;
    setLayers((prev) =>
      prev.map((layer) => {
        if (layer.id !== id) return layer;
        if (!layer.keyframes?.length) return { ...layer, x, y };
        const clampedT = clamp(tNow, layer.start, layer.end);
        const existing = layer.keyframes.find((kf) => Math.abs(kf.time - clampedT) <= 0.08);
        if (existing) {
          return {
            ...layer,
            keyframes: sortKeyframes(
              layer.keyframes.map((kf) => (kf.id === existing.id ? { ...kf, x, y } : kf)),
            ),
          };
        }
        const sampled = sampleTextKeyframes(layer, clampedT);
        const created: TextKeyframe = {
          id: uid("kf"),
          time: clampedT,
          x,
          y,
          scale: sampled.scale,
          opacity: sampled.opacity,
          rotation: sampled.rotation,
          easing: "ease-in-out",
        };
        return {
          ...layer,
          keyframes: sortKeyframes([...layer.keyframes, created]),
        };
      }),
    );
  }, []);

  const scaleLayerAtTime = useCallback((id: string, nextScale: number) => {
    const tNow = Math.round(timeRef.current * 100) / 100;
    setLayers((prev) =>
      prev.map((layer) => {
        if (layer.id !== id) return layer;
        if (!layer.keyframes?.length) {
          // Unkeyframed text: adjust fontSize cleanly via scale factor clamped smoothly.
          const baseSize = clamp(Math.round(nextScale * 92), 20, 260);
          return { ...layer, fontSize: baseSize };
        }
        const clampedT = clamp(tNow, layer.start, layer.end);
        const existing = layer.keyframes.find((kf) => Math.abs(kf.time - clampedT) <= 0.08);
        if (existing) {
          return {
            ...layer,
            keyframes: sortKeyframes(
              layer.keyframes.map((kf) =>
                kf.id === existing.id ? { ...kf, scale: nextScale } : kf,
              ),
            ),
          };
        }
        const sampled = sampleTextKeyframes(layer, clampedT);
        return {
          ...layer,
          keyframes: sortKeyframes([
            ...layer.keyframes,
            {
              id: uid("kf"),
              time: clampedT,
              x: sampled.x,
              y: sampled.y,
              scale: nextScale,
              opacity: sampled.opacity,
              rotation: sampled.rotation,
              easing: "ease-in-out",
            },
          ]),
        };
      }),
    );
  }, []);

  const rotateLayerAtTime = useCallback((id: string, nextRotation: number) => {
    const tNow = Math.round(timeRef.current * 100) / 100;
    setLayers((prev) =>
      prev.map((layer) => {
        if (layer.id !== id) return layer;
        if (!layer.keyframes?.length) return { ...layer, rotation: nextRotation };
        const clampedT = clamp(tNow, layer.start, layer.end);
        const existing = layer.keyframes.find((kf) => Math.abs(kf.time - clampedT) <= 0.08);
        if (existing) {
          return {
            ...layer,
            keyframes: sortKeyframes(
              layer.keyframes.map((kf) =>
                kf.id === existing.id ? { ...kf, rotation: nextRotation } : kf,
              ),
            ),
          };
        }
        const sampled = sampleTextKeyframes(layer, clampedT);
        return {
          ...layer,
          keyframes: sortKeyframes([
            ...layer.keyframes,
            {
              id: uid("kf"),
              time: clampedT,
              x: sampled.x,
              y: sampled.y,
              scale: sampled.scale,
              opacity: sampled.opacity,
              rotation: nextRotation,
              easing: "ease-in-out",
            },
          ]),
        };
      }),
    );
  }, []);

  const moveOverlay = useCallback((id: string, x: number, y: number) => {
    const tNow = Math.round(timeRef.current * 100) / 100;
    setOverlays((prev) =>
      prev.map((ov) => {
        if (ov.id !== id) return ov;
        if (!ov.keyframes?.length) return { ...ov, x, y };
        const clampedT = clamp(tNow, ov.start, ov.end);
        const existing = ov.keyframes.find((kf) => Math.abs(kf.time - clampedT) <= 0.08);
        if (existing) {
          return {
            ...ov,
            keyframes: sortKeyframes(
              ov.keyframes.map((kf) => (kf.id === existing.id ? { ...kf, x, y } : kf)),
            ),
          };
        }
        const sampled = sampleOverlayKeyframes(ov, clampedT);
        return {
          ...ov,
          keyframes: sortKeyframes([
            ...ov.keyframes,
            {
              id: uid("kf"),
              time: clampedT,
              x,
              y,
              scale: sampled.scale,
              opacity: sampled.opacity,
              rotation: sampled.rotation,
              easing: "ease-in-out",
            },
          ]),
        };
      }),
    );
  }, []);

  const scaleOverlayAtTime = useCallback((id: string, nextScale: number) => {
    const tNow = Math.round(timeRef.current * 100) / 100;
    setOverlays((prev) =>
      prev.map((ov) => {
        if (ov.id !== id) return ov;
        if (!ov.keyframes?.length) return { ...ov, scale: nextScale };
        const clampedT = clamp(tNow, ov.start, ov.end);
        const existing = ov.keyframes.find((kf) => Math.abs(kf.time - clampedT) <= 0.08);
        if (existing) {
          return {
            ...ov,
            keyframes: sortKeyframes(
              ov.keyframes.map((kf) =>
                kf.id === existing.id ? { ...kf, scale: nextScale } : kf,
              ),
            ),
          };
        }
        const sampled = sampleOverlayKeyframes(ov, clampedT);
        return {
          ...ov,
          keyframes: sortKeyframes([
            ...ov.keyframes,
            {
              id: uid("kf"),
              time: clampedT,
              x: sampled.x,
              y: sampled.y,
              scale: nextScale,
              opacity: sampled.opacity,
              rotation: sampled.rotation,
              easing: "ease-in-out",
            },
          ]),
        };
      }),
    );
  }, []);

  const rotateOverlayAtTime = useCallback((id: string, nextRotation: number) => {
    const tNow = Math.round(timeRef.current * 100) / 100;
    setOverlays((prev) =>
      prev.map((ov) => {
        if (ov.id !== id) return ov;
        if (!ov.keyframes?.length) return { ...ov, rotation: nextRotation };
        const clampedT = clamp(tNow, ov.start, ov.end);
        const existing = ov.keyframes.find((kf) => Math.abs(kf.time - clampedT) <= 0.08);
        if (existing) {
          return {
            ...ov,
            keyframes: sortKeyframes(
              ov.keyframes.map((kf) =>
                kf.id === existing.id ? { ...kf, rotation: nextRotation } : kf,
              ),
            ),
          };
        }
        const sampled = sampleOverlayKeyframes(ov, clampedT);
        return {
          ...ov,
          keyframes: sortKeyframes([
            ...ov.keyframes,
            {
              id: uid("kf"),
              time: clampedT,
              x: sampled.x,
              y: sampled.y,
              scale: sampled.scale,
              opacity: sampled.opacity,
              rotation: nextRotation,
              easing: "ease-in-out",
            },
          ]),
        };
      }),
    );
  }, []);

  const handleCaptureCover = useCallback(async () => {
    const blob = await previewRef.current?.capturePng(exportSize.width, exportSize.height);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stem = (exportName || "fasttrack-cover").replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 48);
    a.href = url;
    a.download = `${stem || "fasttrack-cover"}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [exportSize.width, exportSize.height, exportName]);

  const addLayer = useCallback(() => {
    const length = Math.max(1, totalDuration);
    const start = clamp(time, 0, Math.max(0, length - 0.5));
    const end = Math.min(length, start + 5);
    const layer = makeLayer(start, Math.max(start + 0.5, end), t("text.sample"));
    setLayers((prev) => [...prev, layer]);
    updateSelection({ kind: "text", id: layer.id });
  }, [totalDuration, time, t, updateSelection]);
  addLayerRef.current = addLayer;

  const handleSeek = useCallback(
    (nextTime: number) => {
      clearPreviewStop();
      setPlaying(false);
      setTime(nextTime);
      previewRef.current?.seek(nextTime);
    },
    [clearPreviewStop],
  );

  const handlePlayingChange = useCallback(
    (next: boolean) => {
      if (next && !clips.length) return;
      clearPreviewStop();
      setPlaying(next);
    },
    [clips.length, clearPreviewStop],
  );

  const applyTemplate = useCallback(
    (template: CardTemplate) => {
      setRatio(template.ratio);
      setVideoFrame({ ...template.videoFrame });
      if (template.textPatch.fontFamily) {
        void ensureFont(
          template.textPatch.fontFamily,
          template.textPatch.fontWeight ?? 700,
        );
      }
      setLayers((prev) => {
        if (!prev.length) return prev;
        const targetId = selectedId ?? prev[0].id;
        return prev.map((layer) =>
          layer.id === targetId ? { ...layer, ...template.textPatch } : layer,
        );
      });
      setExportState(initialState);
      requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
    },
    [selectedId],
  );

  const handleResetProject = useCallback(() => {
    if (!confirmReset) {
      setConfirmReset(true);
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = window.setTimeout(() => {
        resetTimerRef.current = null;
        setConfirmReset(false);
      }, 3000);
      return;
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    setConfirmReset(false);
    clearPreviewStop();
    setPlaying(false);
    clipsRef.current = [];
    setClips([]);
    setMediaBin([]);
    setMusic(null);
    setVideoFrame(DEFAULT_VIDEO_FRAME);
    setRatio("9:16");
    setLayers([]);
    setOverlays([]);
    setAdjustmentLayers([]);
    setNestedSequences({});
    setTracks(DEFAULT_TRACKS.map((tr) => ({ ...tr })));
    setExtraVideoClips([]);
    setActiveSequenceId("main");
    setSelectedClipKeys([]);
    setSfxClips([]);
    updateSelection(null);
    setTime(0);
    setSourceVolume(1);
    setMuted(false);
    setMusicVolume(0.7);
    setMusicOffset(0);
    setMusicFadeIn(0);
    setMusicFadeOut(0);
    setSfxVolume(1);
    setSfxMuted(false);
    setExpiredIds(new Set());
    setExportState(initialState);
    setError(null);
    try {
      window.localStorage.removeItem("fasttrack.localProject.v1");
      window.localStorage.removeItem("fasttrack-local-project");
    } catch {
      // Ignore storage errors.
    }
    historyRef.current = [];
    historyIndexRef.current = -1;
    syncHistoryFlags();
  }, [confirmReset, clearPreviewStop, syncHistoryFlags, updateSelection]);

  useEffect(
    () => () => {
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    },
    [],
  );

  async function handleExport() {
    if (!clips.length) return;
    setPlaying(false);
    setExportOpen(true);
    const controller = new AbortController();
    abortRef.current = controller;
    setExportState({
      ...initialState,
      running: true,
      stage: "preparing",
      totalFrames: Math.round(totalDuration * fps),
      startedAt: Date.now(),
    });

    try {
      const result = await exportVideo(
        {
          clips,
          music,
          layers,
          overlays,
          adjustmentLayers,
          nestedSequences,
          tracks,
          extraVideoClips,
          width: exportSize.width,
          height: exportSize.height,
          fps,
          fileName: exportName || undefined,
          format: exportFormat,
          codec: exportCodec,
          gifOptions,
          sourceVolume: muted ? 0 : sourceVolume,
          musicVolume: music ? musicVolume : 0,
          musicOffset,
          musicFadeIn,
          musicFadeOut,
          sfxClips,
          sfxVolume,
          sfxMuted,
          bitrateMbps,
          videoFrame,
        },
        (update) => {
          setExportState((prev) => ({
            ...prev,
            running: update.stage !== "done",
            stage: update.stage,
            frame: update.frame,
            totalFrames: update.totalFrames,
            encode: update.encode,
            error: null,
          }));
        },
        controller.signal,
      );
      setExportState((prev) => ({
        ...prev,
        running: false,
        stage: "done",
        encode: 1,
        downloadUrl: result.downloadUrl,
        fileName: result.fileName,
      }));
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      setExportState((prev) => ({
        ...prev,
        running: false,
        stage: aborted ? "idle" : "error",
        error: aborted
          ? null
          : err instanceof Error
            ? errorText(err.message)
            : t("common.exportFailed"),
      }));
    } finally {
      abortRef.current = null;
    }
  }

  function handleCancel() {
    abortRef.current?.abort();
  }

  async function handleSave() {
    if (!clips.length || saving) return;
    setSaving(true);
    setError(null);
    const project = buildProjectPayload();

    try {
      await onSaveProject(project);
      lastSavedJsonRef.current = JSON.stringify({
        clips: project.clips,
        music: project.music,
        videoFrame: project.videoFrame,
        ratio: project.ratio,
        layers: project.layers,
        overlays: project.overlays,
        adjustmentLayers: project.adjustmentLayers,
        nestedSequences: project.nestedSequences,
        tracks: project.tracks,
        extraVideoClips: project.extraVideoClips,
        sfxClips: project.sfxClips,
        sfxVolume: project.sfxVolume,
        sfxMuted: project.sfxMuted,
        resolution: project.resolution,
        quality: project.quality,
        sourceVolume: project.sourceVolume,
        muted: project.muted,
        musicVolume: project.musicVolume,
        musicOffset: project.musicOffset,
        musicFadeIn: project.musicFadeIn,
        musicFadeOut: project.musicFadeOut,
      });
      setAutoSavedNotice(false);
      setSavedNotice(true);
      if (saveNoticeTimer.current !== null) {
        window.clearTimeout(saveNoticeTimer.current);
      }
      saveNoticeTimer.current = window.setTimeout(() => {
        saveNoticeTimer.current = null;
        setSavedNotice(false);
      }, 2200);
    } catch (err) {
      setError(err instanceof Error ? errorText(err.message) : t("project.saveError"));
    } finally {
      setSaving(false);
    }
  }
  handleSaveRef.current = handleSave;

  const hasClips = clips.length > 0;
  const expiredClipsCount = clips.filter((clip) => !clip.nestedId && expiredIds.has(clip.asset.id)).length;
  const musicExpired = Boolean(music && expiredIds.has(music.id));
  const totalExpiredCount = expiredClipsCount + (musicExpired ? 1 : 0);

  const selectedClip = useMemo(
    () =>
      selection?.kind === "clip"
        ? clips.find((c) => c.key === selection.key) ?? null
        : null,
    [selection, clips],
  );
  const selectedClipMuted = selectedClip
    ? Boolean(selectedClip.muted || (selectedClip.volume ?? 1) <= 0.001)
    : muted;

  const saveIndicator = saving
    ? t("studio.saving")
    : savedNotice || autoSavedNotice
      ? t("studio.autoSaved")
      : null;

  function renderToolBody(tab: ToolTab) {
    if (tab === "media") {
      return (
        <SourceCard
          mediaBin={mediaBin}
          clips={clips}
          busy={sourceBusy}
          sampleBusy={sampleBusy}
          expiredIds={expiredIds}
          onImportAsset={handleImportAsset}
          onAddToTimeline={handleAddSource}
          onDeleteFromLibrary={handleDeleteFromLibrary}
          onLoadSample={handleLoadSample}
        />
      );
    }
    if (tab === "text") {
      return (
        <TextPanel
          layers={layers}
          selectedId={selectedId}
          duration={totalDuration}
          time={time}
          onSelect={(id) => updateSelection(id ? { kind: "text", id } : null)}
          onChange={updateLayer}
          onAdd={addLayer}
          onDelete={deleteLayer}
          onDuplicate={duplicateLayer}
          onPreviewAnimation={previewLayerAnimation}
          onSeek={handleSeek}
          onReorderLayer={reorderLayer}
          onBatchAdd={batchAddLayers}
          clips={activeClips}
          extraVideoClips={activeSequenceId === "main" ? extraVideoClips : []}
          music={music}
          sfxClips={sfxClips}
          sfxMuted={sfxMuted}
          openAutoCaptionSignal={openAutoCaptionSignal}
          savedPresets={savedPresets}
          presetsLoading={presetsLoading}
          isCloudSignedIn={false}
          onSavePreset={handleSavePreset}
          onApplyPreset={handleApplyPreset}
          onRenamePreset={handleRenamePreset}
          onDeletePreset={handleDeletePreset}
        />
      );
    }
    if (tab === "stickers") {
      return (
        <OverlayPanel
          overlays={overlays}
          selectedId={selectedOverlayId}
          duration={totalDuration}
          time={time}
          onSelect={(id) => updateSelection(id ? { kind: "overlay", id } : null)}
          onAdd={addOverlay}
          onChange={updateOverlay}
          onDelete={deleteOverlay}
          onDuplicate={duplicateOverlay}
          onReorder={reorderOverlay}
          onSeek={handleSeek}
        />
      );
    }
    if (tab === "effects") {
      const fxClip =
        (selection?.kind === "clip" ? activeClips.find((c) => c.key === selection.key) : null) ??
        activeClips[timelineIndexAt(timeline, time)] ??
        activeClips[0] ??
        null;
      const fxClipItem = fxClip ? timeline.find((it) => it.clip.key === fxClip.key) ?? null : null;
      const fxExtraVideo =
        (selection?.kind === "extraVideo"
          ? extraVideoClips.find((c) => c.id === selection.id)
          : null) ??
        extraVideoClips[0] ??
        null;
      const fxOverlay =
        (selection?.kind === "overlay" ? overlays.find((o) => o.id === selection.id) : null) ??
        overlays.find((o) => o.id === selectedOverlayId) ??
        overlays[0] ??
        null;
      const fxLayer =
        (selection?.kind === "text" ? layers.find((l) => l.id === selection.id) : null) ??
        layers.find((l) => l.id === selectedId) ??
        layers[0] ??
        null;
      const fxAdj =
        (selection?.kind === "adjustment"
          ? adjustmentLayers.find((a) => a.id === selection.id)
          : null) ??
        adjustmentLayers[0] ??
        null;

      const targetLabel =
        effectTargetKind === "clip"
          ? fxClip?.nestedName ?? fxClip?.asset.name ?? "Video"
          : effectTargetKind === "extraVideo"
            ? fxExtraVideo?.asset.name ?? "Video V2+"
            : effectTargetKind === "overlay"
              ? fxOverlay?.name ?? "Image"
              : effectTargetKind === "text"
                ? fxLayer?.text?.slice(0, 18) || "Teks"
                : fxAdj?.name ?? "Adjustment";

      let targetTime = time;
      let targetMinTime = 0;
      let targetMaxTime = Math.max(0.2, totalDuration);
      let onSeekTargetTime: ((nextT: number) => void) | undefined = handleSeek;

      if (effectTargetKind === "clip" && fxClipItem) {
        targetMinTime = 0;
        targetMaxTime = Math.max(0.1, fxClipItem.length);
        targetTime = clamp(time - fxClipItem.offset, 0, targetMaxTime);
        const offset = fxClipItem.offset;
        onSeekTargetTime = (lt) => handleSeek(offset + lt);
      } else if (effectTargetKind === "extraVideo" && fxExtraVideo) {
        const len = Math.max(0.1, freeVideoClipLength(fxExtraVideo));
        targetMinTime = 0;
        targetMaxTime = len;
        targetTime = clamp(time - fxExtraVideo.start, 0, len);
        const start = fxExtraVideo.start;
        onSeekTargetTime = (lt) => handleSeek(start + lt);
      } else if (effectTargetKind === "overlay" && fxOverlay) {
        targetMinTime = fxOverlay.start;
        targetMaxTime = Math.max(fxOverlay.start + 0.1, fxOverlay.end);
        targetTime = clamp(time, targetMinTime, targetMaxTime);
      } else if (effectTargetKind === "text" && fxLayer) {
        targetMinTime = fxLayer.start;
        targetMaxTime = Math.max(fxLayer.start + 0.1, fxLayer.end);
        targetTime = clamp(time, targetMinTime, targetMaxTime);
      } else if (effectTargetKind === "adjustment" && fxAdj) {
        targetMinTime = fxAdj.start;
        targetMaxTime = Math.max(fxAdj.start + 0.1, fxAdj.end);
        targetTime = clamp(time, targetMinTime, targetMaxTime);
      }

      return (
        <EffectsLibraryPanel
          targetKind={effectTargetKind}
          targetLabel={targetLabel}
          selectedClip={fxClip}
          selectedExtraVideo={fxExtraVideo}
          selectedOverlay={fxOverlay}
          selectedLayer={fxLayer}
          selectedAdjustment={fxAdj}
          hasAnyClip={activeClips.length > 0}
          hasAnyExtraVideo={extraVideoClips.length > 0}
          hasAnyOverlay={overlays.length > 0}
          hasAnyLayer={layers.length > 0}
          hasAnyAdjustment={adjustmentLayers.length > 0}
          targetTime={targetTime}
          targetMinTime={targetMinTime}
          targetMaxTime={targetMaxTime}
          onSeekTargetTime={onSeekTargetTime}
          onSelectTargetKind={setEffectTargetKind}
          onUpdateEffects={handleUpdateLayerEffects}
          onUpdatePosterizeFps={handleUpdatePosterizeFps}
        />
      );
    }
    if (tab === "templates") {
      return (
        <section className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            {CARD_TEMPLATES.map((tpl) => {
              const active =
                ratio === tpl.ratio && videoFrame.background === tpl.videoFrame.background;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className={`focus-ring flex flex-col gap-1 rounded-xl border p-3 text-left transition cursor-pointer ${
                    active
                      ? "border-accent bg-accent/12 text-ink"
                      : "border-line bg-paper/45 text-muted hover:border-line-strong hover:text-ink"
                  }`}
                >
                  <span className="text-[12px] font-semibold text-ink">
                    {t(tpl.labelKey)}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-muted">
                    {tpl.ratio} · {tpl.videoFrame.background}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      );
    }
    if (tab === "ai") {
      return (
        <AiToolsPanel
          subTab={aiSubTab}
          onSubTabChange={setAiSubTab}
          clips={activeClips}
          timeline={timeline}
          layers={layers}
          overlays={overlays}
          selectedClipKey={selection?.kind === "clip" ? selection.key : null}
          selectedOverlayId={selection?.kind === "overlay" ? selection.id : selectedOverlayId}
          onSeek={handleSeek}
          onClipPatch={(key, patch) => {
            setActiveClips((prev) =>
              prev.map((c) => (c.key === key ? { ...c, ...patch } : c)),
            );
            setExportState(initialState);
            requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
          }}
          onReplaceClipWithSegments={(clipKey, nextClips) => {
            if (!nextClips.length) return;
            setActiveClips((prev) => {
              const idx = prev.findIndex((c) => c.key === clipKey);
              if (idx === -1) return prev;
              return [...prev.slice(0, idx), ...nextClips, ...prev.slice(idx + 1)];
            });
            updateSelection({ kind: "clip", key: nextClips[0].key });
            setExportState(initialState);
            requestAnimationFrame(() => previewRef.current?.seek(timeRef.current));
          }}
          onOverlayChange={updateOverlay}
          onLayerChange={updateLayer}
        />
      );
    }
    if (tab === "transitions") {
      return clips.length > 1 ? (
        <TransitionPanel
          clips={clips}
          timeline={timeline}
          selectedClipKey={selection?.kind === "transition" ? selection.clipKey : null}
          onSelectSeam={(key) => updateSelection({ kind: "transition", clipKey: key })}
          onChange={updateClipTransition}
          onApplyAll={applyTransitionToAll}
          onPreview={previewTransition}
        />
      ) : (
        <p className="py-2 text-[12px] leading-relaxed text-muted">
          {t("studio.noTransitionYet")}
        </p>
      );
    }
    if (tab === "audio") {
      return (
        <div className="flex flex-col gap-3">
          <AudioPanel
            music={music}
            onMusic={(asset) => {
              setMusic(asset);
              setMusicOffset(0);
              setExportState(initialState);
              if (asset) updateSelection({ kind: "music" });
            }}
            musicVolume={musicVolume}
            onMusicVolume={setMusicVolume}
            musicOffset={musicOffset}
            onMusicOffset={setMusicOffset}
            musicFadeIn={musicFadeIn}
            onMusicFadeIn={setMusicFadeIn}
            musicFadeOut={musicFadeOut}
            onMusicFadeOut={setMusicFadeOut}
            sourceVolume={sourceVolume}
            onSourceVolume={setSourceVolume}
            muted={muted}
            onMuted={setMuted}
            sfxClips={sfxClips}
            sfxVolume={sfxVolume}
            onSfxVolume={setSfxVolume}
            sfxMuted={sfxMuted}
            onSfxMuted={setSfxMuted}
            time={time}
            duration={totalDuration}
            onAddSfx={addSfxClip}
            onSelectSfx={(id) => updateSelection({ kind: "sfx", id })}
            onDeleteSfx={deleteSfxClip}
            sfxBookmarks={sfxBookmarks}
            isCloudSignedIn={false}
            onToggleSfxBookmark={handleToggleSfxBookmark}
            onDeleteSfxBookmark={handleDeleteSfxBookmark}
          />
          {music && (
            <p className="px-1 text-[11px] leading-relaxed text-muted">
              {t("studio.musicOffsetHint")}
            </p>
          )}
        </div>
      );
    }
    return (
      <VideoFramePanel
        hasSource={hasClips}
        frame={videoFrame}
        onChange={(frame) => {
          setVideoFrame(frame);
          setExportState(initialState);
        }}
      />
    );
  }

  function renderInspector() {
    return (
      <StudioInspector
        clips={activeClips}
        timeline={timeline}
        totalDuration={totalDuration}
        exportWidth={exportSize.width}
        exportHeight={exportSize.height}
        layers={layers}
        music={music}
        videoFrame={videoFrame}
        time={time}
        selection={selection}
        sourceVolume={sourceVolume}
        masterMuted={muted}
        musicVolume={musicVolume}
        musicOffset={musicOffset}
        musicFadeIn={musicFadeIn}
        musicFadeOut={musicFadeOut}
        canSplit={splitStatus.canSplit}
        splitReason={splitStatus.reason}
        onSelect={updateSelection}
        onClipTrim={updateClipTrim}
        onClipVolume={updateClipVolume}
        onClipSpeed={updateClipSpeed}
        onClipTransform={updateClipTransform}
        onClipToggleMute={toggleClipMute}
        onClipReorder={reorderClips}
        onClipSplit={splitAtPlayhead}
        onClipDuplicate={duplicateClip}
        onClipDelete={removeClip}
        onTransitionChange={updateClipTransition}
        onTransitionApplyAll={applyTransitionToAll}
        onTransitionPreview={previewTransition}
        onFrameChange={(frame) => {
          setVideoFrame(frame);
          setExportState(initialState);
        }}
        onLayerChange={updateLayer}
        onLayerAdd={addLayer}
        onLayerDelete={deleteLayer}
        onLayerDuplicate={duplicateLayer}
        onLayerReorder={reorderLayer}
        onLayerBatchAdd={batchAddLayers}
        onLayerPreviewAnimation={previewLayerAnimation}
        overlays={overlays}
        onOverlayAdd={addOverlay}
        onOverlayChange={updateOverlay}
        onOverlayDelete={deleteOverlay}
        onOverlayDuplicate={duplicateOverlay}
        onOverlayReorder={reorderOverlay}
        onMusicChange={(asset) => {
          setMusic(asset);
          setMusicOffset(0);
          setExportState(initialState);
        }}
        onMusicVolume={setMusicVolume}
        onMusicOffset={setMusicOffset}
        onMusicFadeIn={setMusicFadeIn}
        onMusicFadeOut={setMusicFadeOut}
        sfxClips={sfxClips}
        sfxVolume={sfxVolume}
        onSfxVolume={setSfxVolume}
        sfxMuted={sfxMuted}
        onSfxMuted={setSfxMuted}
        onSfxAdd={addSfxClip}
        onSfxChange={updateSfxClip}
        onSfxDelete={deleteSfxClip}
        onSfxDuplicate={duplicateSfxClip}
        onSfxToggleMute={toggleSfxMute}
        onSourceVolume={setSourceVolume}
        onMasterMuted={setMuted}
        onSeek={handleSeek}
        onOpenExport={() => {
          setMobileSheet(null);
          setExportOpen(true);
        }}
        adjustmentLayers={adjustmentLayers}
        onAdjustmentChange={updateAdjustmentLayer}
        onAdjustmentDelete={deleteAdjustmentLayer}
        onAdjustmentDuplicate={duplicateAdjustmentLayer}
        onAdjustmentAdd={addAdjustmentLayer}
        nestedSequences={nestedSequences}
        isInsideNest={activeSequenceId !== "main"}
        selectedClipKeys={selectedClipKeys}
        onEnterNest={enterNest}
        onUnnest={unnestClip}
        onNestSelected={nestSelectedClips}
        savedPresets={savedPresets}
        presetsLoading={presetsLoading}
        isCloudSignedIn={false}
        onSavePreset={handleSavePreset}
        onApplyPreset={handleApplyPreset}
        onRenamePreset={handleRenamePreset}
        onDeletePreset={handleDeletePreset}
        sfxBookmarks={sfxBookmarks}
        onToggleSfxBookmark={handleToggleSfxBookmark}
        onDeleteSfxBookmark={handleDeleteSfxBookmark}
        extraVideoClips={extraVideoClips}
        onExtraVideoChange={handleExtraVideoChange}
        onExtraVideoDelete={handleExtraVideoDelete}
        onOpenAiTool={(sub) => {
          setAiSubTab(sub);
          setActiveTool("ai");
          setMobileSheet("ai");
        }}
      />
    );
  }

  const activeToolMeta = TOOL_ITEMS.find((item) => item.id === activeTool) ?? TOOL_ITEMS[0];

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-paper text-ink">
      {/* Hidden multi-file upload input for instant empty-stage Upload Video / Image */}
      <input
        ref={quickUploadInputRef}
        type="file"
        multiple
        accept="video/*,image/*"
        hidden
        onChange={(event) => {
          void handleQuickUploadFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <input
        ref={musicReplaceInputRef}
        type="file"
        accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/flac"
        hidden
        onChange={(event) => {
          void handleReplaceMusic(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <input
        ref={extraVideoUploadInputRef}
        type="file"
        accept="video/*"
        hidden
        onChange={(event) => {
          void handleExtraVideoFilePicked(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      {/* Unified Studio Top Bar */}
      <header className="relative z-40 flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <a href="/" className="flex shrink-0 items-center gap-2 whitespace-nowrap">
            <Wordmark
              markClassName="h-6 w-6 text-accent"
              textClassName="text-[19px] text-ink"
            />
          </a>
          <span className="hidden h-4 w-px bg-line lg:inline-block" />
          <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-line bg-paper p-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo}
              aria-label={t("editor.undo")}
              title={`${t("editor.undo")} (Ctrl+Z)`}
              className="focus-ring grid h-7 w-7 place-items-center rounded-md text-ink transition hover:bg-ink/[0.06] disabled:opacity-30 cursor-pointer"
            >
              <UndoIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={!canRedo}
              aria-label={t("editor.redo")}
              title={`${t("editor.redo")} (Ctrl+Shift+Z)`}
              className="focus-ring grid h-7 w-7 place-items-center rounded-md text-ink transition hover:bg-ink/[0.06] disabled:opacity-30 cursor-pointer"
            >
              <RedoIcon className="h-3.5 w-3.5" />
            </button>
          </div>
          {saveIndicator && (
            <span className="hidden shrink-0 text-[11px] font-medium text-muted whitespace-nowrap sm:inline">
              {saveIndicator}
            </span>
          )}
        </div>

        {/* Desktop Right Controls */}
        <div className="hidden shrink-0 items-center gap-1.5 lg:flex">
          {hasClips && (
            <button
              type="button"
              onClick={handleResetProject}
              className={`btn h-8 px-2.5 py-0 text-[11.5px] whitespace-nowrap shrink-0 ${
                confirmReset
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-800 dark:text-amber-200"
                  : ""
              }`}
            >
              <ResetIcon className="h-3.5 w-3.5" />
              {confirmReset ? t("editor.newProjectConfirm") : t("editor.newProject")}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            aria-label={lang === "id" ? "Pintasan keyboard" : "Keyboard shortcuts"}
            title={`${lang === "id" ? "Pintasan keyboard" : "Keyboard shortcuts"} (?)`}
            className="focus-ring grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-paper text-muted transition hover:border-line-strong hover:text-ink cursor-pointer"
          >
            <KeyboardIcon className="h-3.5 w-3.5" />
          </button>
          <a
            href="/help"
            title={t("account.help")}
            className="focus-ring grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-paper text-muted transition hover:border-line-strong hover:text-ink"
          >
            <HelpIcon className="h-3.5 w-3.5" />
          </a>
          <LanguageToggle />
          <ThemeToggle />
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!hasClips || saving}
            title={t("project.save")}
            className="btn h-8 px-2.5 py-0 text-[11.5px] whitespace-nowrap shrink-0"
          >
            <SaveIcon className="h-3.5 w-3.5" />
            <span>{t("project.save")}</span>
          </button>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            disabled={!hasClips}
            className="btn btn-primary h-8 px-3.5 py-0 text-[12px] whitespace-nowrap shrink-0"
          >
            {exportState.running ? (
              <SpinnerIcon className="h-3.5 w-3.5" />
            ) : (
              <DownloadIcon className="h-3.5 w-3.5" />
            )}
            Export
          </button>
        </div>

        {/* Mobile Right Controls */}
        <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            disabled={!hasClips}
            className="btn btn-primary h-8 px-3 py-0 text-[11.5px] whitespace-nowrap shrink-0"
          >
            {exportState.running ? (
              <SpinnerIcon className="h-3.5 w-3.5" />
            ) : (
              <DownloadIcon className="h-3.5 w-3.5" />
            )}
            Export
          </button>
          <button
            type="button"
            onClick={() => setMobileMenu((value) => !value)}
            aria-label={t(mobileMenu ? "editor.mobileClose" : "editor.mobileMenu")}
            aria-expanded={mobileMenu}
            className="focus-ring grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-paper text-ink"
          >
            {mobileMenu ? <XIcon className="h-4 w-4" /> : <MenuIcon className="h-4 w-4" />}
          </button>
        </div>

        {/* Mobile Overflow Menu */}
        {mobileMenu && (
          <div className="absolute left-0 right-0 top-[52px] z-50 border-b border-line bg-surface p-3 shadow-2xl lg:hidden">
            <div className="mt-2 flex items-center justify-between rounded-xl border border-line px-2.5 py-1.5">
              <span className="text-[10.5px] text-muted">{t("common.language")}</span>
              <div className="flex items-center gap-2">
                <LanguageToggle />
                <ThemeToggle />
              </div>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenu(false);
                  void handleSave();
                }}
                disabled={!hasClips || saving}
                className="btn"
              >
                <SaveIcon className="h-3.5 w-3.5" /> {t("project.save")}
              </button>
              <a href="/help" className="btn">
                <HelpIcon className="h-3.5 w-3.5" /> {t("account.help")}
              </a>
              {hasClips && (
                <button
                  type="button"
                  onClick={() => {
                    handleResetProject();
                    if (confirmReset) setMobileMenu(false);
                  }}
                  className={`btn ${
                    confirmReset
                      ? "border-amber-500/60 bg-amber-500/15 text-amber-800 dark:text-amber-200"
                      : ""
                  }`}
                >
                  <ResetIcon className="h-3.5 w-3.5" />
                  {confirmReset ? t("editor.newProjectConfirm") : t("editor.newProject")}
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Inline Alert Banners (Expired Media / Errors) */}
      {(totalExpiredCount > 0 || error) && (
        <div className="shrink-0 space-y-1.5 border-b border-line bg-paper px-3 py-2">
          {totalExpiredCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11.5px] text-amber-900 dark:text-amber-100">
              <div className="flex min-w-0 items-center gap-2">
                <AlertIcon className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
                <span className="truncate">
                  {t("editor.expiredBody", { count: totalExpiredCount })}
                  {musicExpired ? ` · ${t("editor.expiredMusic")}` : ""}
                </span>
              </div>
              {musicExpired && (
                <button
                  type="button"
                  onClick={() => musicReplaceInputRef.current?.click()}
                  disabled={replacingMusic}
                  className="btn h-7 shrink-0 border-amber-500/50 bg-amber-500/20 px-2.5 py-0 text-[11px] text-amber-900 hover:bg-amber-500/30 dark:text-amber-100"
                >
                  {replacingMusic ? (
                    <SpinnerIcon className="h-3 w-3" />
                  ) : (
                    <RefreshIcon className="h-3 w-3" />
                  )}
                  {replacingMusic ? t("editor.replacing") : t("editor.replace")}
                </button>
              )}
            </div>
          )}
          {error && (
            <div className="alert flex items-center justify-between gap-2 py-1.5">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Middle Studio Workspace (Desktop 4-pane · Mobile Preview Top) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop Left Icon Rail */}
        <nav
          aria-label="Studio tools"
          className="hidden w-[64px] shrink-0 flex-col items-center gap-1 border-r border-line bg-surface py-2 lg:flex"
        >
          {TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTool(item.id)}
                className={`focus-ring flex w-14 flex-col items-center gap-1 rounded-xl py-2 text-[9.5px] font-semibold transition cursor-pointer ${
                  active
                    ? "bg-accent/15 text-accent"
                    : "text-muted hover:bg-ink/[0.04] hover:text-ink"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="truncate">{t(item.labelKey)}</span>
              </button>
            );
          })}
        </nav>

        {/* Desktop Left Tool Drawer */}
        <aside className="hidden w-[290px] shrink-0 flex-col overflow-hidden border-r border-line bg-surface lg:flex xl:w-[310px]">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-line px-3.5">
            <span className="card-title">{t(activeToolMeta.labelKey)}</span>
            {activeTool === "media" && hasClips && (
              <span className="font-mono text-[10px] tabular-nums text-muted">
                {clips.length}/{MAX_CLIPS}
              </span>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3">
            {renderToolBody(activeTool)}
          </div>
        </aside>

        {/* Center Preview Stage (both Desktop & Mobile) */}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-stage">
          <PreviewStage
            previewRef={previewRef}
            clips={activeClips}
            music={music}
            ratio={ratio}
            onRatio={setRatio}
            baseRes={resolution === 360 ? 720 : resolution}
            fps={fps}
            previewQuality={previewQuality}
            onPreviewQuality={setPreviewQuality}
            watermarked={false}
            layers={activeSequenceId === "main" ? layers : []}
            overlays={activeSequenceId === "main" ? overlays : []}
            adjustmentLayers={activeSequenceId === "main" ? adjustmentLayers : []}
            nestedSequences={activeSequenceId === "main" ? nestedSequences : undefined}
            tracks={activeSequenceId === "main" ? tracks : undefined}
            extraVideoClips={activeSequenceId === "main" ? extraVideoClips : []}
            videoFrame={videoFrame}
            selectedId={selectedId}
            selectedOverlayId={selectedOverlayId}
            onSelect={(id) => updateSelection(id ? { kind: "text", id } : null)}
            onSelectOverlay={(id) => updateSelection(id ? { kind: "overlay", id } : null)}
            onMoveLayer={moveLayer}
            onScaleLayer={scaleLayerAtTime}
            onRotateLayer={rotateLayerAtTime}
            onMoveOverlay={moveOverlay}
            onScaleOverlay={scaleOverlayAtTime}
            onRotateOverlay={rotateOverlayAtTime}
            onCaptureCover={() => void handleCaptureCover()}
            playing={playing}
            onPlaying={handlePlayingChange}
            time={time}
            onTime={setTime}
            sourceVolume={sourceVolume}
            muted={muted}
            musicVolume={musicVolume}
            musicOffset={musicOffset}
            musicFadeIn={musicFadeIn}
            musicFadeOut={musicFadeOut}
            sfxClips={sfxClips}
            sfxVolume={sfxVolume}
            sfxMuted={sfxMuted}
            hideScrubber
            onUploadEmpty={() => quickUploadInputRef.current?.click()}
            onLoadSample={() => void handleLoadSample()}
            sampleBusy={sampleBusy}
          />
        </main>

        {/* Desktop Right Contextual Inspector */}
        <aside className="hidden w-[300px] shrink-0 flex-col overflow-hidden border-l border-line bg-surface lg:flex xl:w-[320px]">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-line px-3.5">
            <span className="card-title">{t("studio.inspector")}</span>
            {selection && (
              <button
                type="button"
                onClick={() => updateSelection(null)}
                className="text-[10.5px] font-medium text-muted hover:text-ink cursor-pointer"
              >
                {t("studio.done")}
              </button>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3">
            {renderInspector()}
          </div>
        </aside>
      </div>

      {/* Bottom Multi-Track Timeline (Desktop & Mobile) */}
      <div className="h-[196px] shrink-0 lg:h-[248px]">
        <StudioTimeline
          zoomCommand={timelineZoomCmd}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenCaptions={() => {
            setActiveTool("text");
            setMobileSheet("text");
            setOpenAutoCaptionSignal((prev) => prev + 1);
          }}
          clips={activeClips}
          timeline={timeline}
          totalDuration={totalDuration}
          layers={activeSequenceId === "main" ? layers : []}
          overlays={activeSequenceId === "main" ? overlays : []}
          adjustmentLayers={activeSequenceId === "main" ? adjustmentLayers : []}
          nestedSequences={nestedSequences}
          activeSequenceName={activeSequenceName}
          selectedClipKeys={selectedClipKeys}
          onToggleSelectClip={toggleSelectClip}
          onNestSelected={nestSelectedClips}
          onEnterNest={enterNest}
          onExitNest={exitNest}
          music={music}
          musicOffset={musicOffset}
          musicFadeIn={musicFadeIn}
          musicFadeOut={musicFadeOut}
          sfxClips={sfxClips}
          sfxVolume={sfxVolume}
          sfxMuted={sfxMuted}
          onToggleSfxMute={() => setSfxMuted((prev) => !prev)}
          time={time}
          playing={playing}
          selection={selection}
          expiredIds={expiredIds}
          canSplit={splitStatus.canSplit}
          splitReason={splitStatus.reason}
          onSelect={updateSelection}
          onSeek={handleSeek}
          onSplit={splitAtPlayhead}
          onDuplicate={duplicateSelected}
          onToggleMute={toggleMuteSelected}
          onDelete={deleteSelected}
          onClipTrim={updateClipTrim}
          onClipReorder={reorderClips}
          onClipKeyframeTime={updateClipKeyframeTime}
          onExtraVideoKeyframeTime={activeSequenceId === "main" ? updateExtraVideoKeyframeTime : undefined}
          onLayerTiming={updateLayerTiming}
          onOverlayTiming={updateOverlayTiming}
          onOverlayKeyframeTime={updateOverlayKeyframeTime}
          onAdjustmentTiming={updateAdjustmentTiming}
          onAdjustmentKeyframeTime={updateAdjustmentKeyframeTime}
          onKeyframeTime={updateKeyframeTime}
          onMusicOffset={setMusicOffset}
          onSfxTiming={updateSfxTiming}
          onAddMusic={() => {
            setActiveTool("audio");
            setMobileSheet("audio");
          }}
          onAddSfx={() => {
            setActiveTool("audio");
            setMobileSheet("audio");
          }}
          onAddText={() => {
            addLayer();
            setActiveTool("text");
            setMobileSheet("text");
          }}
          onAddAdjustment={activeSequenceId === "main" ? addAdjustmentLayer : undefined}
          onTransitionChange={updateClipTransition}
          onTransitionApplyAll={applyTransitionToAll}
          onTransitionPreview={previewTransition}
          onOpenTransitions={() => {
            setActiveTool("transitions");
            setMobileSheet("transitions");
          }}
          tracks={activeSequenceId === "main" ? tracks : undefined}
          extraVideoClips={activeSequenceId === "main" ? extraVideoClips : []}
          onAddTrack={activeSequenceId === "main" ? handleAddTrack : undefined}
          onDeleteTrack={activeSequenceId === "main" ? handleDeleteTrack : undefined}
          onToggleTrackHidden={activeSequenceId === "main" ? handleToggleTrackHidden : undefined}
          onMoveTrack={activeSequenceId === "main" ? handleMoveTrack : undefined}
          onReorderTracks={activeSequenceId === "main" ? handleReorderTracks : undefined}
          onExtraVideoAdd={activeSequenceId === "main" ? handleExtraVideoAdd : undefined}
          onExtraVideoTiming={activeSequenceId === "main" ? handleExtraVideoTiming : undefined}
          onLayerTrackChange={activeSequenceId === "main" ? handleLayerTrackChange : undefined}
          onOverlayTrackChange={activeSequenceId === "main" ? handleOverlayTrackChange : undefined}
          onDropMediaAsset={activeSequenceId === "main" ? handleDropMediaAsset : undefined}
        />
      </div>

      {/* Mobile CapCut Bottom Thumb Toolbar */}
      <nav
        aria-label="Mobile editing toolbar"
        className="flex h-[62px] shrink-0 items-center gap-1 overflow-x-auto border-t border-line bg-surface px-2 pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {selection?.kind === "clip" && selectedClip ? (
          <>
            <button
              type="button"
              onClick={() => updateSelection(null)}
              className="focus-ring flex min-h-[46px] min-w-[46px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold text-muted"
            >
              <XIcon className="h-4 w-4" />
              <span>{t("studio.done")}</span>
            </button>
            <button
              type="button"
              onClick={splitAtPlayhead}
              disabled={!splitStatus.canSplit}
              className="focus-ring flex min-h-[46px] min-w-[54px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold text-ink disabled:opacity-35"
            >
              <ScissorsIcon className="h-4 w-4" />
              <span>{t("studio.split")}</span>
            </button>
            <button
              type="button"
              onClick={() => toggleClipMute(selectedClip.key)}
              className={`focus-ring flex min-h-[46px] min-w-[54px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold ${
                selectedClipMuted ? "text-amber-500" : "text-ink"
              }`}
            >
              {selectedClipMuted ? (
                <VolumeMuteIcon className="h-4 w-4" />
              ) : (
                <VolumeIcon className="h-4 w-4" />
              )}
              <span>{selectedClipMuted ? t("studio.unmuteClip") : t("studio.muteClip")}</span>
            </button>
            <button
              type="button"
              onClick={() => duplicateClip(selectedClip.key)}
              disabled={clips.length >= MAX_CLIPS}
              className="focus-ring flex min-h-[46px] min-w-[54px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold text-ink disabled:opacity-35"
            >
              <CopyIcon className="h-4 w-4" />
              <span>{t("studio.duplicate")}</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileSheet("inspector")}
              className="focus-ring flex min-h-[46px] min-w-[54px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold text-accent"
            >
              <SlidersIcon className="h-4 w-4" />
              <span>{t("studio.toolEdit")}</span>
            </button>
            <button
              type="button"
              onClick={() => removeClip(selectedClip.key)}
              className="focus-ring flex min-h-[46px] min-w-[54px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold text-red-500"
            >
              <TrashIcon className="h-4 w-4" />
              <span>{t("studio.delete")}</span>
            </button>
          </>
        ) : selection?.kind === "text" ? (
          <>
            <button
              type="button"
              onClick={() => updateSelection(null)}
              className="focus-ring flex min-h-[46px] min-w-[46px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold text-muted"
            >
              <XIcon className="h-4 w-4" />
              <span>{t("studio.done")}</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileSheet("inspector")}
              className="focus-ring flex min-h-[46px] min-w-[60px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold text-accent"
            >
              <TypeIcon className="h-4 w-4" />
              <span>{t("studio.toolEdit")}</span>
            </button>
            <button
              type="button"
              onClick={duplicateSelected}
              className="focus-ring flex min-h-[46px] min-w-[60px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold text-ink"
            >
              <CopyIcon className="h-4 w-4" />
              <span>{t("studio.duplicate")}</span>
            </button>
            <button
              type="button"
              onClick={deleteSelected}
              className="focus-ring flex min-h-[46px] min-w-[60px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold text-red-500"
            >
              <TrashIcon className="h-4 w-4" />
              <span>{t("studio.delete")}</span>
            </button>
          </>
        ) : (
          <>
            {TOOL_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = mobileSheet === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTool(item.id);
                    setMobileSheet(item.id);
                  }}
                  className={`focus-ring flex min-h-[46px] min-w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold transition ${
                    active ? "bg-accent/15 text-accent" : "text-muted hover:text-ink"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{t(item.labelKey)}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileSheet("inspector")}
              className="focus-ring flex min-h-[46px] min-w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[10px] font-semibold text-muted hover:text-ink"
            >
              <SlidersIcon className="h-4 w-4" />
              <span>{t("studio.inspector")}</span>
            </button>
          </>
        )}
      </nav>

      {/* Mobile Bottom Sheet Drawer */}
      {mobileSheet && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/45 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileSheet(null)}
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[68dvh] flex-col overflow-hidden rounded-t-3xl border-t border-line bg-surface shadow-2xl"
          >
            <div className="flex shrink-0 flex-col items-center border-b border-line px-4 pb-2.5 pt-2">
              <span className="mb-2 h-1 w-10 rounded-full bg-line-strong" />
              <div className="flex w-full items-center justify-between">
                <span className="card-title">
                  {mobileSheet === "inspector"
                    ? t("studio.inspector")
                    : t(TOOL_ITEMS.find((i) => i.id === mobileSheet)?.labelKey ?? "studio.toolMedia")}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileSheet(null)}
                  aria-label={t("studio.close")}
                  className="focus-ring grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-ink/[0.06] hover:text-ink"
                >
                  <XIcon className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {mobileSheet === "inspector"
                ? renderInspector()
                : renderToolBody(mobileSheet)}
            </div>
          </div>
        </div>
      )}

      {/* Export Modal */}
      {exportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => {
            if (!exportState.running) setExportOpen(false);
          }}
        >
          <div
            data-modal-dialog
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl sm:rounded-2xl"
          >
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
              <span className="font-display text-[15px] font-bold text-ink">
                {t("studio.exportTitle")}
              </span>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                aria-label={t("studio.close")}
                className="focus-ring grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-ink/[0.06] hover:text-ink cursor-pointer"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <ExportPanel
                ready={hasClips && totalDuration > 0 && !sourceBusy}
                duration={totalDuration}
                width={exportSize.width}
                height={exportSize.height}
                layerCount={layers.length + overlays.length}
                clipCount={clips.length}
                textLayers={layers}
                resolution={resolution}
                fps={fps}
                onFps={setFps}
                format={exportFormat}
                onFormat={setExportFormat}
                codec={exportCodec}
                onCodec={setExportCodec}
                gifOptions={gifOptions}
                onGifOptions={setGifOptions}
                fileName={exportName}
                onFileName={setExportName}
                onCaptureCover={() => void handleCaptureCover()}
                onResolution={setResolution}
                quality={quality}
                onQuality={setQuality}
                state={exportState}
                onExport={() => void handleExport()}
                onCancel={handleCancel}
                onAddVideo={() => {
                  setExportOpen(false);
                  quickUploadInputRef.current?.click();
                }}
              />
            </div>
          </div>
        </div>
      )}

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {shortcutToast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-[62px] z-40 -translate-x-1/2 rounded-full border border-line-strong bg-surface/95 px-3 py-1 font-mono text-[11px] font-semibold text-ink shadow-lg backdrop-blur-md"
        >
          {shortcutToast}
        </div>
      )}

      <OnboardingTutorial />
    </div>
  );
}
