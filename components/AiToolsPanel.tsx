"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  analyzePeakHighlights,
  analyzeSceneChanges,
  analyzeSilenceRemoval,
  buildClipsFromSegments,
  type AutoClipRule,
  type AutoClipSegment,
} from "@/lib/auto-clip";
import { clamp, formatTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import {
  buildFollowZoomKeyframes,
  buildPinnedLayerKeyframes,
  buildReframeKeyframes,
  removeImageBackground,
  scanVideoForFaces,
  warmVideoSegmenter,
  type FaceTrackSample,
} from "@/lib/vision-client";
import {
  DEFAULT_BG_REMOVAL,
  type BgRemovalConfig,
  type BgRemovalEngine,
  type BgRemovalMode,
  type Clip,
  type ImageOverlay,
  type TextLayer,
  type TimelineItem,
} from "@/lib/types";
import { Eraser, RotateCcw, ScanFace, Scissors } from "lucide-react";
import { SpinnerIcon } from "./icons";
import { EmptyHint, Panel, Segmented, SliderField } from "./ui";

export type AiToolSubTab = "bg" | "face" | "clip";

const COLOR_SWATCHES = ["#10b981", "#ffffff", "#09090b", "#2563eb", "#facc15", "#ef4444"];
const KEY_COLOR_SWATCHES = ["#00b140", "#22c55e", "#0047bb", "#2563eb", "#ff00ff", "#ffffff", "#000000"];

type Props = {
  subTab: AiToolSubTab;
  onSubTabChange: (tab: AiToolSubTab) => void;
  clips: Clip[];
  timeline: TimelineItem[];
  layers: TextLayer[];
  overlays: ImageOverlay[];
  selectedClipKey: string | null;
  selectedOverlayId: string | null;
  onSeek?: (time: number) => void;
  onClipPatch: (
    key: string,
    patch: Partial<Pick<Clip, "bgRemoval" | "transformKeyframes" | "zoom">>,
  ) => void;
  onReplaceClipWithSegments: (clipKey: string, nextClips: Clip[]) => void;
  onOverlayChange: (id: string, patch: Partial<ImageOverlay>) => void;
  onLayerChange: (id: string, patch: Partial<TextLayer>) => void;
};

export default function AiToolsPanel({
  subTab,
  onSubTabChange,
  clips,
  timeline,
  layers,
  overlays,
  selectedClipKey,
  selectedOverlayId,
  onSeek,
  onClipPatch,
  onReplaceClipWithSegments,
  onOverlayChange,
  onLayerChange,
}: Props) {
  const { lang } = useI18n();
  const isId = lang === "id";

  const videoClips = useMemo(
    () => clips.filter((c) => c.asset?.kind === "video" && !c.nestedId),
    [clips],
  );
  const visualClips = useMemo(() => clips.filter((c) => !c.nestedId), [clips]);

  // --- Shared target selection ---
  const [targetClipKey, setTargetClipKey] = useState<string>(
    () => selectedClipKey ?? videoClips[0]?.key ?? visualClips[0]?.key ?? "",
  );
  const [bgTargetKind, setBgTargetKind] = useState<"clip" | "overlay">(
    () => (selectedOverlayId ? "overlay" : "clip"),
  );
  const [targetOverlayId, setTargetOverlayId] = useState<string>(
    () => selectedOverlayId ?? overlays[0]?.id ?? "",
  );

  useEffect(() => {
    if (selectedClipKey && clips.some((c) => c.key === selectedClipKey)) {
      setTargetClipKey(selectedClipKey);
    } else if (!clips.some((c) => c.key === targetClipKey)) {
      setTargetClipKey(videoClips[0]?.key ?? visualClips[0]?.key ?? "");
    }
  }, [clips, selectedClipKey, targetClipKey, videoClips, visualClips]);

  useEffect(() => {
    if (selectedOverlayId && overlays.some((o) => o.id === selectedOverlayId)) {
      setTargetOverlayId(selectedOverlayId);
      if (subTab === "bg") setBgTargetKind("overlay");
    } else if (!overlays.some((o) => o.id === targetOverlayId)) {
      setTargetOverlayId(overlays[0]?.id ?? "");
    }
  }, [overlays, selectedOverlayId, subTab, targetOverlayId]);

  const activeClip = useMemo(
    () => clips.find((c) => c.key === targetClipKey) ?? visualClips[0] ?? null,
    [clips, targetClipKey, visualClips],
  );
  const activeVideoClip = useMemo(
    () =>
      videoClips.find((c) => c.key === targetClipKey) ??
      videoClips[0] ??
      null,
    [targetClipKey, videoClips],
  );
  const activeOverlay = useMemo(
    () => overlays.find((o) => o.id === targetOverlayId) ?? overlays[0] ?? null,
    [overlays, targetOverlayId],
  );

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const flashNotice = useCallback((msg: string) => {
    setNotice(msg);
    setErrorMsg(null);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice(null);
    }, 2600);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    },
    [],
  );

  // --- Background Removal state ---
  const [imgBgBusy, setImgBgBusy] = useState(false);
  const [imgBgCfg, setImgBgCfg] = useState<Omit<BgRemovalConfig, "enabled">>({
    engine: DEFAULT_BG_REMOVAL.engine ?? "chroma",
    mode: "transparent",
    color: DEFAULT_BG_REMOVAL.color,
    keyColor: DEFAULT_BG_REMOVAL.keyColor ?? "#00b140",
    spill: DEFAULT_BG_REMOVAL.spill ?? 0.45,
    lumaTarget: DEFAULT_BG_REMOVAL.lumaTarget ?? "dark",
    blur: DEFAULT_BG_REMOVAL.blur,
    threshold: DEFAULT_BG_REMOVAL.threshold,
    feather: DEFAULT_BG_REMOVAL.feather,
    invert: false,
  });

  const activeBgCfg: BgRemovalConfig =
    bgTargetKind === "clip"
      ? activeClip?.bgRemoval ?? DEFAULT_BG_REMOVAL
      : { enabled: false, ...imgBgCfg };
  const activeEngine: BgRemovalEngine = activeBgCfg.engine ?? "ai";

  const patchBgCfg = useCallback(
    (patch: Partial<BgRemovalConfig>) => {
      if (bgTargetKind === "clip" && activeClip) {
        const next: BgRemovalConfig = {
          ...(activeClip.bgRemoval ?? DEFAULT_BG_REMOVAL),
          ...patch,
        };
        if (next.enabled && (next.engine ?? "ai") === "ai") warmVideoSegmenter();
        onClipPatch(activeClip.key, { bgRemoval: next });
      } else {
        setImgBgCfg((prev) => ({ ...prev, ...patch }));
      }
    },
    [activeClip, bgTargetKind, onClipPatch],
  );

  const handleApplyImageCutout = useCallback(async () => {
    if (!activeOverlay) return;
    setImgBgBusy(true);
    setErrorMsg(null);
    try {
      const sourceUrl = activeOverlay.originalSrc ?? activeOverlay.src;
      const cutoutUrl = await removeImageBackground(sourceUrl, imgBgCfg);
      onOverlayChange(activeOverlay.id, {
        originalSrc: activeOverlay.originalSrc ?? activeOverlay.src,
        src: cutoutUrl,
      });
      flashNotice(
        isId ? "Latar belakang gambar berhasil dihapus." : "Image background removed.",
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isId
            ? "Gagal menghapus latar gambar."
            : "Failed to remove image background.",
      );
    } finally {
      setImgBgBusy(false);
    }
  }, [activeOverlay, flashNotice, imgBgCfg, isId, onOverlayChange]);

  const handleRevertOverlay = useCallback(() => {
    if (!activeOverlay?.originalSrc) return;
    onOverlayChange(activeOverlay.id, {
      src: activeOverlay.originalSrc,
      originalSrc: undefined,
    });
    flashNotice(isId ? "Gambar asli dipulihkan." : "Restored original image.");
  }, [activeOverlay, flashNotice, isId, onOverlayChange]);

  // --- Face Tracking state ---
  const [sampleFps, setSampleFps] = useState<4 | 8 | 12>(8);
  const [smoothing, setSmoothing] = useState<number>(0.65);
  const [followZoom, setFollowZoom] = useState<number>(1.35);
  const [pinTarget, setPinTarget] = useState<string>("");
  const [pinPlacement, setPinPlacement] = useState<"above" | "center" | "below">("above");
  const [faceScanning, setFaceScanning] = useState(false);
  const [faceProgress, setFaceProgress] = useState<{ done: number; total: number; detected: number }>({
    done: 0,
    total: 0,
    detected: 0,
  });
  const [faceSamples, setFaceSamples] = useState<FaceTrackSample[]>([]);
  const faceAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (pinTarget) return;
    if (layers.length) setPinTarget(`text:${layers[0].id}`);
    else if (overlays.length) setPinTarget(`overlay:${overlays[0].id}`);
  }, [layers, overlays, pinTarget]);

  const handleScanFace = useCallback(async () => {
    if (!activeVideoClip) return;
    faceAbortRef.current?.abort();
    const ctrl = new AbortController();
    faceAbortRef.current = ctrl;
    setFaceScanning(true);
    setErrorMsg(null);
    setFaceSamples([]);
    setFaceProgress({ done: 0, total: 0, detected: 0 });
    try {
      const samples = await scanVideoForFaces(
        activeVideoClip,
        { sampleFps, smoothing },
        (done, total, detected) => setFaceProgress({ done, total, detected }),
        ctrl.signal,
      );
      if (!samples.length) {
        setErrorMsg(
          isId
            ? "Tidak ada wajah yang terdeteksi pada klip ini. Coba klip dengan pencahayaan lebih jelas."
            : "No faces detected in this clip. Try a clip with clearer frontal lighting.",
        );
      } else {
        setFaceSamples(samples);
        flashNotice(
          isId
            ? `${samples.length} titik wajah berhasil dilacak.`
            : `Tracked ${samples.length} face samples.`,
        );
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : isId
              ? "Gagal menjalankan deteksi wajah."
              : "Failed to run face detection.",
        );
      }
    } finally {
      setFaceScanning(false);
    }
  }, [activeVideoClip, flashNotice, isId, sampleFps, smoothing]);

  const handleApplyReframe = useCallback(() => {
    if (!activeVideoClip || !faceSamples.length) return;
    const kfs = buildReframeKeyframes(faceSamples, 1.25);
    onClipPatch(activeVideoClip.key, { transformKeyframes: kfs, zoom: 1.25 });
    flashNotice(
      isId
        ? `Auto-reframe diterapkan (${kfs.length} keyframe).`
        : `Applied auto-reframe (${kfs.length} keyframes).`,
    );
  }, [activeVideoClip, faceSamples, flashNotice, isId, onClipPatch]);

  const handleApplyFollowZoom = useCallback(() => {
    if (!activeVideoClip || !faceSamples.length) return;
    const kfs = buildFollowZoomKeyframes(faceSamples, followZoom);
    onClipPatch(activeVideoClip.key, { transformKeyframes: kfs, zoom: followZoom });
    flashNotice(
      isId
        ? `Follow keyframes diterapkan (${kfs.length} keyframe).`
        : `Applied follow keyframes (${kfs.length} keyframes).`,
    );
  }, [activeVideoClip, faceSamples, flashNotice, followZoom, isId, onClipPatch]);

  const handlePinLayerToFace = useCallback(() => {
    if (!activeVideoClip || !faceSamples.length || !pinTarget) return;
    const clipItem = timeline.find((t) => t.clip.key === activeVideoClip.key);
    const clipOffset = clipItem?.offset ?? 0;

    if (pinTarget.startsWith("text:")) {
      const id = pinTarget.slice(5);
      const layer = layers.find((l) => l.id === id);
      if (!layer) return;
      const kfs = buildPinnedLayerKeyframes(faceSamples, clipOffset, pinPlacement, 1, layer.rotation ?? 0, 1);
      onLayerChange(id, { keyframes: kfs });
      flashNotice(
        isId
          ? `Layer teks "${layer.text.slice(0, 18)}" disematkan ke wajah.`
          : `Pinned text "${layer.text.slice(0, 18)}" to face.`,
      );
    } else if (pinTarget.startsWith("overlay:")) {
      const id = pinTarget.slice(8);
      const ov = overlays.find((o) => o.id === id);
      if (!ov) return;
      const kfs = buildPinnedLayerKeyframes(
        faceSamples,
        clipOffset,
        pinPlacement,
        ov.scale,
        ov.rotation,
        ov.opacity,
      );
      onOverlayChange(id, { keyframes: kfs });
      flashNotice(
        isId ? `Overlay "${ov.name.slice(0, 18)}" disematkan ke wajah.` : `Pinned overlay to face.`,
      );
    }
  }, [
    activeVideoClip,
    faceSamples,
    flashNotice,
    isId,
    layers,
    onLayerChange,
    onOverlayChange,
    overlays,
    pinPlacement,
    pinTarget,
    timeline,
  ]);

  // --- Auto Clip state ---
  const [clipRule, setClipRule] = useState<AutoClipRule>("scenes");
  const [sceneSensitivity, setSceneSensitivity] = useState<number>(0.55);
  const [sceneMinLen, setSceneMinLen] = useState<number>(1.2);
  const [silenceDb, setSilenceDb] = useState<number>(-34);
  const [silenceMinPause, setSilenceMinPause] = useState<number>(0.5);
  const [silencePadding, setSilencePadding] = useState<number>(0.12);
  const [highlightCount, setHighlightCount] = useState<number>(3);
  const [highlightDur, setHighlightDur] = useState<number>(8);
  const [clipBusy, setClipBusy] = useState(false);
  const [clipProgress, setClipProgress] = useState(0);
  const [detectedSegments, setDetectedSegments] = useState<AutoClipSegment[]>([]);
  const clipAbortRef = useRef<AbortController | null>(null);

  const handleAnalyzeAutoClip = useCallback(async () => {
    if (!activeVideoClip) return;
    clipAbortRef.current?.abort();
    const ctrl = new AbortController();
    clipAbortRef.current = ctrl;
    setClipBusy(true);
    setErrorMsg(null);
    setClipProgress(0);
    setDetectedSegments([]);

    try {
      let result: AutoClipSegment[] = [];
      if (clipRule === "scenes") {
        result = await analyzeSceneChanges(
          activeVideoClip,
          { sensitivity: sceneSensitivity, minClipDuration: sceneMinLen },
          setClipProgress,
          ctrl.signal,
        );
      } else if (clipRule === "silence") {
        result = await analyzeSilenceRemoval(
          activeVideoClip,
          { thresholdDb: silenceDb, minPauseSec: silenceMinPause, paddingSec: silencePadding },
          setClipProgress,
          ctrl.signal,
        );
      } else {
        result = await analyzePeakHighlights(
          activeVideoClip,
          { count: highlightCount, segmentDuration: highlightDur },
          setClipProgress,
          ctrl.signal,
        );
      }
      setDetectedSegments(result);
      flashNotice(
        isId
          ? `${result.length} segmen terdeteksi.`
          : `Detected ${result.length} segments.`,
      );
    } catch (err) {
      const e = err as Error;
      if (e?.name === "AbortError") return;
      if (e?.message === "NO_AUDIO") {
        setErrorMsg(
          isId
            ? "Klip ini tidak memiliki trek audio. Coba aturan Scenes."
            : "This clip has no audio track. Try the Scenes rule instead.",
        );
      } else if (e?.message === "EMPTY_AUDIO") {
        setErrorMsg(
          isId
            ? "Semua audio di bawah batas dB. Turunkan nilai Threshold dB."
            : "All audio fell below the threshold. Lower the dB threshold.",
        );
      } else {
        setErrorMsg(e?.message || (isId ? "Gagal menganalisis klip." : "Failed to analyze clip."));
      }
    } finally {
      setClipBusy(false);
    }
  }, [
    activeVideoClip,
    clipRule,
    flashNotice,
    highlightCount,
    highlightDur,
    isId,
    sceneMinLen,
    sceneSensitivity,
    silenceDb,
    silenceMinPause,
    silencePadding,
  ]);

  const handleApplyAutoClip = useCallback(() => {
    if (!activeVideoClip) return;
    const nextClips = buildClipsFromSegments(activeVideoClip, detectedSegments);
    if (!nextClips.length) {
      setErrorMsg(
        isId ? "Pilih minimal satu segmen untuk dipertahankan." : "Keep at least one segment.",
      );
      return;
    }
    onReplaceClipWithSegments(activeVideoClip.key, nextClips);
    setDetectedSegments([]);
    flashNotice(
      isId
        ? `Klip dipotong menjadi ${nextClips.length} bagian di timeline.`
        : `Applied ${nextClips.length} clips to the timeline.`,
    );
  }, [activeVideoClip, detectedSegments, flashNotice, isId, onReplaceClipWithSegments]);

  const keptDuration = useMemo(
    () =>
      detectedSegments
        .filter((s) => s.keep)
        .reduce((acc, s) => acc + Math.max(0, s.end - s.start), 0),
    [detectedSegments],
  );

  // Clean up active abort controllers on unmount
  useEffect(
    () => () => {
      faceAbortRef.current?.abort();
      clipAbortRef.current?.abort();
    },
    [],
  );

  return (
    <Panel flat title={isId ? "AI Tools (Lokal)" : "AI Tools"}>
      <div className="space-y-3">
        {/* Sub-tab switch */}
        <Segmented<AiToolSubTab>
          value={subTab}
          onChange={(next) => {
            setErrorMsg(null);
            onSubTabChange(next);
          }}
          options={[
            { value: "bg", label: isId ? "Hapus BG" : "BG Remove" },
            { value: "face", label: isId ? "Wajah" : "Face Track" },
            { value: "clip", label: isId ? "Auto Clip" : "Auto Clip" },
          ]}
        />

        {notice && <p className="text-[11px] font-medium text-accent">{notice}</p>}
        {errorMsg && (
          <p className="rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-2 text-[11px] leading-snug text-red-700 dark:text-red-300">
            {errorMsg}
          </p>
        )}

        {/* ================== BACKGROUND REMOVAL ================== */}
        {subTab === "bg" && (
          <div className="space-y-3">
            <Segmented<"clip" | "overlay">
              value={bgTargetKind}
              onChange={(val) => {
                setErrorMsg(null);
                setBgTargetKind(val);
              }}
              options={[
                { value: "clip", label: isId ? "Klip Video/Gambar" : "Timeline Clip" },
                { value: "overlay", label: isId ? "Overlay / Stiker" : "Image Overlay" },
              ]}
            />

            {bgTargetKind === "clip" ? (
              activeClip ? (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="block text-[10.5px] font-medium text-muted">
                      {isId ? "Target klip" : "Target clip"}
                    </label>
                    <select
                      value={activeClip.key}
                      onChange={(e) => setTargetClipKey(e.target.value)}
                      className="input h-8 w-full py-0 text-[11.5px]"
                    >
                      {visualClips.map((c, idx) => (
                        <option key={c.key} value={c.key}>
                          {idx + 1}. {c.asset.name.slice(0, 28)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-line bg-paper/55 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-semibold text-ink">
                        {isId ? "Hapus latar live" : "Live BG removal"}
                      </p>
                      <p className="text-[10px] text-muted">
                        {isId
                          ? "Berlaku di preview & export"
                          : "Runs in preview & export"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => patchBgCfg({ enabled: !activeBgCfg.enabled })}
                      className={`btn h-7 px-3 py-0 text-[11px] shrink-0 ${
                        activeBgCfg.enabled ? "btn-primary" : ""
                      }`}
                    >
                      {activeBgCfg.enabled
                        ? isId
                          ? "Aktif"
                          : "On"
                        : isId
                          ? "Aktifkan"
                          : "Enable"}
                    </button>
                  </div>
                </div>
              ) : (
                <EmptyHint>
                  {isId
                    ? "Tambahkan video atau gambar ke timeline terlebih dahulu."
                    : "Add a video or image clip to the timeline first."}
                </EmptyHint>
              )
            ) : activeOverlay ? (
              <div className="space-y-1">
                <label className="block text-[10.5px] font-medium text-muted">
                  {isId ? "Target gambar/overlay" : "Target image overlay"}
                </label>
                <select
                  value={activeOverlay.id}
                  onChange={(e) => setTargetOverlayId(e.target.value)}
                  className="input h-8 w-full py-0 text-[11.5px]"
                >
                  {overlays.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name.slice(0, 32)}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <EmptyHint>
                {isId
                  ? "Tambahkan gambar atau stiker dari tab Stickers terlebih dahulu."
                  : "Upload an image overlay in the Stickers tab first."}
              </EmptyHint>
            )}

            {/* Shared Engine, Mode & Refinement controls */}
            {((bgTargetKind === "clip" && activeClip) || (bgTargetKind === "overlay" && activeOverlay)) && (
              <div className="space-y-3 border-t border-line pt-3">
                <div className="space-y-1">
                  <span className="block text-[10.5px] font-medium text-muted">
                    {isId ? "Metode hapus latar" : "Removal method"}
                  </span>
                  <Segmented<BgRemovalEngine>
                    value={activeEngine}
                    onChange={(engine) => patchBgCfg({ engine })}
                    options={[
                      { value: "chroma", label: isId ? "Chroma" : "Chroma", title: isId ? "Green/blue screen — tanpa AI" : "Color screen — no AI" },
                      { value: "luma", label: isId ? "Luma" : "Luma", title: isId ? "Latar hitam/putih — tanpa AI" : "Black/white key — no AI" },
                      { value: "ai", label: isId ? "AI Selfie" : "AI Selfie", title: isId ? "Deteksi orang otomatis (MediaPipe)" : "Auto person cutout (MediaPipe)" },
                    ]}
                  />
                </div>

                {activeEngine === "chroma" && (
                  <div className="space-y-2 rounded-lg border border-line bg-paper/45 p-2.5">
                    <span className="block text-[10.5px] font-medium text-muted">
                      {isId ? "Warna latar yang dihapus (tanpa AI)" : "Key color to remove (no AI)"}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {KEY_COLOR_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => patchBgCfg({ keyColor: hex })}
                          aria-label={hex}
                          className={`h-6 w-6 rounded-md border transition cursor-pointer ${
                            (activeBgCfg.keyColor || "#00b140").toLowerCase() === hex.toLowerCase()
                              ? "border-accent ring-2 ring-accent/40"
                              : "border-line"
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                      <input
                        type="color"
                        value={activeBgCfg.keyColor || "#00b140"}
                        onChange={(e) => patchBgCfg({ keyColor: e.target.value })}
                        className="h-6 w-8 cursor-pointer rounded border border-line bg-transparent p-0"
                      />
                    </div>
                    <SliderField
                      label={isId ? "Kurangi pantulan warna" : "Spill suppression"}
                      value={activeBgCfg.spill ?? 0.45}
                      min={0}
                      max={1}
                      step={0.05}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(spill) => patchBgCfg({ spill })}
                    />
                  </div>
                )}

                {activeEngine === "luma" && (
                  <div className="space-y-1.5 rounded-lg border border-line bg-paper/45 p-2.5">
                    <span className="block text-[10.5px] font-medium text-muted">
                      {isId ? "Target kecerahan latar (tanpa AI)" : "Luminance target (no AI)"}
                    </span>
                    <Segmented<"dark" | "bright">
                      value={activeBgCfg.lumaTarget ?? "dark"}
                      onChange={(lumaTarget) => patchBgCfg({ lumaTarget })}
                      options={[
                        { value: "dark", label: isId ? "Gelap / Hitam" : "Dark / Black" },
                        { value: "bright", label: isId ? "Terang / Putih" : "Bright / White" },
                      ]}
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <span className="block text-[10.5px] font-medium text-muted">
                    {isId ? "Mode latar belakang" : "Background replacement"}
                  </span>
                  <Segmented<BgRemovalMode>
                    value={activeBgCfg.mode}
                    onChange={(mode) => patchBgCfg({ mode })}
                    options={[
                      { value: "transparent", label: isId ? "Transparan" : "Cutout" },
                      { value: "color", label: isId ? "Warna" : "Color" },
                      { value: "blur", label: "Blur" },
                    ]}
                  />
                </div>

                {activeBgCfg.mode === "color" && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => patchBgCfg({ color: hex })}
                        aria-label={hex}
                        className={`h-6 w-6 rounded-md border transition cursor-pointer ${
                          activeBgCfg.color.toLowerCase() === hex.toLowerCase()
                            ? "border-accent ring-2 ring-accent/40"
                            : "border-line"
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                    <input
                      type="color"
                      value={activeBgCfg.color}
                      onChange={(e) => patchBgCfg({ color: e.target.value })}
                      className="h-6 w-8 cursor-pointer rounded border border-line bg-transparent p-0"
                    />
                  </div>
                )}

                {activeBgCfg.mode === "blur" && (
                  <SliderField
                    label={isId ? "Kekuatan blur" : "Blur strength"}
                    value={activeBgCfg.blur}
                    min={4}
                    max={40}
                    step={1}
                    format={(v) => `${Math.round(v)} px`}
                    onChange={(blur) => patchBgCfg({ blur })}
                  />
                )}

                <SliderField
                  label={isId ? "Sensitivitas mask" : "Sensitivity"}
                  value={activeBgCfg.threshold}
                  min={0.15}
                  max={0.85}
                  step={0.02}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(threshold) => patchBgCfg({ threshold })}
                />

                <SliderField
                  label={isId ? "Kelembutan tepi" : "Edge softness"}
                  value={activeBgCfg.feather}
                  min={0.02}
                  max={0.4}
                  step={0.02}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(feather) => patchBgCfg({ feather })}
                />

                <label className="flex items-center gap-2 text-[11px] text-muted cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(activeBgCfg.invert)}
                    onChange={(e) => patchBgCfg({ invert: e.target.checked })}
                    className="accent-accent"
                  />
                  <span>{isId ? "Balik mask (simpan latar)" : "Invert mask (keep background)"}</span>
                </label>

                {bgTargetKind === "overlay" && activeOverlay && (
                  <div className="space-y-1.5 pt-1">
                    <button
                      type="button"
                      disabled={imgBgBusy}
                      onClick={() => void handleApplyImageCutout()}
                      className="btn btn-primary h-8 w-full justify-center py-0 text-[11.5px]"
                    >
                      {imgBgBusy ? (
                        <SpinnerIcon className="h-3.5 w-3.5" />
                      ) : (
                        <Eraser className="h-3.5 w-3.5" />
                      )}
                      {imgBgBusy
                        ? isId
                          ? "Memproses cutout..."
                          : "Removing background..."
                        : isId
                          ? "Hapus background gambar"
                          : "Remove image background"}
                    </button>
                    {activeOverlay.originalSrc && (
                      <button
                        type="button"
                        onClick={handleRevertOverlay}
                        className="btn h-8 w-full justify-center py-0 text-[11px]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {isId ? "Kembalikan gambar asli" : "Revert to original"}
                      </button>
                    )}
                  </div>
                )}

                <p className="text-[10.5px] leading-snug text-muted">
                  {activeEngine === "ai"
                    ? isId
                      ? "Mode AI Selfie mengunduh model MediaPipe sekali dan diproses lokal di browser tanpa API key."
                      : "AI Selfie runs MediaPipe locally in your browser with no API key."
                    : isId
                      ? "Berjalan 100% tanpa AI & tanpa download model — instan di browser dengan hitungan piksel murni."
                      : "Runs 100% without AI or model downloads — instant pure pixel keying in your browser."}
                </p>
              </div>
            )}
          </div>
        )}

        {/* ================== FACE TRACKING ================== */}
        {subTab === "face" && (
          <div className="space-y-3">
            {activeVideoClip ? (
              <>
                <div className="space-y-1">
                  <label className="block text-[10.5px] font-medium text-muted">
                    {isId ? "Klip video" : "Video clip"}
                  </label>
                  <select
                    value={activeVideoClip.key}
                    disabled={faceScanning}
                    onChange={(e) => {
                      setTargetClipKey(e.target.value);
                      setFaceSamples([]);
                    }}
                    className="input h-8 w-full py-0 text-[11.5px]"
                  >
                    {videoClips.map((c, idx) => (
                      <option key={c.key} value={c.key}>
                        {idx + 1}. {c.asset.name.slice(0, 28)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <span className="block text-[10.5px] font-medium text-muted">
                    {isId ? "Kecepatan scan" : "Sample rate"}
                  </span>
                  <Segmented<"4" | "8" | "12">
                    value={String(sampleFps) as "4" | "8" | "12"}
                    onChange={(val) => !faceScanning && setSampleFps(Number(val) as 4 | 8 | 12)}
                    options={[
                      { value: "4", label: "4 fps" },
                      { value: "8", label: "8 fps" },
                      { value: "12", label: "12 fps" },
                    ]}
                  />
                </div>

                <SliderField
                  label={isId ? "Haluskan gerak" : "Smoothing"}
                  value={smoothing}
                  min={0}
                  max={0.95}
                  step={0.05}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={setSmoothing}
                />

                {faceScanning ? (
                  <div className="space-y-2 rounded-lg border border-line bg-paper/60 p-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1.5 font-medium text-ink">
                        <SpinnerIcon className="h-3.5 w-3.5 text-accent" />
                        {isId ? "Melacak wajah..." : "Scanning faces..."}
                      </span>
                      <span className="font-mono text-[10.5px] tabular-nums text-muted">
                        {faceProgress.done}/{faceProgress.total || "?"}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-line">
                      <div
                        className="h-full rounded-full bg-accent transition-[width] duration-150"
                        style={{
                          width: `${
                            faceProgress.total
                              ? Math.max(4, (faceProgress.done / faceProgress.total) * 100)
                              : 15
                          }%`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-muted">
                      <span className="font-mono tabular-nums">
                        {faceProgress.detected} {isId ? "wajah terdeteksi" : "detected"}
                      </span>
                      <button
                        type="button"
                        onClick={() => faceAbortRef.current?.abort()}
                        className="font-medium hover:text-ink hover:underline cursor-pointer"
                      >
                        {isId ? "Batal" : "Cancel"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleScanFace()}
                    className="btn btn-primary h-8 w-full justify-center py-0 text-[11.5px]"
                  >
                    <ScanFace className="h-3.5 w-3.5" />
                    {faceSamples.length
                      ? isId
                        ? "Scan ulang wajah"
                        : "Rescan face"
                      : isId
                        ? "Scan & lacak wajah"
                        : "Scan face"}
                  </button>
                )}

                {faceSamples.length > 0 && (
                  <div className="space-y-3 border-t border-line pt-3">
                    {/* Compact mini path preview */}
                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between text-[10.5px] text-muted">
                        <span>{isId ? "Jalur gerak wajah" : "Tracked face path"}</span>
                        <span className="font-mono tabular-nums">
                          {faceSamples.length} {isId ? "titik" : "pts"}
                        </span>
                      </div>
                      <svg
                        viewBox="0 0 100 56"
                        className="h-14 w-full rounded-lg border border-line bg-surface/60"
                      >
                        <line x1="50" y1="0" x2="50" y2="56" stroke="currentColor" className="text-line" strokeDasharray="2 2" />
                        <line x1="0" y1="28" x2="100" y2="28" stroke="currentColor" className="text-line" strokeDasharray="2 2" />
                        <polyline
                          fill="none"
                          stroke="var(--accent)"
                          strokeWidth="1.8"
                          points={faceSamples
                            .map((s) => `${(s.x * 100).toFixed(1)},${(s.y * 56).toFixed(1)}`)
                            .join(" ")}
                        />
                        {faceSamples.slice(0, 1).map((s) => (
                          <circle key="start" cx={s.x * 100} cy={s.y * 56} r="2.5" fill="var(--accent)" />
                        ))}
                      </svg>
                    </div>

                    {/* 1. Auto-Reframe */}
                    <button
                      type="button"
                      onClick={handleApplyReframe}
                      className="btn h-8 w-full justify-center py-0 text-[11px]"
                    >
                      {isId ? "1. Auto-reframe klip (pusatkan wajah)" : "1. Auto-reframe clip (keep face centered)"}
                    </button>

                    {/* 2. Follow zoom keyframes */}
                    <div className="space-y-1.5 rounded-lg border border-line bg-paper/45 p-2.5">
                      <SliderField
                        label={isId ? "Zoom follow" : "Follow zoom"}
                        value={followZoom}
                        min={1.15}
                        max={2.4}
                        step={0.05}
                        format={(v) => `${v.toFixed(2)}×`}
                        onChange={setFollowZoom}
                      />
                      <button
                        type="button"
                        onClick={handleApplyFollowZoom}
                        className="btn h-7 w-full justify-center py-0 text-[11px]"
                      >
                        {isId ? "2. Terapkan keyframe follow" : "2. Apply follow keyframes"}
                      </button>
                    </div>

                    {/* 3. Pin text or sticker */}
                    <div className="space-y-2 rounded-lg border border-line bg-paper/45 p-2.5">
                      <span className="block text-[10.5px] font-medium text-muted">
                        {isId ? "3. Sematkan teks / stiker ke wajah" : "3. Pin text / sticker to face"}
                      </span>
                      {layers.length > 0 || overlays.length > 0 ? (
                        <>
                          <select
                            value={pinTarget}
                            onChange={(e) => setPinTarget(e.target.value)}
                            className="input h-7 w-full py-0 text-[11px]"
                          >
                            {layers.map((l) => (
                              <option key={l.id} value={`text:${l.id}`}>
                                T: {l.text.slice(0, 26) || "Text"}
                              </option>
                            ))}
                            {overlays.map((o) => (
                              <option key={o.id} value={`overlay:${o.id}`}>
                                IMG: {o.name.slice(0, 24)}
                              </option>
                            ))}
                          </select>
                          <Segmented<"above" | "center" | "below">
                            value={pinPlacement}
                            onChange={setPinPlacement}
                            options={[
                              { value: "above", label: isId ? "Atas" : "Above" },
                              { value: "center", label: isId ? "Tengah" : "Center" },
                              { value: "below", label: isId ? "Bawah" : "Below" },
                            ]}
                          />
                          <button
                            type="button"
                            onClick={handlePinLayerToFace}
                            className="btn h-7 w-full justify-center py-0 text-[11px]"
                          >
                            {isId ? "Sematkan ke jalur wajah" : "Pin layer to face path"}
                          </button>
                        </>
                      ) : (
                        <p className="text-[10.5px] text-muted">
                          {isId
                            ? "Tambahkan layer teks atau stiker terlebih dahulu."
                            : "Add a text layer or image overlay first."}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <EmptyHint>
                {isId
                  ? "Tambahkan klip video terlebih dahulu untuk pelacakan wajah."
                  : "Add a video clip first to run face tracking."}
              </EmptyHint>
            )}
          </div>
        )}

        {/* ================== AUTO CLIPPING ================== */}
        {subTab === "clip" && (
          <div className="space-y-3">
            {activeVideoClip ? (
              <>
                <div className="space-y-1">
                  <label className="block text-[10.5px] font-medium text-muted">
                    {isId ? "Klip video" : "Video clip"}
                  </label>
                  <select
                    value={activeVideoClip.key}
                    disabled={clipBusy}
                    onChange={(e) => {
                      setTargetClipKey(e.target.value);
                      setDetectedSegments([]);
                    }}
                    className="input h-8 w-full py-0 text-[11.5px]"
                  >
                    {videoClips.map((c, idx) => (
                      <option key={c.key} value={c.key}>
                        {idx + 1}. {c.asset.name.slice(0, 28)}
                      </option>
                    ))}
                  </select>
                </div>

                <Segmented<AutoClipRule>
                  value={clipRule}
                  onChange={(r) => {
                    if (clipBusy) return;
                    setClipRule(r);
                    setDetectedSegments([]);
                    setErrorMsg(null);
                  }}
                  options={[
                    { value: "scenes", label: isId ? "Scene" : "Scenes" },
                    { value: "silence", label: isId ? "Jeda" : "Silence" },
                    { value: "highlights", label: isId ? "Sorotan" : "Highlights" },
                  ]}
                />

                {clipRule === "scenes" && (
                  <div className="space-y-2.5">
                    <SliderField
                      label={isId ? "Sensitivitas potong" : "Cut sensitivity"}
                      value={sceneSensitivity}
                      min={0.15}
                      max={0.95}
                      step={0.05}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={setSceneSensitivity}
                    />
                    <SliderField
                      label={isId ? "Durasi min klip" : "Min clip length"}
                      value={sceneMinLen}
                      min={0.5}
                      max={6}
                      step={0.25}
                      format={(v) => `${v.toFixed(1)}s`}
                      onChange={setSceneMinLen}
                    />
                  </div>
                )}

                {clipRule === "silence" && (
                  <div className="space-y-2.5">
                    <SliderField
                      label={isId ? "Batas senyap" : "Silence threshold"}
                      value={silenceDb}
                      min={-55}
                      max={-18}
                      step={1}
                      format={(v) => `${v} dB`}
                      onChange={setSilenceDb}
                    />
                    <SliderField
                      label={isId ? "Jeda minimum" : "Min pause"}
                      value={silenceMinPause}
                      min={0.2}
                      max={2}
                      step={0.1}
                      format={(v) => `${v.toFixed(1)}s`}
                      onChange={setSilenceMinPause}
                    />
                    <SliderField
                      label={isId ? "Padding ucapan" : "Keep padding"}
                      value={silencePadding}
                      min={0}
                      max={0.4}
                      step={0.02}
                      format={(v) => `${v.toFixed(2)}s`}
                      onChange={setSilencePadding}
                    />
                  </div>
                )}

                {clipRule === "highlights" && (
                  <div className="space-y-2.5">
                    <SliderField
                      label={isId ? "Jumlah klip" : "Target segments"}
                      value={highlightCount}
                      min={1}
                      max={8}
                      step={1}
                      format={(v) => `${Math.round(v)}`}
                      onChange={(v) => setHighlightCount(Math.round(v))}
                    />
                    <SliderField
                      label={isId ? "Durasi per klip" : "Clip duration"}
                      value={highlightDur}
                      min={3}
                      max={20}
                      step={1}
                      format={(v) => `${Math.round(v)}s`}
                      onChange={(v) => setHighlightDur(Math.round(v))}
                    />
                  </div>
                )}

                {clipBusy ? (
                  <div className="space-y-2 rounded-lg border border-line bg-paper/60 p-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1.5 font-medium text-ink">
                        <SpinnerIcon className="h-3.5 w-3.5 text-accent" />
                        {isId ? "Menganalisis klip..." : "Analyzing clip..."}
                      </span>
                      <span className="font-mono text-[10.5px] tabular-nums text-accent">
                        {Math.round(clipProgress * 100)}%
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-line">
                      <div
                        className="h-full rounded-full bg-accent transition-[width] duration-150"
                        style={{ width: `${Math.max(4, clipProgress * 100)}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => clipAbortRef.current?.abort()}
                      className="text-[10.5px] font-medium text-muted hover:text-ink hover:underline cursor-pointer"
                    >
                      {isId ? "Batal" : "Cancel"}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleAnalyzeAutoClip()}
                    className="btn btn-primary h-8 w-full justify-center py-0 text-[11.5px]"
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    {detectedSegments.length
                      ? isId
                        ? "Analisis ulang klip"
                        : "Re-analyze clip"
                      : isId
                        ? "Analisis otomatis"
                        : "Analyze clip"}
                  </button>
                )}

                {detectedSegments.length > 0 && (
                  <div className="space-y-2.5 border-t border-line pt-3">
                    <div className="flex items-baseline justify-between text-[10.5px] text-muted">
                      <span>
                        {detectedSegments.filter((s) => s.keep).length}/{detectedSegments.length}{" "}
                        {isId ? "segmen dipilih" : "kept"}
                      </span>
                      <span className="font-mono tabular-nums text-ink">
                        {formatTime(keptDuration, true)}
                      </span>
                    </div>

                    {/* Visual proportional strip */}
                    <div className="relative h-5 w-full overflow-hidden rounded-md border border-line bg-surface">
                      {detectedSegments.map((seg) => {
                        const span = Math.max(0.2, activeVideoClip.trimEnd - activeVideoClip.trimStart);
                        const left = clamp(((seg.start - activeVideoClip.trimStart) / span) * 100, 0, 100);
                        const width = clamp(((seg.end - seg.start) / span) * 100, 1, 100 - left);
                        return (
                          <button
                            key={seg.id}
                            type="button"
                            onClick={() =>
                              setDetectedSegments((prev) =>
                                prev.map((p) => (p.id === seg.id ? { ...p, keep: !p.keep } : p)),
                              )
                            }
                            title={`${formatTime(seg.start, true)} – ${formatTime(seg.end, true)}`}
                            className={`absolute top-0 bottom-0 border-r border-paper/60 transition cursor-pointer ${
                              seg.keep ? "bg-accent/80 hover:bg-accent" : "bg-line-strong/40 opacity-50"
                            }`}
                            style={{ left: `${left}%`, width: `${width}%` }}
                          />
                        );
                      })}
                    </div>

                    {/* Segment list */}
                    <div className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
                      {detectedSegments.map((seg, idx) => {
                        const clipItem = timeline.find((t) => t.clip.key === activeVideoClip.key);
                        const seekT = (clipItem?.offset ?? 0) + Math.max(0, seg.start - activeVideoClip.trimStart);
                        return (
                          <div
                            key={seg.id}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-[11px] transition ${
                              seg.keep
                                ? "border-line bg-paper/65 text-ink"
                                : "border-line/50 bg-surface/40 text-muted opacity-60"
                            }`}
                          >
                            <label className="flex min-w-0 items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={seg.keep}
                                onChange={(e) =>
                                  setDetectedSegments((prev) =>
                                    prev.map((p) =>
                                      p.id === seg.id ? { ...p, keep: e.target.checked } : p,
                                    ),
                                  )
                                }
                                className="accent-accent shrink-0"
                              />
                              <span className="truncate font-mono text-[10.5px] tabular-nums">
                                #{idx + 1} · {formatTime(seg.start, true)}–{formatTime(seg.end, true)}
                              </span>
                            </label>
                            <button
                              type="button"
                              onClick={() => onSeek?.(seekT)}
                              className="font-mono text-[10px] tabular-nums text-accent hover:underline cursor-pointer shrink-0"
                            >
                              {(seg.end - seg.start).toFixed(1)}s
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={handleApplyAutoClip}
                      className="btn btn-primary h-8 w-full justify-center py-0 text-[11.5px]"
                    >
                      {isId
                        ? `Terapkan ${detectedSegments.filter((s) => s.keep).length} potongan ke timeline`
                        : `Apply ${detectedSegments.filter((s) => s.keep).length} cuts to timeline`}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <EmptyHint>
                {isId
                  ? "Tambahkan klip video terlebih dahulu untuk Auto Clip."
                  : "Add a video clip first to run Auto Clip."}
              </EmptyHint>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
