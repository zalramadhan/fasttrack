"use client";

import { useMemo } from "react";
import { applyEasing, EASING_OPTIONS, type KeyframeEasing } from "@/lib/types";

function curvePath(easing: KeyframeEasing, w = 28, h = 18): string {
  const steps = 20;
  const padY = 4;
  const usableH = h - padY * 2;
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const v = applyEasing(t, easing);
    const x = (t * w).toFixed(2);
    const y = (h - padY - v * usableH).toFixed(2);
    pts.push(`${i === 0 ? "M" : "L"}${x} ${y}`);
  }
  return pts.join(" ");
}

export function EasingCurveGlyph({
  easing,
  className = "h-4 w-6",
}: {
  easing: KeyframeEasing;
  className?: string;
}) {
  const d = useMemo(() => curvePath(easing), [easing]);
  return (
    <svg
      viewBox="0 0 28 18"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path d="M0 14H28" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
      <path d="M0 4H28" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
      <path
        d={d}
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function EasingPicker({
  value = "ease-in-out",
  onChange,
  label = "Easing Curve",
}: {
  value?: KeyframeEasing;
  onChange: (easing: KeyframeEasing) => void;
  label?: string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-semibold text-muted">{label}</span>
        <span className="text-[10px] font-semibold text-ink">
          {EASING_OPTIONS.find((opt) => opt.id === value)?.label ?? value}
        </span>
      </div>
      <div className="grid grid-cols-5 gap-1">
        {EASING_OPTIONS.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              title={opt.label}
              className={`focus-ring flex flex-col items-center justify-center gap-0.5 rounded-md border px-1 py-1 text-[9.5px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                active
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
              }`}
            >
              <EasingCurveGlyph easing={opt.id} className="h-3.5 w-6" />
              <span className="truncate leading-none">{opt.shortLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function EasingSelectCompact({
  value = "ease-in-out",
  onChange,
}: {
  value?: KeyframeEasing;
  onChange: (easing: KeyframeEasing) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <EasingCurveGlyph easing={value} className="h-3.5 w-6 shrink-0 text-accent" />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as KeyframeEasing)}
        aria-label="Easing curve"
        className="focus-ring h-6 min-w-0 flex-1 rounded-md border border-line bg-surface px-1.5 text-[10px] font-semibold text-ink cursor-pointer"
      >
        {EASING_OPTIONS.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}
