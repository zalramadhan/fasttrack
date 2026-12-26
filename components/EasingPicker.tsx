"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  applyEasing,
  EASING_BEZIER_PRESETS,
  EASING_FAMILIES,
  EASING_OPTIONS,
  formatEasingLabel,
  normalizeEasingName,
  shortEasingVariant,
  type BezierCurve,
  type KeyframeEasing,
} from "@/lib/types";
import { ChevronDown, X } from "lucide-react";

function curvePath(easing: KeyframeEasing, bezier?: BezierCurve, w = 28, h = 18): string {
  const canon = normalizeEasingName(easing);
  const padY = 4;
  const usableH = h - padY * 2;
  if (canon === "hold") {
    const y0 = (h - padY).toFixed(2);
    const y1 = padY.toFixed(2);
    return `M0 ${y0} L${w.toFixed(2)} ${y0} L${w.toFixed(2)} ${y1}`;
  }
  const steps = 32;
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const v = applyEasing(t, canon, bezier);
    const x = (t * w).toFixed(2);
    // Clamp gently so extreme Elastic overshoot stays inside glyph viewBox.
    const clampedV = Math.max(-0.45, Math.min(1.45, v));
    const y = (h - padY - clampedV * usableH).toFixed(2);
    pts.push(`${i === 0 ? "M" : "L"}${x} ${y}`);
  }
  return pts.join(" ");
}

export function EasingCurveGlyph({
  easing,
  bezier,
  className = "h-4 w-6",
}: {
  easing: KeyframeEasing;
  bezier?: BezierCurve;
  className?: string;
}) {
  const d = useMemo(() => curvePath(easing, bezier), [easing, bezier]);
  return (
    <svg
      viewBox="0 -2 28 22"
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

/**
 * 3-column easings.net-style curve catalog: Linear / Hold / Custom header row,
 * followed by all 10 families grouped into [In | Out | InOut] columns.
 */
export function EasingsNetGrid({
  value = "easeInOutCubic",
  bezier,
  onSelect,
  compact = false,
  maxHeightClass = "",
  showNames = false,
}: {
  value?: KeyframeEasing;
  bezier?: BezierCurve;
  onSelect: (easing: KeyframeEasing, bezier?: BezierCurve) => void;
  compact?: boolean;
  maxHeightClass?: string;
  showNames?: boolean;
}) {
  const activeCanon = normalizeEasingName(value);

  const pick = (id: KeyframeEasing) => {
    const preset = EASING_BEZIER_PRESETS[id];
    onSelect(id, preset ? ([...preset] as BezierCurve) : id === "custom" ? bezier : undefined);
  };

  const baseModes: { id: KeyframeEasing; label: string }[] = [
    { id: "linear", label: "Linear" },
    { id: "hold", label: "Hold" },
    { id: "custom", label: "Custom" },
  ];

  return (
    <div className="space-y-1.5">
      {/* Base modes: Linear · Hold · Custom Bézier */}
      <div className="grid grid-cols-3 gap-1">
        {baseModes.map((mode) => {
          const active = activeCanon === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              onClick={() => pick(mode.id)}
              className={`focus-ring flex items-center justify-center gap-1.5 rounded-md border px-1.5 py-1 text-[10px] font-semibold transition cursor-pointer whitespace-nowrap ${
                active
                  ? mode.id === "hold"
                    ? "border-amber-400 bg-amber-400/15 text-amber-300"
                    : "border-accent bg-accent/15 text-accent"
                  : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
              }`}
            >
              <EasingCurveGlyph
                easing={mode.id}
                bezier={mode.id === "custom" ? bezier : undefined}
                className="h-3 w-4 shrink-0"
              />
              <span>{mode.label}</span>
            </button>
          );
        })}
      </div>

      {/* Column headers */}
      <div className={`grid items-center gap-1 px-0.5 text-[9px] font-mono text-muted ${compact ? "grid-cols-[44px_1fr_1fr_1fr]" : "grid-cols-[50px_1fr_1fr_1fr]"}`}>
        <span />
        <span className="text-center">In</span>
        <span className="text-center">Out</span>
        <span className="text-center">InOut</span>
      </div>

      {/* 10 families × [In, Out, InOut] grid */}
      <div className={`space-y-1 overflow-y-auto pr-0.5 ${maxHeightClass}`}>
        {EASING_FAMILIES.map((row) => (
          <div
            key={row.family}
            className={`grid items-center gap-1 ${compact ? "grid-cols-[44px_1fr_1fr_1fr]" : "grid-cols-[50px_1fr_1fr_1fr]"}`}
          >
            <span className="truncate text-[9.5px] font-semibold text-muted">{row.title}</span>
            {row.items.map((id) => {
              const active = activeCanon === id;
              const variant = shortEasingVariant(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => pick(id)}
                  title={id}
                  aria-label={id}
                  className={`focus-ring flex flex-col items-center justify-center gap-0.5 rounded-md border px-1 py-1 transition cursor-pointer whitespace-nowrap ${
                    active
                      ? "border-accent bg-accent/15 text-accent shadow-[0_0_0_1px_rgba(34,211,238,0.2)]"
                      : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
                  }`}
                >
                  <EasingCurveGlyph
                    easing={id}
                    bezier={EASING_BEZIER_PRESETS[id]}
                    className={compact ? "h-3 w-5" : "h-3.5 w-6"}
                  />
                  {showNames ? (
                    <span className="truncate font-mono text-[8.5px] leading-none">{id.replace("ease", "")}</span>
                  ) : (
                    <span className="text-[8.5px] font-medium leading-none opacity-80">{variant}</span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Compact button that opens the full 30-curve easings.net picker modal (ideal for Animate In/Out). */
export function EasingControlButton({
  label,
  value = "easeOutCubic",
  bezier,
  onChange,
}: {
  label: string;
  value?: KeyframeEasing;
  bezier?: BezierCurve;
  onChange: (easing: KeyframeEasing, bezier?: BezierCurve) => void;
}) {
  const [open, setOpen] = useState(false);
  const activeLabel = formatEasingLabel(value);

  return (
    <div className="space-y-1">
      <span className="block text-[10.5px] font-medium text-muted">{label}</span>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="focus-ring flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 text-left transition hover:border-accent/70 cursor-pointer"
      >
        <span className="flex min-w-0 items-center gap-2">
          <EasingCurveGlyph easing={value} bezier={bezier} className="h-3.5 w-5 shrink-0 text-accent" />
          <span className="truncate font-mono text-[11px] font-semibold text-ink">{activeLabel}</span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[440px] space-y-3 rounded-xl border border-line-strong bg-surface p-4 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
                <div>
                  <h3 className="text-[13px] font-semibold text-ink">{label}</h3>
                  <p className="font-mono text-[10.5px] text-muted">{activeLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Tutup"
                  className="focus-ring grid h-7 w-7 place-items-center rounded-lg border border-line bg-paper text-muted transition hover:text-ink cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <EasingsNetGrid
                value={value}
                bezier={bezier}
                maxHeightClass="max-h-[380px]"
                showNames
                onSelect={(nextEasing, nextBezier) => {
                  onChange(nextEasing, nextBezier);
                  setOpen(false);
                }}
              />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

export default function EasingPicker({
  value = "easeInOutCubic",
  bezier,
  onChange,
  label = "Easing Curve",
}: {
  value?: KeyframeEasing;
  bezier?: BezierCurve;
  onChange: (easing: KeyframeEasing, bezier?: BezierCurve) => void;
  label?: string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-semibold text-muted">{label}</span>
        <span className="font-mono text-[10px] font-semibold text-ink">
          {formatEasingLabel(value)}
        </span>
      </div>
      <EasingsNetGrid
        compact
        value={value}
        bezier={bezier}
        maxHeightClass="max-h-[210px]"
        onSelect={onChange}
      />
    </div>
  );
}

export function EasingSelectCompact({
  value = "easeInOutCubic",
  bezier,
  onChange,
}: {
  value?: KeyframeEasing;
  bezier?: BezierCurve;
  onChange: (easing: KeyframeEasing, bezier?: BezierCurve) => void;
}) {
  const activeCanon = normalizeEasingName(value);
  return (
    <div className="flex items-center gap-1.5">
      <EasingCurveGlyph easing={activeCanon} bezier={bezier} className="h-3.5 w-6 shrink-0 text-accent" />
      <select
        value={activeCanon}
        onChange={(e) => {
          const next = e.target.value as KeyframeEasing;
          const preset = EASING_BEZIER_PRESETS[next] ?? EASING_OPTIONS.find((o) => o.id === next)?.bezier;
          onChange(next, preset);
        }}
        aria-label="Easing curve"
        className="focus-ring h-6 min-w-0 flex-1 rounded-md border border-line bg-surface px-1.5 font-mono text-[10px] font-semibold text-ink cursor-pointer"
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
