"use client";

import { useMemo, useState } from "react";
import {
  MOTION_PRESETS,
  type MotionPreset,
  type MotionPresetCategory,
  type MotionPresetSpan,
} from "@/lib/motion-presets";
import { EasingCurveGlyph } from "./EasingPicker";
import { RotateCcw, Sparkles } from "lucide-react";

const CATEGORY_TABS: { id: MotionPresetCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "essential", label: "Essential" },
  { id: "cinematic", label: "Cinematic" },
  { id: "impact", label: "Impact" },
];

const SPAN_OPTIONS: { id: MotionPresetSpan; label: string }[] = [
  { id: "full", label: "Full" },
  { id: "in", label: "In" },
  { id: "out", label: "Out" },
];

export default function MotionPresetPicker({
  activePresetId,
  hasKeyframes,
  onApply,
  onClear,
}: {
  activePresetId?: string | null;
  hasKeyframes: boolean;
  onApply: (preset: MotionPreset, span: MotionPresetSpan) => void;
  onClear: () => void;
}) {
  const [category, setCategory] = useState<MotionPresetCategory>("all");
  const [span, setSpan] = useState<MotionPresetSpan>("full");

  const filtered = useMemo(
    () =>
      category === "all"
        ? MOTION_PRESETS
        : MOTION_PRESETS.filter((p) => p.category === category),
    [category],
  );

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink">
          <Sparkles className="h-3.5 w-3.5 text-accent" />
          Motion Presets
        </span>
        {hasKeyframes && (
          <button
            type="button"
            onClick={onClear}
            className="focus-ring inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-muted transition hover:text-ink cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-2.5 w-2.5" /> Clear
          </button>
        )}
      </div>

      {/* Category & span selector */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-0.5 rounded-md border border-line bg-paper p-0.5">
          {CATEGORY_TABS.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`focus-ring h-6 rounded px-1.5 text-[9.5px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  active ? "bg-surface text-ink shadow-xs" : "text-muted hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-0.5 rounded-md border border-line bg-paper p-0.5">
          {SPAN_OPTIONS.map((opt) => {
            const active = span === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSpan(opt.id)}
                className={`focus-ring h-6 rounded px-1.5 text-[9.5px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  active ? "bg-accent text-accent-ink" : "text-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact preset grid */}
      <div className="grid max-h-[210px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
        {filtered.map((preset) => {
          const active = activePresetId === preset.id;
          const tailEasing = preset.stops[preset.stops.length - 1]?.easing ?? "ease-in-out";
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApply(preset, span === "full" ? preset.defaultSpan : span)}
              title={preset.description}
              className={`focus-ring flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-left transition cursor-pointer ${
                active
                  ? "border-accent bg-accent/12 text-ink"
                  : "border-line bg-paper/55 text-ink hover:border-line-strong hover:bg-surface"
              }`}
            >
              <div className="min-w-0">
                <div className="truncate text-[10.5px] font-semibold leading-tight">
                  {preset.label}
                </div>
                <div className="truncate text-[9px] text-muted">{preset.category}</div>
              </div>
              <EasingCurveGlyph
                easing={tailEasing}
                className={`h-3.5 w-6 shrink-0 ${active ? "text-accent" : "text-muted"}`}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
