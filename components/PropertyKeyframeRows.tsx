"use client";

import { useMemo, useRef, type PointerEvent as ReactPointerEvent } from "react";
import {
  getKeyframePropEasing,
  keyframeHasProp,
  type BezierCurve,
  type KeyframeEasing,
  type PropertyEasingMap,
  type TransformPropKey,
} from "@/lib/types";
import { clamp, formatTime } from "@/lib/format";
import { Diamond } from "lucide-react";

export type PropKeyframeItem = {
  id: string;
  time: number;
  x: number;
  y: number;
  scale: number;
  rotation?: number;
  opacity: number;
  easing?: KeyframeEasing;
  bezier?: BezierCurve;
  props?: TransformPropKey[];
  propEasing?: PropertyEasingMap;
};

export type PropRowConfig = {
  key: TransformPropKey;
  label: string;
  color: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
};

const MATCH_TOL = 0.08;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export default function PropertyKeyframeRows({
  rows,
  keyframes,
  rangeStart,
  rangeEnd,
  currentTime,
  activeProp,
  activeSegmentEndId,
  onSelectProp,
  onSelectSegmentEndId,
  onTogglePropKeyframe,
  onChangePropValue,
  onUpdateKeyframeTime,
  onSeek,
}: {
  rows: PropRowConfig[];
  keyframes: PropKeyframeItem[];
  rangeStart: number;
  rangeEnd: number;
  currentTime: number;
  activeProp: TransformPropKey;
  activeSegmentEndId: string | null;
  onSelectProp: (prop: TransformPropKey) => void;
  onSelectSegmentEndId: (id: string | null) => void;
  onTogglePropKeyframe: (prop: TransformPropKey) => void;
  onChangePropValue: (prop: TransformPropKey, value: number) => void;
  onUpdateKeyframeTime: (id: string, time: number) => void;
  onSeek?: (time: number) => void;
}) {
  const safeStart = Number.isFinite(rangeStart) ? rangeStart : 0;
  const safeEnd = Math.max(safeStart + 0.1, Number.isFinite(rangeEnd) ? rangeEnd : safeStart + 0.1);
  const span = safeEnd - safeStart;
  const playheadPct = clamp(((currentTime - safeStart) / span) * 100, 0, 100);
  const sorted = useMemo(() => [...keyframes].sort((a, b) => a.time - b.time), [keyframes]);

  const dragRef = useRef<{
    id: string;
    trackEl: HTMLDivElement;
    moved: boolean;
    origTime: number;
  } | null>(null);

  function handleDiamondDown(
    kf: PropKeyframeItem,
    prop: TransformPropKey,
    e: ReactPointerEvent<HTMLButtonElement>,
  ) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const trackEl = e.currentTarget.parentElement as HTMLDivElement | null;
    if (!trackEl) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    onSelectProp(prop);
    onSelectSegmentEndId(kf.id);
    dragRef.current = { id: kf.id, trackEl, moved: false, origTime: kf.time };
  }

  function handleDiamondMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = drag.trackEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const nextTime = round2(safeStart + ratio * span);
    if (Math.abs(nextTime - drag.origTime) > 0.01) {
      drag.moved = true;
    }
    onUpdateKeyframeTime(drag.id, nextTime);
  }

  function handleDiamondUp(kf: PropKeyframeItem, e: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (!drag.moved) {
      onSeek?.(kf.time);
    }
    dragRef.current = null;
  }

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-[#0d1016]">
      {/* Shared mini time ruler */}
      <div className="flex items-center border-b border-white/[0.08] bg-white/[0.03] px-2 py-1">
        <span className="w-[104px] shrink-0 text-[8.5px] font-semibold uppercase tracking-[0.08em] text-white/45">
          Properti
        </span>
        <div
          onPointerDown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0) return;
            const ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
            onSeek?.(round2(safeStart + ratio * span));
          }}
          className="relative flex flex-1 cursor-ew-resize items-center justify-between font-mono text-[8.5px] tabular-nums text-white/40"
        >
          <span>{formatTime(safeStart, true)}</span>
          <span>{formatTime(safeEnd, true)}</span>
          <div
            className="pointer-events-none absolute -top-1 -bottom-1 w-px bg-accent"
            style={{ left: `${playheadPct}%` }}
          />
        </div>
      </div>

      {/* Per-property rows */}
      <div className="divide-y divide-white/[0.06]">
        {rows.map((row) => {
          const propKfs = sorted.filter((k) => keyframeHasProp(k, row.key));
          const isAtKf = propKfs.some((k) => Math.abs(k.time - currentTime) <= MATCH_TOL);
          const isActiveRow = activeProp === row.key;
          return (
            <div
              key={row.key}
              onClick={() => onSelectProp(row.key)}
              className={`flex items-center gap-1.5 px-2 py-1.5 transition cursor-pointer ${
                isActiveRow ? "bg-accent/[0.08]" : "hover:bg-white/[0.025]"
              }`}
            >
              {/* Label + mini diamond toggle */}
              <div className="flex w-[104px] shrink-0 items-center justify-between gap-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: row.color }}
                  />
                  <span className={`truncate text-[9.5px] font-semibold ${isActiveRow ? "text-white" : "text-white/75"}`}>
                    {row.label}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectProp(row.key);
                    onTogglePropKeyframe(row.key);
                  }}
                  title={isAtKf ? `Hapus keyframe ${row.label}` : `Tambah keyframe ${row.label}`}
                  className={`focus-ring grid h-4 w-4 shrink-0 place-items-center rounded transition cursor-pointer ${
                    isAtKf
                      ? "bg-accent text-accent-ink"
                      : "text-white/40 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Diamond className="h-2.5 w-2.5 fill-current" />
                </button>
              </div>

              {/* Mini diamond lane for this property */}
              <div className="relative h-5 flex-1">
                <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/10" />
                {propKfs.slice(0, -1).map((a, idx) => {
                  const b = propKfs[idx + 1];
                  const leftPct = clamp(((a.time - safeStart) / span) * 100, 0, 100);
                  const rightPct = clamp(((b.time - safeStart) / span) * 100, 0, 100);
                  const segEasing = getKeyframePropEasing(b, row.key).easing;
                  const isHold = segEasing === "hold";
                  return (
                    <span
                      key={`${a.id}_${b.id}`}
                      style={{
                        left: `${leftPct}%`,
                        width: `${Math.max(1, rightPct - leftPct)}%`,
                        backgroundColor: isHold ? undefined : row.color,
                        borderColor: isHold ? row.color : undefined,
                        opacity: isActiveRow ? 0.8 : 0.45,
                      }}
                      className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${
                        isHold ? "border-t-2 border-dashed" : "h-[2px] rounded-full"
                      }`}
                    />
                  );
                })}
                {/* Playhead line */}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-px bg-accent/80"
                  style={{ left: `${playheadPct}%` }}
                />
                {propKfs.map((kf) => {
                  const pct = clamp(((kf.time - safeStart) / span) * 100, 0, 100);
                  const isSelected = isActiveRow && activeSegmentEndId === kf.id;
                  const isHold = getKeyframePropEasing(kf, row.key).easing === "hold";
                  return (
                    <button
                      key={`${row.key}_${kf.id}`}
                      type="button"
                      onPointerDown={(e) => handleDiamondDown(kf, row.key, e)}
                      onPointerMove={handleDiamondMove}
                      onPointerUp={(e) => handleDiamondUp(kf, e)}
                      title={`${row.label} @ ${formatTime(kf.time, true)}`}
                      style={{ left: `${pct}%`, borderColor: row.color, backgroundColor: isSelected ? row.color : "#0d1016" }}
                      className={`focus-ring absolute top-1/2 z-10 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 border transition-transform cursor-ew-resize ${
                        isHold ? "rounded-[1px]" : "rotate-45"
                      } ${isSelected ? "scale-125 shadow-sm" : "hover:scale-110"}`}
                    />
                  );
                })}
              </div>

              {/* Compact live value readout + mini range scrubber */}
              <span className="w-10 shrink-0 text-right font-mono text-[9.5px] tabular-nums text-white/80">
                {row.format(row.value)}
              </span>
            </div>
          );
        })}
      </div>

      {/* Focused active property precision slider */}
      {(() => {
        const focused = rows.find((r) => r.key === activeProp) ?? rows[0];
        if (!focused) return null;
        return (
          <div className="flex items-center gap-2 border-t border-white/[0.08] bg-white/[0.02] px-2 py-1.5">
            <span className="flex shrink-0 items-center gap-1 text-[9.5px] font-semibold text-white/75">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: focused.color }} />
              {focused.label}
            </span>
            <input
              type="range"
              min={focused.min}
              max={focused.max}
              step={focused.step}
              value={focused.value}
              onChange={(e) => onChangePropValue(focused.key, Number(e.target.value))}
              className="flex-1"
            />
            <span className="w-10 shrink-0 text-right font-mono text-[9.5px] tabular-nums text-accent">
              {focused.format(focused.value)}
            </span>
          </div>
        );
      })()}
    </div>
  );
}
