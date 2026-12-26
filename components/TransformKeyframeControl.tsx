"use client";

import { useMemo, useState } from "react";
import {
  getKeyframePropEasing,
  keyframeHasProp,
  MAX_KEYFRAMES_PER_TRACK,
  sampleClipTransform,
  sortTransformKeyframes,
  type BezierCurve,
  type KeyframeEasing,
  type TransformKeyframe,
  type TransformPropKey,
} from "@/lib/types";
import { useKeyframeClipboard } from "@/lib/keyframe-store";
import { clamp, uid } from "@/lib/format";
import EasingGraphEditor from "./EasingGraphEditor";
import PremiereKeyframeLane, { resolveActiveSegment } from "./PremiereKeyframeLane";
import PropertyKeyframeRows, { type PropRowConfig } from "./PropertyKeyframeRows";

const MATCH_TOLERANCE = 0.08;

const PROP_META: Array<{ key: TransformPropKey; label: string; color: string }> = [
  { key: "x", label: "Pos X", color: "#22d3ee" },
  { key: "y", label: "Pos Y", color: "#a78bfa" },
  { key: "scale", label: "Scale", color: "#34d399" },
  { key: "rotation", label: "Rotate", color: "#fbbf24" },
  { key: "opacity", label: "Opacity", color: "#f472b6" },
];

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
  const [laneMode, setLaneMode] = useState<"combined" | "props">("combined");
  const [activeProp, setActiveProp] = useState<TransformPropKey>("x");
  const { clipboard, hasClipboard, copyKeyframes } = useKeyframeClipboard();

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

  // In "props" mode, resolve the active segment strictly inside the focused property's keyframes.
  const activePropKfs = useMemo(
    () =>
      laneMode === "props"
        ? sorted.filter((k) => keyframeHasProp(k, activeProp))
        : sorted,
    [laneMode, sorted, activeProp],
  );
  const activeSeg = useMemo(
    () => resolveActiveSegment(activePropKfs, activeSegEndId, clampedTime),
    [activePropKfs, activeSegEndId, clampedTime],
  );

  const activeGraphEasing = useMemo(() => {
    if (!activeSeg.target) return { easing: "ease-in-out" as KeyframeEasing, bezier: undefined };
    if (laneMode === "props") {
      return getKeyframePropEasing(activeSeg.target, activeProp);
    }
    return {
      easing: activeSeg.target.easing ?? "ease-in-out",
      bezier: activeSeg.target.bezier,
    };
  }, [activeSeg.target, laneMode, activeProp]);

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

  function togglePropKeyframe(prop: TransformPropKey) {
    if (activeKf) {
      const hasAll = !activeKf.props || activeKf.props.length === 0;
      const currentProps: TransformPropKey[] = hasAll
        ? ["x", "y", "scale", "rotation", "opacity"]
        : [...activeKf.props!];
      if (currentProps.includes(prop)) {
        const nextProps = currentProps.filter((p) => p !== prop);
        if (nextProps.length === 0) {
          onChange(sorted.filter((kf) => kf.id !== activeKf.id));
        } else {
          onChange(
            sortTransformKeyframes(
              sorted.map((kf) => (kf.id === activeKf.id ? { ...kf, props: nextProps } : kf)),
            ),
          );
        }
      } else {
        const nextProps = [...currentProps, prop];
        onChange(
          sortTransformKeyframes(
            sorted.map((kf) =>
              kf.id === activeKf.id
                ? { ...kf, props: nextProps.length >= 5 ? undefined : nextProps }
                : kf,
            ),
          ),
        );
      }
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
      props: [prop],
    };
    onChange(sortTransformKeyframes([...sorted, created]));
    setActiveSegEndId(created.id);
  }

  function updateProp(field: TransformPropKey, value: number) {
    if (sorted.length > 0 || activeKf) {
      if (laneMode === "props" && activeKf) {
        const hasAll = !activeKf.props || activeKf.props.length === 0;
        const nextProps = hasAll
          ? undefined
          : Array.from(new Set([...(activeKf.props ?? []), field]));
        upsertAtCurrent({ [field]: value, ...(nextProps ? { props: nextProps } : {}) });
      } else if (laneMode === "props") {
        upsertAtCurrent({ [field]: value, props: [field] });
      } else {
        upsertAtCurrent({ [field]: value });
      }
      return;
    }
    if (field === "scale" && onChangeBaseZoom) {
      onChangeBaseZoom(value);
    } else if (laneMode === "props") {
      upsertAtCurrent({ [field]: value, props: [field] });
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
        sorted.map((kf) => {
          if (!idSet.has(kf.id)) return kf;
          if (laneMode === "props") {
            return {
              ...kf,
              propEasing: {
                ...(kf.propEasing ?? {}),
                [activeProp]: { easing, bezier },
              },
            };
          }
          return { ...kf, easing, bezier };
        }),
      ),
    );
  }

  function batchDelete(ids: string[]) {
    const idSet = new Set(ids);
    onChange(sorted.filter((kf) => !idSet.has(kf.id)));
  }

  function handleCopy(ids: string[]) {
    const idSet = new Set(ids);
    const items = sorted.filter((k) => idSet.has(k.id));
    copyKeyframes(items);
  }

  function handlePaste() {
    if (!clipboard.length) return;
    const pasted: TransformKeyframe[] = [];
    for (const item of clipboard) {
      if (sorted.length + pasted.length >= MAX_KEYFRAMES_PER_TRACK) break;
      const t = Math.round(clamp(clampedTime + item.offset, 0, safeDur) * 100) / 100;
      pasted.push({
        id: uid("tkf"),
        time: t,
        x: item.x ?? current.x,
        y: item.y ?? current.y,
        scale: item.scale ?? current.scale,
        rotation: item.rotation ?? current.rotation,
        opacity: item.opacity ?? current.opacity,
        easing: item.easing ?? "ease-in-out",
        bezier: item.bezier ? ([...item.bezier] as BezierCurve) : undefined,
        props: item.props ? [...item.props] : undefined,
        propEasing: item.propEasing ? { ...item.propEasing } : undefined,
      });
    }
    if (!pasted.length) return;
    onChange(sortTransformKeyframes([...sorted, ...pasted]));
    setSelectedKfIds(pasted.map((p) => p.id));
    setActiveSegEndId(pasted[pasted.length - 1].id);
  }

  const pctX = Math.round((current.x - 0.5) * 200);
  const pctY = Math.round((current.y - 0.5) * 200);
  const pctScale = Math.round(current.scale * 100);
  const rotDeg = Math.round(current.rotation);
  const pctOpacity = Math.round(current.opacity * 100);

  const propRows: PropRowConfig[] = [
    {
      key: "x",
      label: "Pos X",
      color: PROP_META[0].color,
      value: pctX,
      min: -100,
      max: 100,
      step: 1,
      format: (v) => `${v > 0 ? `+${v}` : v}%`,
    },
    {
      key: "y",
      label: "Pos Y",
      color: PROP_META[1].color,
      value: pctY,
      min: -100,
      max: 100,
      step: 1,
      format: (v) => `${v > 0 ? `+${v}` : v}%`,
    },
    {
      key: "scale",
      label: "Scale",
      color: PROP_META[2].color,
      value: pctScale,
      min: 20,
      max: 300,
      step: 1,
      format: (v) => `${v}%`,
    },
    {
      key: "rotation",
      label: "Rotate",
      color: PROP_META[3].color,
      value: rotDeg,
      min: -180,
      max: 180,
      step: 1,
      format: (v) => `${v}°`,
    },
    {
      key: "opacity",
      label: "Opacity",
      color: PROP_META[4].color,
      value: pctOpacity,
      min: 0,
      max: 100,
      step: 1,
      format: (v) => `${v}%`,
    },
  ];

  return (
    <div className="space-y-3">
      {/* View toggle: Gabungan vs Per Properti */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
          Mode Track
        </span>
        <div className="inline-flex items-center rounded-md border border-line bg-paper p-0.5">
          <button
            type="button"
            onClick={() => setLaneMode("combined")}
            className={`focus-ring rounded px-2 py-0.5 text-[9.5px] font-semibold transition cursor-pointer ${
              laneMode === "combined" ? "bg-accent text-accent-ink" : "text-muted hover:text-ink"
            }`}
          >
            Gabungan
          </button>
          <button
            type="button"
            onClick={() => setLaneMode("props")}
            className={`focus-ring rounded px-2 py-0.5 text-[9.5px] font-semibold transition cursor-pointer ${
              laneMode === "props" ? "bg-accent text-accent-ink" : "text-muted hover:text-ink"
            }`}
          >
            Per Properti
          </button>
        </div>
      </div>

      {/* Premiere Pro-style Unified Keyframe Lane */}
      <PremiereKeyframeLane
        label={
          laneMode === "props"
            ? `Keyframes · ${PROP_META.find((p) => p.key === activeProp)?.label ?? activeProp}`
            : "Transform Keyframes"
        }
        rangeStart={0}
        rangeEnd={safeDur}
        currentTime={clampedTime}
        keyframes={activePropKfs.map((kf) => ({
          id: kf.id,
          time: kf.time,
          easing: laneMode === "props" ? getKeyframePropEasing(kf, activeProp).easing : kf.easing,
          bezier: laneMode === "props" ? getKeyframePropEasing(kf, activeProp).bezier : kf.bezier,
          label: `${Math.round(kf.scale * 100)}%`,
        }))}
        selectedIds={selectedKfIds}
        onSelectIds={setSelectedKfIds}
        activeSegmentEndId={activeSegEndId}
        onSelectSegmentEndId={setActiveSegEndId}
        onUpdateTimes={batchUpdateTimes}
        onUpdateEasing={batchUpdateEasing}
        onDeleteIds={batchDelete}
        onCopyIds={handleCopy}
        onPaste={handlePaste}
        canPaste={hasClipboard}
        onSeek={onSeekLocal}
        onToggleKeyframe={laneMode === "props" ? () => togglePropKeyframe(activeProp) : toggleKeyframe}
        isAtKeyframe={
          laneMode === "props"
            ? activePropKfs.some((k) => Math.abs(k.time - clampedTime) <= MATCH_TOLERANCE)
            : Boolean(activeKf)
        }
        compact={laneMode === "props"}
      />

      {laneMode === "props" ? (
        <PropertyKeyframeRows
          rows={propRows}
          keyframes={sorted}
          rangeStart={0}
          rangeEnd={safeDur}
          currentTime={clampedTime}
          activeProp={activeProp}
          activeSegmentEndId={activeSegEndId}
          onSelectProp={setActiveProp}
          onSelectSegmentEndId={setActiveSegEndId}
          onTogglePropKeyframe={togglePropKeyframe}
          onChangePropValue={(prop, value) => {
            if (prop === "x" || prop === "y") updateProp(prop, 0.5 + value / 200);
            else if (prop === "scale" || prop === "opacity") updateProp(prop, value / 100);
            else updateProp("rotation", value);
          }}
          onUpdateKeyframeTime={(id, time) => batchUpdateTimes([{ id, time }])}
          onSeek={onSeekLocal}
        />
      ) : (
        <div className="space-y-2.5">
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
        </div>
      )}

      {/* Interactive Value + Speed Graph Editor */}
      {activeSeg.target && (
        <div className="border-t border-line pt-2.5">
          <EasingGraphEditor
            label={
              laneMode === "props"
                ? `Graph · ${PROP_META.find((p) => p.key === activeProp)?.label}`
                : "Graph Editor · Easing"
            }
            easing={activeGraphEasing.easing}
            bezier={activeGraphEasing.bezier}
            segmentLabel={activeSeg.label}
            compact
            onChange={(easing: KeyframeEasing, bezier) =>
              batchUpdateEasing([activeSeg.target!.id], easing, bezier)
            }
            onApplyAll={(easing, bezier) =>
              onChange(
                sortTransformKeyframes(
                  sorted.map((kf) =>
                    laneMode === "props"
                      ? {
                          ...kf,
                          propEasing: {
                            ...(kf.propEasing ?? {}),
                            [activeProp]: { easing, bezier },
                          },
                        }
                      : { ...kf, easing, bezier },
                  ),
                ),
              )
            }
          />
        </div>
      )}
    </div>
  );
}
