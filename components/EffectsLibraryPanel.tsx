"use client";

import { useMemo, useState } from "react";
import {
  createDefaultEffect,
  EFFECT_CATALOG,
  MAX_KEYFRAMES_PER_TRACK,
  POSTERIZE_FPS_OPTIONS,
  sampleEffectAt,
  snapshotEffectKeyframe,
  sortEffectKeyframes,
  type AdjustmentLayer,
  type BezierCurve,
  type Clip,
  type EffectKeyframe,
  type FreeVideoClip,
  type ImageOverlay,
  type KeyframeEasing,
  type LayerEffect,
  type LayerEffectCategory,
  type LayerEffectType,
  type MotionBlurMode,
  type PosterizeFps,
  type RadialBlurMode,
  type TextLayer,
} from "@/lib/types";
import { clamp, formatTime, uid } from "@/lib/format";
import {
  ChevronLeft,
  ChevronRight,
  Diamond,
  Eye,
  EyeOff,
  Film,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ColorField, Panel, SliderField } from "./ui";
import { EasingSelectCompact } from "./EasingPicker";
import EasingGraphEditor from "./EasingGraphEditor";

export type EffectTargetKind = "clip" | "extraVideo" | "overlay" | "text" | "adjustment";

export function PosterizeFpsControl({
  value = 0,
  onChange,
  compact = false,
}: {
  value?: PosterizeFps;
  onChange: (fps: PosterizeFps) => void;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "space-y-1.5" : "space-y-2 rounded-lg border border-line bg-paper/45 p-2.5"}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted">
          <Film className="h-3 w-3 text-accent" />
          Frame Rate
        </span>
        <span className="font-mono text-[10px] font-semibold tabular-nums text-ink">
          {value > 0 ? `${value} fps` : "Normal"}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1 rounded-lg border border-line bg-surface p-0.5">
        {POSTERIZE_FPS_OPTIONS.map((opt) => {
          const active = (value ?? 0) === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              className={`focus-ring h-7 rounded-md text-[10px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                active
                  ? "bg-accent text-accent-ink shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              {opt.value === 0 ? "Normal" : `${opt.value}fps`}
            </button>
          );
        })}
      </div>
      {!compact && (
        <p className="text-[10.5px] leading-snug text-muted">
          Gaya stop-motion / posterize time per-layer (12 fps untuk nuansa animasi klasik).
        </p>
      )}
    </div>
  );
}

type Props = {
  targetKind: EffectTargetKind;
  targetLabel: string;
  selectedClip: Clip | null;
  selectedExtraVideo?: FreeVideoClip | null;
  selectedOverlay: ImageOverlay | null;
  selectedLayer: TextLayer | null;
  selectedAdjustment: AdjustmentLayer | null;
  hasAnyClip: boolean;
  hasAnyExtraVideo?: boolean;
  hasAnyOverlay: boolean;
  hasAnyLayer: boolean;
  hasAnyAdjustment: boolean;
  /** Playhead time in the active target's coordinate space (clip-local for clips, global for text/overlay/adj). */
  targetTime?: number;
  targetMinTime?: number;
  targetMaxTime?: number;
  onSeekTargetTime?: (t: number) => void;
  onSelectTargetKind: (kind: EffectTargetKind) => void;
  onUpdateEffects: (kind: EffectTargetKind, targetId: string, effects: LayerEffect[]) => void;
  onUpdatePosterizeFps: (kind: EffectTargetKind, targetId: string, fps: PosterizeFps) => void;
};

const CATEGORIES: { id: "all" | LayerEffectCategory; label: string }[] = [
  { id: "all", label: "Semua" },
  { id: "blur", label: "Blur" },
  { id: "glitch", label: "Glitch" },
  { id: "retro", label: "Retro" },
  { id: "color", label: "Color" },
  { id: "motion", label: "Motion" },
];

export default function EffectsLibraryPanel({
  targetKind,
  targetLabel,
  selectedClip,
  selectedExtraVideo,
  selectedOverlay,
  selectedLayer,
  selectedAdjustment,
  hasAnyClip,
  hasAnyExtraVideo = false,
  hasAnyOverlay,
  hasAnyLayer,
  hasAnyAdjustment,
  targetTime = 0,
  targetMinTime = 0,
  targetMaxTime = 10,
  onSeekTargetTime,
  onSelectTargetKind,
  onUpdateEffects,
  onUpdatePosterizeFps,
}: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<"all" | LayerEffectCategory>("all");

  const safeTargetTime =
    Math.round(clamp(targetTime, targetMinTime, Math.max(targetMinTime + 0.1, targetMaxTime)) * 100) / 100;
  const KF_TOL = 0.08;

  const activeTarget = useMemo((): {
    kind: EffectTargetKind;
    id: string;
    effects: LayerEffect[];
    posterizeFps: PosterizeFps;
  } | null => {
    if (targetKind === "clip" && selectedClip) {
      return {
        kind: "clip",
        id: selectedClip.key,
        effects: selectedClip.effects ?? [],
        posterizeFps: selectedClip.posterizeFps ?? 0,
      };
    }
    if (targetKind === "extraVideo" && selectedExtraVideo) {
      return {
        kind: "extraVideo",
        id: selectedExtraVideo.id,
        effects: selectedExtraVideo.effects ?? [],
        posterizeFps: selectedExtraVideo.posterizeFps ?? 0,
      };
    }
    if (targetKind === "overlay" && selectedOverlay) {
      return {
        kind: "overlay",
        id: selectedOverlay.id,
        effects: selectedOverlay.effects ?? [],
        posterizeFps: selectedOverlay.posterizeFps ?? 0,
      };
    }
    if (targetKind === "text" && selectedLayer) {
      return {
        kind: "text",
        id: selectedLayer.id,
        effects: selectedLayer.effects ?? [],
        posterizeFps: selectedLayer.posterizeFps ?? 0,
      };
    }
    if (targetKind === "adjustment" && selectedAdjustment) {
      return {
        kind: "adjustment",
        id: selectedAdjustment.id,
        effects: selectedAdjustment.effects ?? [],
        posterizeFps: selectedAdjustment.posterizeFps ?? 0,
      };
    }
    return null;
  }, [targetKind, selectedClip, selectedExtraVideo, selectedOverlay, selectedLayer, selectedAdjustment]);

  const filteredCatalog = useMemo(() => {
    const q = query.trim().toLowerCase();
    return EFFECT_CATALOG.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [query, category]);

  function addEffect(type: LayerEffectType) {
    if (!activeTarget) return;
    const existingIdx = activeTarget.effects.findIndex((fx) => fx.type === type);
    if (existingIdx >= 0) {
      const next = activeTarget.effects.map((fx, i) =>
        i === existingIdx ? { ...fx, enabled: true } : fx,
      );
      onUpdateEffects(activeTarget.kind, activeTarget.id, next);
      return;
    }
    const created = createDefaultEffect(type);
    onUpdateEffects(activeTarget.kind, activeTarget.id, [...activeTarget.effects, created]);
  }

  function updateEffect(fxId: string, patch: Partial<LayerEffect>) {
    if (!activeTarget) return;
    onUpdateEffects(
      activeTarget.kind,
      activeTarget.id,
      activeTarget.effects.map((fx) => (fx.id === fxId ? { ...fx, ...patch } : fx)),
    );
  }

  function updateEffectNumericParam(
    fx: LayerEffect,
    paramPatch: Partial<
      Pick<
        EffectKeyframe,
        "intensity" | "centerX" | "centerY" | "angle" | "trailLength" | "trailDecay" | "speed" | "levels"
      >
    >,
  ) {
    const sorted = sortEffectKeyframes(fx.keyframes);
    if (!sorted.length) {
      updateEffect(fx.id, paramPatch);
      return;
    }
    const existing = sorted.find((kf) => Math.abs(kf.time - safeTargetTime) <= KF_TOL);
    if (existing) {
      updateEffect(fx.id, {
        keyframes: sortEffectKeyframes(
          sorted.map((kf) => (kf.id === existing.id ? { ...kf, ...paramPatch } : kf)),
        ),
      });
      return;
    }
    if (sorted.length >= MAX_KEYFRAMES_PER_TRACK) return;
    const snap = snapshotEffectKeyframe(fx, uid("ekf"), safeTargetTime, "ease-in-out");
    updateEffect(fx.id, {
      keyframes: sortEffectKeyframes([...sorted, { ...snap, ...paramPatch }]),
    });
  }

  function toggleEffectKeyframe(fx: LayerEffect) {
    const sorted = sortEffectKeyframes(fx.keyframes);
    const existing = sorted.find((kf) => Math.abs(kf.time - safeTargetTime) <= KF_TOL);
    if (existing) {
      const next = sorted.filter((kf) => kf.id !== existing.id);
      updateEffect(fx.id, { keyframes: next.length ? next : undefined });
      return;
    }
    if (sorted.length >= MAX_KEYFRAMES_PER_TRACK) return;
    const snap = snapshotEffectKeyframe(fx, uid("ekf"), safeTargetTime, "ease-in-out");
    updateEffect(fx.id, { keyframes: sortEffectKeyframes([...sorted, snap]) });
  }

  function updateEffectKeyframeEasing(
    fx: LayerEffect,
    kfId: string,
    easing: KeyframeEasing,
    bezier?: BezierCurve,
  ) {
    const sorted = sortEffectKeyframes(fx.keyframes);
    updateEffect(fx.id, {
      keyframes: sorted.map((kf) => (kf.id === kfId ? { ...kf, easing, bezier } : kf)),
    });
  }

  function removeEffectKeyframe(fx: LayerEffect, kfId: string) {
    const next = sortEffectKeyframes(fx.keyframes).filter((kf) => kf.id !== kfId);
    updateEffect(fx.id, { keyframes: next.length ? next : undefined });
  }

  function removeEffect(fxId: string) {
    if (!activeTarget) return;
    onUpdateEffects(
      activeTarget.kind,
      activeTarget.id,
      activeTarget.effects.filter((fx) => fx.id !== fxId),
    );
  }

  function resetAllEffects() {
    if (!activeTarget) return;
    onUpdateEffects(activeTarget.kind, activeTarget.id, []);
    onUpdatePosterizeFps(activeTarget.kind, activeTarget.id, 0);
  }

  return (
    <Panel
      flat
      title="Video Effects"
      action={
        activeTarget && (activeTarget.effects.length > 0 || activeTarget.posterizeFps > 0) ? (
          <button
            type="button"
            onClick={resetAllEffects}
            className="focus-ring inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium text-muted transition hover:text-ink cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        {/* Target source switcher */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="label">Target Layer</span>
            <span className="truncate text-[10.5px] font-semibold text-accent">
              {targetLabel}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1 rounded-[10px] border border-line bg-paper p-0.5">
            {(
              [
                { id: "clip", label: "V1", available: hasAnyClip },
                { id: "extraVideo", label: "V2+", available: hasAnyExtraVideo },
                { id: "overlay", label: "IMG", available: hasAnyOverlay },
                { id: "text", label: "Teks", available: hasAnyLayer },
                { id: "adjustment", label: "Adj", available: hasAnyAdjustment },
              ] as { id: EffectTargetKind; label: string; available: boolean }[]
            ).map((opt) => {
              const active = targetKind === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={!opt.available}
                  onClick={() => onSelectTargetKind(opt.id)}
                  className={`focus-ring h-7 rounded-[7px] px-1 text-[10px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed ${
                    active
                      ? "bg-accent font-bold text-accent-ink shadow-sm"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Per-layer 12 FPS control */}
        {activeTarget ? (
          <PosterizeFpsControl
            value={activeTarget.posterizeFps}
            onChange={(fps) => onUpdatePosterizeFps(activeTarget.kind, activeTarget.id, fps)}
          />
        ) : (
          <div className="rounded-lg border border-dashed border-line bg-paper/40 px-3 py-3 text-center text-[11px] text-muted">
            Pilih klip video, gambar/stiker, teks, atau Adjustment Layer di timeline untuk menerapkan efek.
          </div>
        )}

        {/* Active effects stack */}
        {activeTarget && activeTarget.effects.length > 0 && (
          <div className="space-y-2 border-t border-line pt-3">
            <div className="flex items-center justify-between">
              <span className="label">Efek Aktif</span>
              <span className="font-mono text-[10px] tabular-nums text-muted">
                {activeTarget.effects.filter((fx) => fx.enabled).length}/{activeTarget.effects.length}
              </span>
            </div>
            <div className="space-y-2">
              {activeTarget.effects.map((fx) => {
                const meta = EFFECT_CATALOG.find((item) => item.type === fx.type);
                const sortedKfs = sortEffectKeyframes(fx.keyframes);
                const sampledFx = sampleEffectAt(fx, safeTargetTime);
                const activeKf =
                  sortedKfs.find((kf) => Math.abs(kf.time - safeTargetTime) <= KF_TOL) ?? null;
                const prevKf =
                  [...sortedKfs].reverse().find((kf) => kf.time < safeTargetTime - KF_TOL) ?? null;
                const nextKf =
                  sortedKfs.find((kf) => kf.time > safeTargetTime + KF_TOL) ?? null;

                return (
                  <div
                    key={fx.id}
                    className={`space-y-2 rounded-lg border p-2.5 transition ${
                      fx.enabled
                        ? "border-accent/40 bg-paper/70"
                        : "border-line bg-paper/30 opacity-60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[11.5px] font-semibold text-ink">
                        {meta?.label ?? fx.type}
                      </span>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => toggleEffectKeyframe(fx)}
                          title={activeKf ? "Hapus keyframe di posisi ini" : "Tambah keyframe efek"}
                          className={`focus-ring inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[9.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                            activeKf
                              ? "border-accent bg-accent text-accent-ink"
                              : "border-line bg-surface text-muted hover:text-ink"
                          }`}
                        >
                          <Diamond className="h-2.5 w-2.5 fill-current" />
                          {sortedKfs.length > 0 ? sortedKfs.length : "Key"}
                        </button>
                        <button
                          type="button"
                          onClick={() => updateEffect(fx.id, { enabled: !fx.enabled })}
                          aria-label={fx.enabled ? "Nonaktifkan efek" : "Aktifkan efek"}
                          className="focus-ring rounded p-1 text-muted hover:text-ink cursor-pointer"
                        >
                          {fx.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeEffect(fx.id)}
                          aria-label="Hapus efek"
                          className="focus-ring rounded p-1 text-muted hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <SliderField
                      label="Intensitas"
                      value={Math.round(sampledFx.intensity)}
                      min={0}
                      max={100}
                      step={1}
                      onChange={(intensity) => updateEffectNumericParam(fx, { intensity })}
                      suffix="%"
                    />

                    {fx.type === "motion-blur" && (
                      <div className="space-y-2 border-t border-line/70 pt-2">
                        <div className="grid grid-cols-2 gap-1 rounded-md border border-line bg-surface p-0.5">
                          {(
                            [
                              { id: "directional", label: "Directional" },
                              { id: "trail", label: "Frame Trail" },
                            ] as { id: MotionBlurMode; label: string }[]
                          ).map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => updateEffect(fx.id, { motionBlurMode: mode.id })}
                              className={`focus-ring h-6 rounded text-[10px] font-semibold transition cursor-pointer whitespace-nowrap ${
                                (fx.motionBlurMode ?? "directional") === mode.id
                                  ? "bg-accent text-accent-ink"
                                  : "text-muted hover:text-ink"
                              }`}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>
                        {(fx.motionBlurMode ?? "directional") === "directional" ? (
                          <SliderField
                            label="Sudut"
                            value={Math.round(sampledFx.angle ?? 0)}
                            min={0}
                            max={360}
                            step={1}
                            onChange={(angle) => updateEffectNumericParam(fx, { angle })}
                            suffix="°"
                          />
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            <SliderField
                              label="Trail Frame"
                              value={Math.round(sampledFx.trailLength ?? 4)}
                              min={2}
                              max={8}
                              step={1}
                              onChange={(trailLength) => updateEffectNumericParam(fx, { trailLength })}
                            />
                            <SliderField
                              label="Decay"
                              value={Math.round((sampledFx.trailDecay ?? 0.62) * 100)}
                              min={20}
                              max={90}
                              step={1}
                              onChange={(v) => updateEffectNumericParam(fx, { trailDecay: v / 100 })}
                              suffix="%"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {fx.type === "radial-blur" && (
                      <div className="space-y-2 border-t border-line/70 pt-2">
                        <div className="grid grid-cols-2 gap-1 rounded-md border border-line bg-surface p-0.5">
                          {(["zoom", "spin"] as RadialBlurMode[]).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => updateEffect(fx.id, { mode })}
                              className={`focus-ring h-6 rounded text-[10px] font-semibold uppercase tracking-wide transition cursor-pointer ${
                                (fx.mode ?? "zoom") === mode
                                  ? "bg-accent text-accent-ink"
                                  : "text-muted hover:text-ink"
                              }`}
                            >
                              {mode}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <SliderField
                            label="Pusat X"
                            value={Math.round((sampledFx.centerX ?? 0.5) * 100)}
                            min={0}
                            max={100}
                            step={1}
                            onChange={(v) => updateEffectNumericParam(fx, { centerX: v / 100 })}
                            suffix="%"
                          />
                          <SliderField
                            label="Pusat Y"
                            value={Math.round((sampledFx.centerY ?? 0.5) * 100)}
                            min={0}
                            max={100}
                            step={1}
                            onChange={(v) => updateEffectNumericParam(fx, { centerY: v / 100 })}
                            suffix="%"
                          />
                        </div>
                      </div>
                    )}

                    {fx.type === "duotone" && (
                      <div className="grid grid-cols-2 gap-2 border-t border-line/70 pt-2">
                        <ColorField
                          label="Shadow"
                          value={fx.colorA ?? "#1e1b4b"}
                          onChange={(colorA) => updateEffect(fx.id, { colorA })}
                        />
                        <ColorField
                          label="Highlight"
                          value={fx.colorB ?? "#f59e0b"}
                          onChange={(colorB) => updateEffect(fx.id, { colorB })}
                        />
                      </div>
                    )}

                    {fx.type === "posterize" && (
                      <SliderField
                        label="Levels"
                        value={Math.round(sampledFx.levels ?? 5)}
                        min={2}
                        max={12}
                        step={1}
                        onChange={(levels) => updateEffectNumericParam(fx, { levels })}
                      />
                    )}

                    {(fx.type === "shake" || fx.type === "flicker" || fx.type === "vhs" || fx.type === "flash") && (
                      <SliderField
                        label="Kecepatan"
                        value={sampledFx.speed ?? 1}
                        min={0.3}
                        max={2.5}
                        step={0.1}
                        onChange={(speed) => updateEffectNumericParam(fx, { speed })}
                        format={(v) => `${v.toFixed(1)}×`}
                      />
                    )}

                    {sortedKfs.length > 0 && (
                      <div className="space-y-1.5 border-t border-line/70 pt-2">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!prevKf || !onSeekTargetTime}
                              onClick={() => prevKf && onSeekTargetTime?.(prevKf.time)}
                              aria-label="Keyframe sebelumnya"
                              className="focus-ring grid h-6 w-6 place-items-center rounded border border-line bg-surface text-muted hover:text-ink disabled:opacity-30 cursor-pointer"
                            >
                              <ChevronLeft className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={!nextKf || !onSeekTargetTime}
                              onClick={() => nextKf && onSeekTargetTime?.(nextKf.time)}
                              aria-label="Keyframe berikutnya"
                              className="focus-ring grid h-6 w-6 place-items-center rounded border border-line bg-surface text-muted hover:text-ink disabled:opacity-30 cursor-pointer"
                            >
                              <ChevronRight className="h-3 w-3" />
                            </button>
                          </div>
                          {activeKf && (
                            <div className="min-w-0 flex-1">
                              <EasingSelectCompact
                                value={activeKf.easing ?? "ease-in-out"}
                                bezier={activeKf.bezier}
                                onChange={(easing, bezier) =>
                                  updateEffectKeyframeEasing(fx, activeKf.id, easing, bezier)
                                }
                              />
                            </div>
                          )}
                        </div>
                        {activeKf && (
                          <div className="border-t border-line/70 pt-2">
                            <EasingGraphEditor
                              compact
                              label="Easing Efek"
                              easing={activeKf.easing ?? "ease-in-out"}
                              bezier={activeKf.bezier}
                              segmentLabel={
                                prevKf
                                  ? `${formatTime(prevKf.time, true)} → ${formatTime(activeKf.time, true)}`
                                  : formatTime(activeKf.time, true)
                              }
                              onChange={(easing, bezier) =>
                                updateEffectKeyframeEasing(fx, activeKf.id, easing, bezier)
                              }
                              onApplyAll={(easing, bezier) =>
                                updateEffect(fx.id, {
                                  keyframes: sortedKfs.map((k) => ({ ...k, easing, bezier })),
                                })
                              }
                            />
                          </div>
                        )}
                        <div className="flex flex-wrap gap-1">
                          {sortedKfs.map((kf) => {
                            const isAt = Math.abs(kf.time - safeTargetTime) <= KF_TOL;
                            return (
                              <div
                                key={kf.id}
                                className={`inline-flex items-center rounded border font-mono text-[9.5px] tabular-nums transition ${
                                  isAt
                                    ? "border-accent bg-accent/15 text-accent"
                                    : "border-line bg-surface text-muted hover:text-ink"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => onSeekTargetTime?.(kf.time)}
                                  className="px-1.5 py-0.5 cursor-pointer"
                                >
                                  {formatTime(kf.time, true)} · {Math.round(kf.intensity)}%
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeEffectKeyframe(fx, kf.id)}
                                  aria-label="Hapus keyframe efek"
                                  className="border-l border-line/60 px-1 py-0.5 hover:text-red-500 cursor-pointer"
                                >
                                  ×
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Search & category filter */}
        <div className="space-y-2 border-t border-line pt-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari efek (radial, vhs, glow…)"
              className="input h-8 w-full pl-8 text-[11.5px]"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`focus-ring rounded-md border px-2 py-1 text-[10px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? "border-accent bg-accent text-accent-ink"
                      : "border-line bg-paper text-muted hover:text-ink"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Effect catalog cards */}
        <div className="grid grid-cols-2 gap-1.5">
          {filteredCatalog.map((item) => {
            const applied = activeTarget?.effects.find((fx) => fx.type === item.type);
            const isEnabled = Boolean(applied?.enabled);
            return (
              <button
                key={item.type}
                type="button"
                disabled={!activeTarget}
                onClick={() => addEffect(item.type)}
                className={`focus-ring group flex flex-col overflow-hidden rounded-lg border text-left transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isEnabled
                    ? "border-accent bg-accent/[0.08]"
                    : "border-line bg-paper/60 hover:border-accent/60 hover:bg-paper"
                }`}
              >
                <div className={`relative flex h-11 items-center justify-between bg-gradient-to-br ${item.accent} px-2.5`}>
                  <Sparkles className={`h-3.5 w-3.5 ${isEnabled ? "text-accent" : "text-ink/70"}`} />
                  <span
                    className={`grid h-5 w-5 place-items-center rounded-md border text-[9px] font-bold transition ${
                      isEnabled
                        ? "border-accent bg-accent text-accent-ink"
                        : "border-line bg-surface/80 text-muted group-hover:border-accent group-hover:text-accent"
                    }`}
                  >
                    {isEnabled ? "✓" : <Plus className="h-3 w-3" />}
                  </span>
                </div>
                <div className="space-y-0.5 p-2">
                  <div className="truncate text-[11px] font-semibold text-ink">{item.label}</div>
                  <div className="line-clamp-2 text-[9.5px] leading-snug text-muted">
                    {item.description}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </Panel>
  );
}
