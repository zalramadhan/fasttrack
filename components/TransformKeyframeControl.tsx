"use client";

import { useMemo } from "react";
import {
  MAX_KEYFRAMES_PER_TRACK,
  sampleClipTransform,
  sortTransformKeyframes,
  type KeyframeEasing,
  type TransformKeyframe,
} from "@/lib/types";
import { clamp, formatTime, uid } from "@/lib/format";
import EasingGraphEditor from "./EasingGraphEditor";
import MotionPresetPicker from "./MotionPresetPicker";
import {
  buildMotionKeyframes,
  type MotionPreset,
  type MotionPresetSpan,
} from "@/lib/motion-presets";
import { ChevronLeft, ChevronRight, Diamond, Trash2 } from "lucide-react";

const MATCH_TOLERANCE = 0.08;

export default function TransformKeyframeControl({
  base,
  keyframes,
  localTime,
  duration,
  onChange,
  onChangeBaseZoom,
  onSeekLocal,
}: {
  base: { x: number; y: number; scale: number; rotation: number; opacity: number };
  keyframes?: TransformKeyframe[];
  localTime: number;
  duration: number;
  onChange: (next: TransformKeyframe[]) => void;
  onChangeBaseZoom?: (zoom: number) => void;
  onSeekLocal?: (localSec: number) => void;
}) {
  const safeDur = Math.max(0.1, duration);
  const clampedTime = Math.round(clamp(localTime, 0, safeDur) * 100) / 100;
  const sorted = useMemo(() => sortTransformKeyframes(keyframes), [keyframes]);
  const current = useMemo(
    () => sampleClipTransform(base, sorted, clampedTime),
    [base, sorted, clampedTime],
  );
  const activeKf = useMemo(
    () => sorted.find((kf) => Math.abs(kf.time - clampedTime) <= MATCH_TOLERANCE) ?? null,
    [sorted, clampedTime],
  );
  const prevKf = useMemo(
    () => [...sorted].reverse().find((kf) => kf.time < clampedTime - MATCH_TOLERANCE) ?? null,
    [sorted, clampedTime],
  );
  const nextKf = useMemo(
    () => sorted.find((kf) => kf.time > clampedTime + MATCH_TOLERANCE) ?? null,
    [sorted, clampedTime],
  );

  function upsertAtCurrent(patch: Partial<TransformKeyframe>) {
    if (activeKf) {
      onChange(
        sortTransformKeyframes(
          sorted.map((kf) => (kf.id === activeKf.id ? { ...kf, ...patch } : kf)),
        ),
      );
      return;
    }
    if (sorted.length >= MAX_KEYFRAMES_PER_TRACK) return;
    const created: TransformKeyframe = {
      id: uid("tkf"),
      time: clampedTime,
      x: current.x,
      y: current.y,
      scale: current.scale,
      rotation: current.rotation,
      opacity: current.opacity,
      easing: "ease-in-out",
      ...patch,
    };
    onChange(sortTransformKeyframes([...sorted, created]));
  }

  function toggleKeyframe() {
    if (activeKf) {
      onChange(sorted.filter((kf) => kf.id !== activeKf.id));
    } else {
      upsertAtCurrent({});
    }
  }

  function updateProp(field: "x" | "y" | "scale" | "rotation" | "opacity", value: number) {
    if (sorted.length > 0 || activeKf) {
      upsertAtCurrent({ [field]: value });
      return;
    }
    if (field === "scale" && onChangeBaseZoom) {
      onChangeBaseZoom(value);
    } else {
      upsertAtCurrent({ [field]: value });
    }
  }

  function applyPreset(preset: MotionPreset, span: MotionPresetSpan) {
    const generated = buildMotionKeyframes(
      preset,
      base,
      0,
      safeDur,
      span,
      () => uid("tkf"),
    );
    onChange(sortTransformKeyframes(generated));
    onSeekLocal?.(generated[0]?.time ?? 0);
  }

  const pctX = Math.round((current.x - 0.5) * 200);
  const pctY = Math.round((current.y - 0.5) * 200);
  const pctScale = Math.round(current.scale * 100);
  const rotDeg = Math.round(current.rotation);
  const pctOpacity = Math.round(current.opacity * 100);

  return (
    <div className="space-y-3">
      {/* Header + Keyframe toggle */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-ink">Transform Keyframes</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!prevKf}
            onClick={() => prevKf && onSeekLocal?.(prevKf.time)}
            aria-label="Previous keyframe"
            className="focus-ring grid h-6 w-6 place-items-center rounded-md border border-line bg-surface text-muted transition hover:text-ink disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleKeyframe}
            className={`focus-ring inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
              activeKf
                ? "border-accent bg-accent text-accent-ink"
                : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
            }`}
          >
            <Diamond className="h-2.5 w-2.5 fill-current" />
            {activeKf ? "Keyed" : "Key"}
          </button>
          <button
            type="button"
            disabled={!nextKf}
            onClick={() => nextKf && onSeekLocal?.(nextKf.time)}
            aria-label="Next keyframe"
            className="focus-ring grid h-6 w-6 place-items-center rounded-md border border-line bg-surface text-muted transition hover:text-ink disabled:opacity-30 cursor-pointer"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Position X / Y */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10.5px] text-muted">
            <span>Pos X</span>
            <span className="font-mono tabular-nums text-ink">{pctX > 0 ? `+${pctX}` : pctX}%</span>
          </div>
          <input
            type="range"
            min={-100}
            max={100}
            step={1}
            value={pctX}
            onChange={(e) => updateProp("x", 0.5 + Number(e.target.value) / 200)}
          />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10.5px] text-muted">
            <span>Pos Y</span>
            <span className="font-mono tabular-nums text-ink">{pctY > 0 ? `+${pctY}` : pctY}%</span>
          </div>
          <input
            type="range"
            min={-100}
            max={100}
            step={1}
            value={pctY}
            onChange={(e) => updateProp("y", 0.5 + Number(e.target.value) / 200)}
          />
        </div>
      </div>

      {/* Scale / Rotation */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10.5px] text-muted">
            <span>Scale</span>
            <span className="font-mono tabular-nums text-ink">{pctScale}%</span>
          </div>
          <input
            type="range"
            min={20}
            max={300}
            step={1}
            value={pctScale}
            onChange={(e) => updateProp("scale", Number(e.target.value) / 100)}
          />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10.5px] text-muted">
            <span>Rotate</span>
            <span className="font-mono tabular-nums text-ink">{rotDeg}°</span>
          </div>
          <input
            type="range"
            min={-180}
            max={180}
            step={1}
            value={rotDeg}
            onChange={(e) => updateProp("rotation", Number(e.target.value))}
          />
        </div>
      </div>

      {/* Opacity */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10.5px] text-muted">
          <span>Opacity</span>
          <span className="font-mono tabular-nums text-ink">{pctOpacity}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={pctOpacity}
          onChange={(e) => updateProp("opacity", Number(e.target.value) / 100)}
        />
      </div>

      {/* Interactive Easing Graph Editor below keyframe inspector */}
      {activeKf && (
        <div className="border-t border-line pt-2.5">
          <EasingGraphEditor
            easing={activeKf.easing ?? "ease-in-out"}
            bezier={activeKf.bezier}
            segmentLabel={
              prevKf
                ? `${formatTime(prevKf.time, true)} → ${formatTime(activeKf.time, true)}`
                : formatTime(activeKf.time, true)
            }
            onChange={(easing: KeyframeEasing, bezier) =>
              upsertAtCurrent({ easing, bezier })
            }
            onApplyAll={(easing, bezier) =>
              onChange(
                sortTransformKeyframes(
                  sorted.map((kf) => ({ ...kf, easing, bezier })),
                ),
              )
            }
          />
        </div>
      )}

      {/* Keyframe timestamp chips */}
      {sorted.length > 0 && (
        <div className="flex flex-wrap gap-1 border-t border-line pt-2">
          {sorted.map((kf) => {
            const isAt = Math.abs(kf.time - clampedTime) <= MATCH_TOLERANCE;
            return (
              <div
                key={kf.id}
                className={`inline-flex items-center rounded-md border text-[9.5px] font-mono tabular-nums transition ${
                  isAt
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-line bg-paper text-muted hover:text-ink"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSeekLocal?.(kf.time)}
                  className="px-1.5 py-0.5 cursor-pointer"
                >
                  {formatTime(kf.time, true)} · {Math.round(kf.scale * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => onChange(sorted.filter((item) => item.id !== kf.id))}
                  aria-label="Remove keyframe"
                  className="border-l border-line/60 px-1 py-0.5 text-muted hover:text-red-500 cursor-pointer"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Cinematic Motion Presets */}
      <div className="border-t border-line pt-2.5">
        <MotionPresetPicker
          hasKeyframes={sorted.length > 0}
          onApply={applyPreset}
          onClear={() => onChange([])}
        />
      </div>
    </div>
  );
}
