"use client";

import { useMemo, useState } from "react";
import { clamp, formatTime, uid } from "@/lib/format";
import {
  COLOR_FILTER_PRESETS,
  DEFAULT_COLOR_GRADE,
  sampleAdjustmentKeyframes,
  snapshotAdjustmentKeyframe,
  sortAdjustmentKeyframes,
  type AdjustmentKeyframe,
  type AdjustmentLayer,
  type BezierCurve,
  type ColorGrade,
  type KeyframeEasing,
  type RadialBlurMode,
} from "@/lib/types";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DiamondIcon,
  EyeIcon,
  EyeOffIcon,
  ResetIcon,
  TrashIcon,
} from "./icons";
import { ColorField, Panel, SliderField } from "./ui";
import EasingGraphEditor from "./EasingGraphEditor";
import PremiereKeyframeLane, { resolveActiveSegment } from "./PremiereKeyframeLane";
import { PosterizeFpsControl } from "./EffectsLibraryPanel";

type Props = {
  layer: AdjustmentLayer;
  duration: number;
  time: number;
  onChange: (id: string, patch: Partial<AdjustmentLayer>) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onSeek?: (time: number) => void;
};

type AdjTab = "effects" | "color" | "keys";

export default function AdjustmentPanel({
  layer,
  duration,
  time,
  onChange,
  onDelete,
  onDuplicate,
  onSeek,
}: Props) {
  const [tab, setTab] = useState<AdjTab>("effects");
  const [selectedKfIds, setSelectedKfIds] = useState<string[]>([]);
  const [activeSegEndId, setActiveSegEndId] = useState<string | null>(null);
  const sortedKfs = sortAdjustmentKeyframes(layer.keyframes);
  const resolved = sampleAdjustmentKeyframes(layer, time);
  const activeKf =
    sortedKfs.find((k) => Math.abs(k.time - time) <= 0.12) ?? null;

  const isInside = time >= layer.start - 0.05 && time <= layer.end + 0.05;
  const maxEnd = Math.max(0.5, duration);

  function updateProp(
    patch: Partial<{
      opacity: number;
      blur: number;
      scale: number;
      offsetX: number;
      offsetY: number;
      rotation: number;
      radialBlurMode: RadialBlurMode;
      radialBlurAmount: number;
      radialBlurCenterX: number;
      radialBlurCenterY: number;
      color: Partial<ColorGrade>;
    }>,
  ) {
    const nextColor: ColorGrade = {
      ...(layer.color ?? DEFAULT_COLOR_GRADE),
      ...(patch.color ?? {}),
    };
    if (sortedKfs.length > 0 && activeKf) {
      // Update matching keyframe at playhead when keyframing is active.
      const nextKfs = sortedKfs.map((k) => {
        if (k.id !== activeKf.id) return k;
        return {
          ...k,
          opacity: patch.opacity ?? k.opacity,
          blur: patch.blur ?? k.blur,
          scale: patch.scale ?? k.scale,
          offsetX: patch.offsetX ?? k.offsetX,
          offsetY: patch.offsetY ?? k.offsetY,
          rotation: patch.rotation ?? k.rotation,
          brightness: patch.color?.brightness ?? k.brightness,
          contrast: patch.color?.contrast ?? k.contrast,
          saturation: patch.color?.saturation ?? k.saturation,
          temperature: patch.color?.temperature ?? k.temperature,
          fade: patch.color?.fade ?? k.fade,
          vignette: patch.color?.vignette ?? k.vignette,
          grain: patch.color?.grain ?? k.grain,
          radialBlurAmount: patch.radialBlurAmount ?? k.radialBlurAmount,
          radialBlurCenterX: patch.radialBlurCenterX ?? k.radialBlurCenterX,
          radialBlurCenterY: patch.radialBlurCenterY ?? k.radialBlurCenterY,
        };
      });
      onChange(layer.id, {
        keyframes: nextKfs,
        ...(patch.color?.preset !== undefined ? { color: nextColor } : {}),
        ...(patch.radialBlurMode !== undefined ? { radialBlurMode: patch.radialBlurMode } : {}),
      });
      return;
    }
    onChange(layer.id, {
      ...(patch.opacity !== undefined ? { opacity: patch.opacity } : {}),
      ...(patch.blur !== undefined ? { blur: patch.blur } : {}),
      ...(patch.scale !== undefined ? { scale: patch.scale } : {}),
      ...(patch.offsetX !== undefined ? { offsetX: patch.offsetX } : {}),
      ...(patch.offsetY !== undefined ? { offsetY: patch.offsetY } : {}),
      ...(patch.rotation !== undefined ? { rotation: patch.rotation } : {}),
      ...(patch.radialBlurMode !== undefined ? { radialBlurMode: patch.radialBlurMode } : {}),
      ...(patch.radialBlurAmount !== undefined ? { radialBlurAmount: patch.radialBlurAmount } : {}),
      ...(patch.radialBlurCenterX !== undefined ? { radialBlurCenterX: patch.radialBlurCenterX } : {}),
      ...(patch.radialBlurCenterY !== undefined ? { radialBlurCenterY: patch.radialBlurCenterY } : {}),
      ...(patch.color ? { color: nextColor } : {}),
    });
  }

  function toggleKeyframeAtPlayhead() {
    const clampedTime = clamp(time, layer.start, layer.end);
    if (activeKf) {
      onChange(layer.id, {
        keyframes: sortedKfs.filter((k) => k.id !== activeKf.id),
      });
      return;
    }
    const created = snapshotAdjustmentKeyframe(
      layer,
      uid("akf"),
      Number(clampedTime.toFixed(2)),
      "ease-in-out",
    );
    onChange(layer.id, {
      keyframes: sortAdjustmentKeyframes([...sortedKfs, created]),
    });
  }

  function updateKeyframeEasing(kfId: string, easing: KeyframeEasing, bezier?: BezierCurve) {
    onChange(layer.id, {
      keyframes: sortedKfs.map((k) => (k.id === kfId ? { ...k, easing, bezier } : k)),
    });
  }

  function batchUpdateAdjTimes(updates: Array<{ id: string; time: number }>) {
    const map = new Map(updates.map((u) => [u.id, u.time]));
    onChange(layer.id, {
      keyframes: sortAdjustmentKeyframes(
        sortedKfs.map((k) => (map.has(k.id) ? { ...k, time: map.get(k.id)! } : k)),
      ),
    });
  }

  function batchUpdateAdjEasing(ids: string[], easing: KeyframeEasing, bezier?: BezierCurve) {
    const idSet = new Set(ids);
    onChange(layer.id, {
      keyframes: sortAdjustmentKeyframes(
        sortedKfs.map((k) => (idSet.has(k.id) ? { ...k, easing, bezier } : k)),
      ),
    });
  }

  function batchDeleteAdj(ids: string[]) {
    const idSet = new Set(ids);
    onChange(layer.id, {
      keyframes: sortedKfs.filter((k) => !idSet.has(k.id)),
    });
  }

  const activeSeg = useMemo(
    () => resolveActiveSegment(sortedKfs, activeSegEndId, time),
    [sortedKfs, activeSegEndId, time],
  );

  function deleteKeyframe(kfId: string) {
    onChange(layer.id, {
      keyframes: sortedKfs.filter((k) => k.id !== kfId),
    });
  }

  function stepKeyframe(dir: -1 | 1) {
    if (!sortedKfs.length || !onSeek) return;
    if (dir > 0) {
      const next = sortedKfs.find((k) => k.time > time + 0.04) ?? sortedKfs[0];
      onSeek(next.time);
    } else {
      const prev =
        [...sortedKfs].reverse().find((k) => k.time < time - 0.04) ??
        sortedKfs[sortedKfs.length - 1];
      onSeek(prev.time);
    }
  }

  function resetEffects() {
    onChange(layer.id, {
      opacity: 1,
      blur: 0,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      rotation: 0,
      radialBlurMode: "zoom",
      radialBlurAmount: 0,
      radialBlurCenterX: 0.5,
      radialBlurCenterY: 0.5,
      effects: [],
      posterizeFps: 0,
      color: { ...DEFAULT_COLOR_GRADE },
      keyframes: [],
    });
  }

  const color = resolved.color;

  return (
    <Panel
      flat
      title="Adjustment Layer"
      action={
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChange(layer.id, { hidden: !layer.hidden })}
            title={layer.hidden ? "Show effect" : "Hide effect"}
            className="focus-ring rounded-md p-1 text-muted transition hover:text-ink cursor-pointer"
          >
            {layer.hidden ? <EyeOffIcon className="h-3.5 w-3.5" /> : <EyeIcon className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={resetEffects}
            title="Reset all effects"
            className="focus-ring inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[10.5px] font-medium text-muted transition hover:text-ink cursor-pointer"
          >
            <ResetIcon className="h-3 w-3" /> Reset
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <input
            type="text"
            value={layer.name}
            maxLength={32}
            onChange={(e) => onChange(layer.id, { name: e.target.value })}
            className="input h-8 flex-1 text-[12px] font-semibold"
            aria-label="Adjustment layer name"
          />
          <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-muted">
            {formatTime(Math.max(0.1, layer.end - layer.start), true)}
          </span>
        </div>

        <p className="text-[11px] leading-snug text-muted">
          Applies to video, overlays, and text below this strip.
          {sortedKfs.length > 0 && !activeKf && (
            <span className="ml-1 text-violet-400">
              Move playhead onto a keyframe or tap diamond to animate.
            </span>
          )}
        </p>

        {/* Sub-tabs */}
        <div
          role="tablist"
          className="grid grid-cols-3 gap-0.5 rounded-[10px] border border-line bg-paper p-0.5"
        >
          {(
            [
              { id: "effects", label: "Effects" },
              { id: "color", label: "Color" },
              { id: "keys", label: "Keyframes" },
            ] as { id: AdjTab; label: string }[]
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`focus-ring flex h-7 items-center justify-center gap-1 rounded-[7px] px-1 text-[10.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  active
                    ? "bg-accent font-bold text-accent-ink shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                <span>{item.label}</span>
                {item.id === "keys" && sortedKfs.length > 0 && (
                  <span className="font-mono text-[9.5px] tabular-nums opacity-80">
                    {sortedKfs.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {tab === "effects" && (
          <div className="space-y-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="label">Transform</span>
                <button
                  type="button"
                  onClick={toggleKeyframeAtPlayhead}
                  title={activeKf ? "Remove keyframe at playhead" : "Add keyframe at playhead"}
                  className={`focus-ring inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[10px] font-semibold transition cursor-pointer ${
                    activeKf
                      ? "border-violet-500/60 bg-violet-500/20 text-violet-300"
                      : "border-line bg-paper text-muted hover:border-violet-500/50 hover:text-ink"
                  }`}
                >
                  <DiamondIcon className="h-3 w-3" filled={Boolean(activeKf)} />
                  {activeKf ? "Keyed" : "Key"}
                </button>
              </div>
              <SliderField
                label="Scale"
                value={Math.round(resolved.scale * 100)}
                min={20}
                max={300}
                step={1}
                onChange={(v) => updateProp({ scale: v / 100 })}
                suffix="%"
              />
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="Pos X"
                  value={Math.round(resolved.offsetX * 100)}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(v) => updateProp({ offsetX: v / 100 })}
                  suffix="%"
                />
                <SliderField
                  label="Pos Y"
                  value={Math.round(resolved.offsetY * 100)}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(v) => updateProp({ offsetY: v / 100 })}
                  suffix="%"
                />
              </div>
              <SliderField
                label="Rotation"
                value={Math.round(resolved.rotation)}
                min={-180}
                max={180}
                step={1}
                onChange={(rotation) => updateProp({ rotation })}
                suffix="°"
              />
            </div>

            <div className="space-y-2 border-t border-line pt-3">
              <div className="label">Opacity & Blur</div>
              <SliderField
                label="Opacity"
                value={Math.round(resolved.opacity * 100)}
                min={0}
                max={100}
                step={1}
                onChange={(v) => updateProp({ opacity: v / 100 })}
                suffix="%"
              />
              <SliderField
                label="Gaussian Blur"
                value={Math.round(resolved.blur)}
                min={0}
                max={60}
                step={1}
                onChange={(blur) => updateProp({ blur })}
                suffix="px"
              />
            </div>

            <div className="space-y-2 border-t border-line pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="label">Radial Blur</span>
                <div className="grid grid-cols-2 gap-0.5 rounded-md border border-line bg-paper p-0.5">
                  {(["zoom", "spin"] as RadialBlurMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => updateProp({ radialBlurMode: mode })}
                      className={`focus-ring rounded px-2 py-0.5 text-[9.5px] font-semibold uppercase transition cursor-pointer ${
                        resolved.radialBlurMode === mode
                          ? "bg-accent text-accent-ink"
                          : "text-muted hover:text-ink"
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
              <SliderField
                label="Amount"
                value={Math.round(resolved.radialBlurAmount)}
                min={0}
                max={100}
                step={1}
                onChange={(radialBlurAmount) => updateProp({ radialBlurAmount })}
                suffix="%"
              />
              {resolved.radialBlurAmount > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  <SliderField
                    label="Center X"
                    value={Math.round(resolved.radialBlurCenterX * 100)}
                    min={0}
                    max={100}
                    step={1}
                    onChange={(v) => updateProp({ radialBlurCenterX: v / 100 })}
                    suffix="%"
                  />
                  <SliderField
                    label="Center Y"
                    value={Math.round(resolved.radialBlurCenterY * 100)}
                    min={0}
                    max={100}
                    step={1}
                    onChange={(v) => updateProp({ radialBlurCenterY: v / 100 })}
                    suffix="%"
                  />
                </div>
              )}
            </div>

            <div className="border-t border-line pt-3">
              <PosterizeFpsControl
                compact
                value={layer.posterizeFps}
                onChange={(posterizeFps) => onChange(layer.id, { posterizeFps })}
              />
            </div>

            <div className="space-y-2 border-t border-line pt-3">
              <div className="label">Timing</div>
              <div className="grid grid-cols-2 gap-2">
                <SliderField
                  label="Start"
                  value={layer.start}
                  min={0}
                  max={Math.max(0, layer.end - 0.2)}
                  step={0.1}
                  onChange={(start) => onChange(layer.id, { start })}
                  format={(v) => formatTime(v, true)}
                />
                <SliderField
                  label="End"
                  value={layer.end}
                  min={Math.min(maxEnd, layer.start + 0.2)}
                  max={maxEnd}
                  step={0.1}
                  onChange={(end) => onChange(layer.id, { end })}
                  format={(v) => formatTime(v, true)}
                />
              </div>
            </div>
          </div>
        )}

        {tab === "color" && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="label">Look Presets</span>
              <div className="grid grid-cols-3 gap-1">
                {COLOR_FILTER_PRESETS.map((preset) => {
                  const active = color.preset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        updateProp({
                          color: {
                            preset: preset.id,
                            ...preset.grade,
                          },
                        })
                      }
                      className={`focus-ring rounded-md border py-1.5 text-[10.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                        active
                          ? "border-accent bg-accent text-accent-ink"
                          : "border-line bg-paper text-muted hover:text-ink"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 border-t border-line pt-3">
              <SliderField
                label="Brightness"
                value={Math.round(color.brightness)}
                min={-100}
                max={100}
                step={1}
                onChange={(brightness) => updateProp({ color: { brightness } })}
              />
              <SliderField
                label="Contrast"
                value={Math.round(color.contrast)}
                min={-100}
                max={100}
                step={1}
                onChange={(contrast) => updateProp({ color: { contrast } })}
              />
              <SliderField
                label="Saturation"
                value={Math.round(color.saturation)}
                min={-100}
                max={100}
                step={1}
                onChange={(saturation) => updateProp({ color: { saturation } })}
              />
              <SliderField
                label="Temperature"
                value={Math.round(color.temperature)}
                min={-100}
                max={100}
                step={1}
                onChange={(temperature) => updateProp({ color: { temperature } })}
              />
              <SliderField
                label="Fade"
                value={Math.round(color.fade)}
                min={0}
                max={100}
                step={1}
                onChange={(fade) => updateProp({ color: { fade } })}
                suffix="%"
              />
            </div>

            <div className="space-y-2 border-t border-line pt-3">
              <span className="label">Finishing</span>
              <SliderField
                label="Vignette"
                value={Math.round(color.vignette)}
                min={0}
                max={100}
                step={1}
                onChange={(vignette) => updateProp({ color: { vignette } })}
                suffix="%"
              />
              <SliderField
                label="Film Grain"
                value={Math.round(color.grain)}
                min={0}
                max={100}
                step={1}
                onChange={(grain) => updateProp({ color: { grain } })}
                suffix="%"
              />
            </div>
          </div>
        )}

        {tab === "keys" && (
          <div className="space-y-3">
            <PremiereKeyframeLane
              label="Adjustment Keyframes"
              rangeStart={layer.start}
              rangeEnd={Math.max(layer.start + 0.1, layer.end)}
              currentTime={clamp(time, layer.start, layer.end)}
              keyframes={sortedKfs.map((kf) => ({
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
              onUpdateTimes={batchUpdateAdjTimes}
              onUpdateEasing={batchUpdateAdjEasing}
              onDeleteIds={batchDeleteAdj}
              onSeek={onSeek}
              onToggleKeyframe={toggleKeyframeAtPlayhead}
              isAtKeyframe={Boolean(activeKf)}
            />

            {activeSeg.target && (
              <div className="border-t border-line pt-2.5">
                <EasingGraphEditor
                  easing={activeSeg.target.easing ?? "ease-in-out"}
                  bezier={activeSeg.target.bezier}
                  segmentLabel={activeSeg.label}
                  onChange={(easing, bezier) =>
                    updateKeyframeEasing(activeSeg.target!.id, easing, bezier)
                  }
                  onApplyAll={(easing, bezier) =>
                    onChange(layer.id, {
                      keyframes: sortedKfs.map((k) => ({ ...k, easing, bezier })),
                    })
                  }
                />
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-1.5 border-t border-line pt-3">
          <button
            type="button"
            onClick={() => onDuplicate(layer.id)}
            className="focus-ring h-8 rounded-lg border border-line bg-surface text-[11px] font-semibold text-ink transition hover:border-accent cursor-pointer"
          >
            Duplicate
          </button>
          <button
            type="button"
            onClick={() => onDelete(layer.id)}
            className="focus-ring inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-red-500/25 bg-red-500/5 text-[11px] font-semibold text-red-600 transition hover:bg-red-500/15 dark:text-red-300 cursor-pointer"
          >
            <TrashIcon className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      </div>
    </Panel>
  );
}
