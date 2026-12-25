"use client";

import { clamp, formatTime, uid } from "@/lib/format";
import {
  sampleBlurAt,
  sortBlurKeyframes,
  type BlurKeyframe,
  type KeyframeEasing,
} from "@/lib/types";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DiamondIcon,
  XIcon,
} from "./icons";
import EasingGraphEditor from "./EasingGraphEditor";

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
  const safeMax = Math.max(minTime, maxTime);
  const clampedTime = Math.round(clamp(time, minTime, safeMax) * 100) / 100;
  const sorted = sortBlurKeyframes(blurKeyframes);
  const currentBlur = Math.round(sampleBlurAt(baseBlur, sorted, clampedTime));
  const activeKf = sorted.find((k) => Math.abs(k.time - clampedTime) <= MATCH_TOL) ?? null;
  const prevKf = [...sorted].reverse().find((k) => k.time < clampedTime - MATCH_TOL) ?? null;
  const nextKf = sorted.find((k) => k.time > clampedTime + MATCH_TOL) ?? null;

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

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-ink">{label}</span>
        <div className="flex items-center gap-1">
          <span className="font-mono text-[10.5px] tabular-nums text-muted">
            {currentBlur}px
          </span>
          {sorted.length > 0 && onSeek && (
            <button
              type="button"
              disabled={!prevKf}
              onClick={() => prevKf && onSeek(prevKf.time)}
              aria-label="Previous blur keyframe"
              className="focus-ring grid h-5 w-5 place-items-center rounded border border-line bg-surface text-muted hover:text-ink disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeftIcon className="h-2.5 w-2.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleKf}
            title={activeKf ? "Hapus keyframe blur" : "Tambah keyframe blur di playhead"}
            className={`focus-ring inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[9.5px] font-semibold transition cursor-pointer ${
              activeKf
                ? "border-accent bg-accent text-accent-ink"
                : "border-line bg-surface text-muted hover:border-accent hover:text-ink"
            }`}
          >
            <DiamondIcon className="h-2.5 w-2.5" filled={Boolean(activeKf)} />
            {activeKf ? "Keyed" : "Key"}
          </button>
          {sorted.length > 0 && onSeek && (
            <button
              type="button"
              disabled={!nextKf}
              onClick={() => nextKf && onSeek(nextKf.time)}
              aria-label="Next blur keyframe"
              className="focus-ring grid h-5 w-5 place-items-center rounded border border-line bg-surface text-muted hover:text-ink disabled:opacity-30 cursor-pointer"
            >
              <ChevronRightIcon className="h-2.5 w-2.5" />
            </button>
          )}
        </div>
      </div>

      <input
        type="range"
        min={0}
        max={60}
        step={1}
        value={currentBlur}
        onChange={(e) => handleSliderChange(Number(e.target.value))}
      />

      {sorted.length > 0 && (
        <div className="space-y-1.5 pt-0.5">
          {activeKf && (
            <div className="border-t border-line/70 pt-2">
              <EasingGraphEditor
                compact
                label="Easing Blur"
                easing={activeKf.easing ?? "ease-in-out"}
                bezier={activeKf.bezier}
                segmentLabel={
                  prevKf
                    ? `${formatTime(prevKf.time, true)} → ${formatTime(activeKf.time, true)}`
                    : formatTime(activeKf.time, true)
                }
                onChange={(easing, bezier) =>
                  onChangeKeyframes(
                    sorted.map((k) =>
                      k.id === activeKf.id ? { ...k, easing, bezier } : k,
                    ),
                  )
                }
                onApplyAll={(easing, bezier) =>
                  onChangeKeyframes(
                    sorted.map((k) => ({ ...k, easing, bezier })),
                  )
                }
              />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1">
            {sorted.map((kf) => {
              const isActive = activeKf?.id === kf.id;
              return (
                <span
                  key={kf.id}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9.5px] tabular-nums transition ${
                    isActive
                      ? "border-accent/60 bg-accent/15 text-accent"
                      : "border-line bg-paper text-muted"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSeek?.(kf.time)}
                    className="cursor-pointer hover:text-ink"
                  >
                    {formatTime(kf.time, true)} · {Math.round(kf.blur)}px
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = sorted.filter((k) => k.id !== kf.id);
                      onChangeKeyframes(next.length ? next : undefined);
                    }}
                    aria-label="Hapus keyframe"
                    className="opacity-65 hover:opacity-100 cursor-pointer"
                  >
                    <XIcon className="h-2.5 w-2.5" />
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
