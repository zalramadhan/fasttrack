"use client";

import { useMemo, useState } from "react";
import { clamp, uid } from "@/lib/format";
import {
  sampleBlurAt,
  sortBlurKeyframes,
  type BezierCurve,
  type BlurKeyframe,
  type KeyframeEasing,
} from "@/lib/types";
import EasingGraphEditor from "./EasingGraphEditor";
import PremiereKeyframeLane, { resolveActiveSegment } from "./PremiereKeyframeLane";

type Props = {
  label?: string;
  baseBlur?: number;
  blurKeyframes?: BlurKeyframe[];
  time: number;
  minTime: number;
  maxTime: number;
  onChangeBase: (blur: number) => void;
  onChangeKeyframes: (keyframes: BlurKeyframe[] | undefined) => void;
  onSeek?: (time: number) => void;
};

const MATCH_TOL = 0.08;

export default function BlurKeyframeControl({
  label = "Blur",
  baseBlur = 0,
  blurKeyframes,
  time,
  minTime,
  maxTime,
  onChangeBase,
  onChangeKeyframes,
  onSeek,
}: Props) {
  const [selectedKfIds, setSelectedKfIds] = useState<string[]>([]);
  const [activeSegEndId, setActiveSegEndId] = useState<string | null>(null);

  const safeMax = Math.max(minTime + 0.1, maxTime);
  const clampedTime = Math.round(clamp(time, minTime, safeMax) * 100) / 100;
  const sorted = useMemo(() => sortBlurKeyframes(blurKeyframes), [blurKeyframes]);
  const currentBlur = Math.round(sampleBlurAt(baseBlur, sorted, clampedTime));
  const activeKf = sorted.find((k) => Math.abs(k.time - clampedTime) <= MATCH_TOL) ?? null;
  const activeSeg = useMemo(
    () => resolveActiveSegment(sorted, activeSegEndId, clampedTime),
    [sorted, activeSegEndId, clampedTime],
  );

  function handleSliderChange(nextBlur: number) {
    if (sorted.length > 0) {
      if (activeKf) {
        onChangeKeyframes(
          sorted.map((k) => (k.id === activeKf.id ? { ...k, blur: nextBlur } : k)),
        );
      } else {
        onChangeKeyframes(
          sortBlurKeyframes([
            ...sorted,
            {
              id: uid("bkf"),
              time: clampedTime,
              blur: nextBlur,
              easing: "ease-in-out" as KeyframeEasing,
            },
          ]),
        );
      }
      return;
    }
    onChangeBase(nextBlur);
  }

  function handleToggleKf() {
    if (activeKf) {
      const next = sorted.filter((k) => k.id !== activeKf.id);
      onChangeKeyframes(next.length ? next : undefined);
      return;
    }
    onChangeKeyframes(
      sortBlurKeyframes([
        ...sorted,
        {
          id: uid("bkf"),
          time: clampedTime,
          blur: currentBlur,
          easing: "ease-in-out" as KeyframeEasing,
        },
      ]),
    );
  }

  function batchUpdateTimes(updates: Array<{ id: string; time: number }>) {
    const map = new Map(updates.map((u) => [u.id, u.time]));
    onChangeKeyframes(
      sortBlurKeyframes(
        sorted.map((k) => (map.has(k.id) ? { ...k, time: map.get(k.id)! } : k)),
      ),
    );
  }

  function batchUpdateEasing(ids: string[], easing: KeyframeEasing, bezier?: BezierCurve) {
    const idSet = new Set(ids);
    onChangeKeyframes(
      sortBlurKeyframes(
        sorted.map((k) => (idSet.has(k.id) ? { ...k, easing, bezier } : k)),
      ),
    );
  }

  function batchDelete(ids: string[]) {
    const idSet = new Set(ids);
    const next = sorted.filter((k) => !idSet.has(k.id));
    onChangeKeyframes(next.length ? next : undefined);
  }

  return (
    <div className="space-y-2">
      <PremiereKeyframeLane
        compact
        label={`${label} · ${currentBlur}px`}
        rangeStart={minTime}
        rangeEnd={safeMax}
        currentTime={clampedTime}
        keyframes={sorted.map((k) => ({
          id: k.id,
          time: k.time,
          easing: k.easing,
          bezier: k.bezier,
          label: `${Math.round(k.blur)}px`,
        }))}
        selectedIds={selectedKfIds}
        onSelectIds={setSelectedKfIds}
        activeSegmentEndId={activeSegEndId}
        onSelectSegmentEndId={setActiveSegEndId}
        onUpdateTimes={batchUpdateTimes}
        onUpdateEasing={batchUpdateEasing}
        onDeleteIds={batchDelete}
        onSeek={onSeek}
        onToggleKeyframe={handleToggleKf}
        isAtKeyframe={Boolean(activeKf)}
      />

      <input
        type="range"
        min={0}
        max={60}
        step={1}
        value={currentBlur}
        onChange={(e) => handleSliderChange(Number(e.target.value))}
      />

      {activeSeg.target && (
        <div className="border-t border-line/70 pt-2">
          <EasingGraphEditor
            compact
            label="Easing Blur"
            easing={activeSeg.target.easing ?? "ease-in-out"}
            bezier={activeSeg.target.bezier}
            segmentLabel={activeSeg.label}
            onChange={(easing, bezier) =>
              batchUpdateEasing([activeSeg.target!.id], easing, bezier)
            }
            onApplyAll={(easing, bezier) =>
              onChangeKeyframes(
                sorted.map((k) => ({ ...k, easing, bezier })),
              )
            }
          />
        </div>
      )}
    </div>
  );
}
