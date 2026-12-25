"use client";

import { useMemo, useState } from "react";
import {
  MAX_KEYFRAMES_PER_TRACK,
  sampleClipTransform,
  sortTransformKeyframes,
  type BezierCurve,
  type KeyframeEasing,
  type TransformKeyframe,
} from "@/lib/types";
import { clamp, uid } from "@/lib/format";
import EasingGraphEditor from "./EasingGraphEditor";
import PremiereKeyframeLane, { resolveActiveSegment } from "./PremiereKeyframeLane";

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
  const [selectedKfIds, setSelectedKfIds] = useState<string[]>([]);
  const [activeSegEndId, setActiveSegEndId] = useState<string | null>(null);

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
  const activeSeg = useMemo(
    () => resolveActiveSegment(sorted, activeSegEndId, clampedTime),
    [sorted, activeSegEndId, clampedTime],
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

  function batchUpdateTimes(updates: Array<{ id: string; time: number }>) {
    const map = new Map(updates.map((u) => [u.id, u.time]));
    onChange(
      sortTransformKeyframes(
        sorted.map((kf) => (map.has(kf.id) ? { ...kf, time: map.get(kf.id)! } : kf)),
      ),
    );
  }

  function batchUpdateEasing(ids: string[], easing: KeyframeEasing, bezier?: BezierCurve) {
    const idSet = new Set(ids);
    onChange(
      sortTransformKeyframes(
        sorted.map((kf) => (idSet.has(kf.id) ? { ...kf, easing, bezier } : kf)),
      ),
    );
  }

  function batchDelete(ids: string[]) {
    const idSet = new Set(ids);
    onChange(sorted.filter((kf) => !idSet.has(kf.id)));
  }

  const pctX = Math.round((current.x - 0.5) * 200);
  const pctY = Math.round((current.y - 0.5) * 200);
  const pctScale = Math.round(current.scale * 100);
  const rotDeg = Math.round(current.rotation);
  const pctOpacity = Math.round(current.opacity * 100);

  return (
    <div className="space-y-3">
      {/* Premiere Pro-style Keyframe Lane */}
      <PremiereKeyframeLane
        label="Transform Keyframes"
        rangeStart={0}
        rangeEnd={safeDur}
        currentTime={clampedTime}
        keyframes={sorted.map((kf) => ({
          id: kf.id,
          time: kf.time,
          easing: kf.easing,
          bezier: kf.bezier,
          label: `${Math.round(kf.scale * 100)}%`,
        }))}
        selectedIds={selectedKfIds}
        onSelectIds={setSelectedKfIds}
        activeSegmentEndId={activeSegEndId}
        onSelectSegmentEndId={setActiveSegEndId}
        onUpdateTimes={batchUpdateTimes}
        onUpdateEasing={batchUpdateEasing}
        onDeleteIds={batchDelete}
        onSeek={onSeekLocal}
        onToggleKeyframe={toggleKeyframe}
        isAtKeyframe={Boolean(activeKf)}
      />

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

      {/* Interactive Easing Graph Editor for active A → B segment */}
      {activeSeg.target && (
        <div className="border-t border-line pt-2.5">
          <EasingGraphEditor
            easing={activeSeg.target.easing ?? "ease-in-out"}
            bezier={activeSeg.target.bezier}
            segmentLabel={activeSeg.label}
            onChange={(easing: KeyframeEasing, bezier) =>
              batchUpdateEasing([activeSeg.target!.id], easing, bezier)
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
    </div>
  );
}
