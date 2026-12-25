"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { drawTextLayer, layerAnimation } from "@/lib/render";
import {
  isLoopEffect,
  isTickerEffect,
  TYPE_ANIMATIONS,
  type AnimationCategory,
} from "@/lib/text-animations";
import type { TextAnimation, TextLayer } from "@/lib/types";

export type AnimationMode = "enter" | "exit" | "loop";
type FilterKey = "all" | AnimationCategory;

type AnimationOption = {
  value: TextAnimation;
  label: string;
  short: string;
  category: "basic" | AnimationCategory;
};

const BASIC_OPTIONS: AnimationOption[] = [
  { value: "none", label: "None", short: "None", category: "basic" },
  { value: "fade", label: "Fade", short: "Fade", category: "basic" },
  { value: "pop", label: "Pop", short: "Pop", category: "motion" },
  { value: "slide", label: "Slide", short: "Slide", category: "motion" },
];

const CREATIVE_NON_LOOP: AnimationOption[] = TYPE_ANIMATIONS.filter((a) => !a.loop).map((a) => ({
  value: a.value,
  label: a.label,
  short: a.short,
  category: a.category,
}));

const ENTER_OPTIONS: AnimationOption[] = [...BASIC_OPTIONS, ...CREATIVE_NON_LOOP];
const EXIT_OPTIONS: AnimationOption[] = [...BASIC_OPTIONS, ...CREATIVE_NON_LOOP];

const LOOP_OPTIONS: AnimationOption[] = [
  { value: "none", label: "None", short: "None", category: "basic" },
  ...TYPE_ANIMATIONS.filter((a) => a.loop).map((a) => ({
    value: a.value,
    label: a.label,
    short: a.short,
    category: a.category,
  })),
];

function isDarkHex(hex: string): boolean {
  const clean = (hex || "#ffffff").replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.28;
}

function sampleWord(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "FAST";
  const words = clean.split(" ");
  if (words.length >= 2 && words[0].length + words[1].length + 1 <= 10) {
    return `${words[0]} ${words[1]}`;
  }
  const first = words[0];
  return first.length > 9 ? first.slice(0, 8) : first;
}

function multiWordSample(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const words = clean.split(" ").filter(Boolean);
  if (words.length >= 2) {
    const pair = `${words[0]} ${words[1]}`;
    return pair.length <= 12 ? pair : `${words[0].slice(0, 5)} ${words[1].slice(0, 5)}`;
  }
  return "HEY YOU";
}

// Exact 16:9 logical canvas size (scaled via textScale inside lib/render.ts)
const LOGICAL_W = 320;
const LOGICAL_H = 180;
const DISPLAY_W = 192;
const DISPLAY_H = 108;

type Props = {
  mode: AnimationMode;
  layer: TextLayer;
  activeValue: TextAnimation;
  onSelect: (effect: TextAnimation) => void;
};

export default function AnimationPreviewGrid({ mode, layer, activeValue, onSelect }: Props) {
  const { lang } = useI18n();
  const isId = lang === "id";
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasMapRef = useRef(new Map<TextAnimation, HTMLCanvasElement>());
  const visibleSetRef = useRef(new Set<TextAnimation>());
  const [hovered, setHovered] = useState<TextAnimation | null>(null);
  const [category, setCategory] = useState<FilterKey>("all");

  const allOptions = useMemo(() => {
    if (mode === "exit") return EXIT_OPTIONS;
    if (mode === "loop") return LOOP_OPTIONS;
    return ENTER_OPTIONS;
  }, [mode]);

  const options = useMemo(() => {
    if (mode === "loop" || category === "all") return allOptions;
    return allOptions.filter(
      (opt) => opt.value === "none" || opt.category === category,
    );
  }, [allOptions, mode, category]);

  const sample = useMemo(() => sampleWord(layer.text), [layer.text]);
  const twoWord = useMemo(() => multiWordSample(layer.text), [layer.text]);
  const darkText = useMemo(() => isDarkHex(layer.color), [layer.color]);

  // Keep a base layer template tuned for legible mini-canvas previews.
  const basePreviewLayer = useMemo<TextLayer>(
    () => ({
      ...layer,
      text: sample,
      x: 0.5,
      y: 0.5,
      maxWidth: 0.92,
      fontSize: 310,
      fontWeight: Math.max(600, layer.fontWeight || 700),
      letterSpacing: clampSpacing(layer.letterSpacing),
      lineHeight: 1.05,
      align: "center",
      rotation: 0,
      bgOpacity: 0,
      shadowBlur: 0,
      outlineWidth: Math.min(layer.outlineWidth, 12),
      keyframes: undefined,
      hidden: false,
      start: 0,
      end: 10,
    }),
    [layer, sample],
  );

  // Observe visible cards so offscreen canvases don't burn CPU on mobile.
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const set = visibleSetRef.current;
    set.clear();

    if (typeof IntersectionObserver === "undefined") {
      options.forEach((opt) => set.add(opt.value));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const val = (entry.target as HTMLElement).dataset.anim as TextAnimation | undefined;
          if (!val) continue;
          if (entry.isIntersecting) set.add(val);
          else set.delete(val);
        }
      },
      { root: null, rootMargin: "120px" },
    );

    const nodes = root.querySelectorAll("[data-anim]");
    nodes.forEach((node) => {
      const val = (node as HTMLElement).dataset.anim as TextAnimation | undefined;
      if (val) set.add(val);
      observer.observe(node);
    });

    return () => observer.disconnect();
  }, [options]);

  // Single shared animation loop (~28fps) for all visible preview thumbnails.
  useEffect(() => {
    let raf = 0;
    let lastDraw = 0;
    const startedAt = performance.now();

    const drawOne = (opt: AnimationOption, nowSec: number) => {
      const canvas = canvasMapRef.current.get(opt.value);
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = darkText ? "#eceee7" : "#111311";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(canvas.width / LOGICAL_W, canvas.height / LOGICAL_H);

      const previewDur =
        mode === "loop"
          ? 2.4
          : Math.min(1.05, Math.max(0.55, layer.animDuration || 0.65));

      const needsTwoWords =
        opt.value === "word-mask" ||
        opt.value === "word-pop" ||
        opt.value === "karaoke-highlight";

      const cardText =
        opt.value === "line-mask"
          ? `${sample}\nNEXT`
          : opt.value === "marquee"
            ? `${sample} ·`
            : needsTwoWords
              ? twoWord
              : sample;

      const cardFontSize =
        opt.value === "line-mask"
          ? 220
          : opt.value === "vertical-ticker"
            ? 210
            : opt.value === "diagonal-ticker"
              ? 195
              : isTickerEffect(opt.value)
                ? 250
                : opt.value === "zoom-out" || opt.value === "drop-in"
                  ? 255
                  : needsTwoWords
                    ? 245
                    : 300;

      let localTime = 0;
      let previewLayer: TextLayer;

      if (opt.value === "none") {
        previewLayer = {
          ...basePreviewLayer,
          text: cardText,
          fontSize: cardFontSize,
          enter: "none",
          exit: "none",
          animDuration: previewDur,
          start: 0,
          end: 10,
        };
        localTime = 1;
      } else if (mode === "loop" || isLoopEffect(opt.value)) {
        previewLayer = {
          ...basePreviewLayer,
          text: cardText,
          fontSize: cardFontSize,
          enter: opt.value,
          exit: "none",
          animDuration: previewDur,
          loopSpeed: layer.loopSpeed ?? 1,
          start: 0,
          end: 999,
        };
        localTime = nowSec;
      } else if (mode === "exit") {
        const idx = options.findIndex((o) => o.value === opt.value);
        const holdBefore = 0.45;
        const holdAfter = 0.35;
        const cycle = holdBefore + previewDur + holdAfter;
        const phase = (nowSec + idx * 0.06) % cycle;
        if (phase > holdBefore + previewDur) {
          ctx.restore();
          return;
        }
        previewLayer = {
          ...basePreviewLayer,
          text: cardText,
          fontSize: cardFontSize,
          enter: "none",
          exit: opt.value,
          exitEasing: layer.exitEasing,
          exitBezier: layer.exitBezier,
          animDuration: previewDur,
          start: 0,
          end: holdBefore + previewDur,
        };
        localTime = Math.min(phase, holdBefore + previewDur);
      } else {
        const idx = options.findIndex((o) => o.value === opt.value);
        const hold = 0.55;
        const cycle = previewDur + hold;
        const phase = (nowSec + idx * 0.06) % cycle;
        previewLayer = {
          ...basePreviewLayer,
          text: cardText,
          fontSize: cardFontSize,
          enter: opt.value,
          enterEasing: layer.enterEasing,
          enterBezier: layer.enterBezier,
          exit: "none",
          animDuration: previewDur,
          start: 0,
          end: 10,
        };
        localTime = phase;
      }

      const anim = layerAnimation(previewLayer, localTime, LOGICAL_H);
      drawTextLayer(ctx, previewLayer, LOGICAL_W, LOGICAL_H, 1, anim);
      ctx.restore();
    };

    const tick = (ts: number) => {
      if (ts - lastDraw >= 34) {
        lastDraw = ts;
        const nowSec = (ts - startedAt) / 1000;
        for (const opt of options) {
          if (
            visibleSetRef.current.has(opt.value) ||
            opt.value === hovered ||
            opt.value === activeValue
          ) {
            drawOne(opt, nowSec);
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    options,
    basePreviewLayer,
    mode,
    layer.animDuration,
    layer.enterEasing,
    layer.enterBezier,
    layer.exitEasing,
    layer.exitBezier,
    layer.loopSpeed,
    sample,
    twoWord,
    darkText,
    hovered,
    activeValue,
  ]);

  const filterChips: { value: FilterKey; label: string }[] = [
    { value: "all", label: isId ? "Semua" : "All" },
    { value: "reveal", label: "Reveal" },
    { value: "motion", label: isId ? "Gerak" : "Motion" },
    { value: "glitch", label: "Glitch" },
  ];

  return (
    <div className="space-y-2">
      {mode !== "loop" && (
        <div
          role="tablist"
          aria-label={isId ? "Filter kategori animasi" : "Filter animation category"}
          className="flex items-center gap-1 border-b border-line pb-2"
        >
          {filterChips.map((chip) => {
            const active = category === chip.value;
            return (
              <button
                key={chip.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(chip.value)}
                className={`focus-ring rounded-md px-2 py-1 text-[10px] font-semibold transition cursor-pointer ${
                  active
                    ? "bg-accent/15 text-accent"
                    : "text-muted hover:bg-ink/[0.04] hover:text-ink"
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      )}

      <div ref={containerRef} className="grid grid-cols-3 gap-1.5">
        {options.map((opt) => {
          const active = activeValue === opt.value;
          return (
            <button
              key={`${mode}-${opt.value}`}
              type="button"
              data-anim={opt.value}
              title={opt.label}
              onMouseEnter={() => setHovered(opt.value)}
              onMouseLeave={() => setHovered((prev) => (prev === opt.value ? null : prev))}
              onClick={() => onSelect(opt.value)}
              className={`focus-ring group relative flex flex-col overflow-hidden rounded-[9px] text-left transition cursor-pointer ${
                active
                  ? "bg-accent/12 ring-1 ring-accent"
                  : "bg-paper/70 hover:bg-ink/[0.05] ring-1 ring-line"
              }`}
            >
              <div className="relative aspect-[16/9] w-full overflow-hidden bg-stage">
                <canvas
                  ref={(el) => {
                    if (el) canvasMapRef.current.set(opt.value, el);
                    else canvasMapRef.current.delete(opt.value);
                  }}
                  width={DISPLAY_W}
                  height={DISPLAY_H}
                  className="block h-full w-full"
                />
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent shadow-[0_0_6px_rgba(195,243,107,0.85)]"
                  />
                )}
              </div>
              <span
                className={`truncate px-1.5 py-1 text-center text-[9.5px] font-semibold leading-tight ${
                  active ? "text-accent" : "text-ink/85 group-hover:text-ink"
                }`}
              >
                {opt.short}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function clampSpacing(val: number): number {
  return Math.max(-4, Math.min(8, val * 0.4));
}
