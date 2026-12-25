"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  applyEasing,
  clampBezier,
  EASING_BEZIER_PRESETS,
  EASING_OPTIONS,
  getBezierForEasing,
  type BezierCurve,
  type KeyframeEasing,
} from "@/lib/types";
import { EasingCurveGlyph } from "./EasingPicker";
import { Maximize2, Play, RotateCcw, X } from "lucide-react";

type GraphProps = {
  easing?: KeyframeEasing;
  bezier?: BezierCurve;
  onChange: (easing: KeyframeEasing, bezier?: BezierCurve) => void;
  onApplyAll?: (easing: KeyframeEasing, bezier?: BezierCurve) => void;
  segmentLabel?: string;
  label?: string;
  compact?: boolean;
};

const Y_MIN = -0.5;
const Y_MAX = 1.5;
const Y_SPAN = Y_MAX - Y_MIN;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function CurveCanvas({
  easing,
  bezier,
  onChange,
  large = false,
  previewT,
}: {
  easing: KeyframeEasing;
  bezier?: BezierCurve;
  onChange: (easing: KeyframeEasing, bezier?: BezierCurve) => void;
  large?: boolean;
  previewT: number;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState<null | "p1" | "p2">(null);

  const vw = large ? 380 : 240;
  const vh = large ? 250 : 128;
  const padX = large ? 34 : 20;
  const padY = large ? 24 : 14;
  const plotW = vw - padX * 2;
  const plotH = vh - padY * 2;

  const toX = useCallback((x: number) => padX + x * plotW, [padX, plotW]);
  const toY = useCallback((y: number) => padY + ((Y_MAX - y) / Y_SPAN) * plotH, [padY, plotH]);

  const activeBezier = useMemo<BezierCurve>(() => {
    const resolved = getBezierForEasing(easing, bezier);
    if (resolved) return resolved;
    // Analytic curves (spring/bounce) still show draggable fallback anchors if user drags.
    return [0.42, 0, 0.58, 1];
  }, [easing, bezier]);

  const isAnalytic = easing === "spring" || easing === "bounce";

  const curvePath = useMemo(() => {
    const steps = 64;
    const pts: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const v = applyEasing(t, easing, bezier);
      const x = toX(t).toFixed(2);
      const y = toY(v).toFixed(2);
      pts.push(`${i === 0 ? "M" : "L"}${x} ${y}`);
    }
    return pts.join(" ");
  }, [easing, bezier, toX, toY]);

  const handlePointer = useCallback(
    (which: "p1" | "p2", clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const sx = ((clientX - rect.left) / rect.width) * vw;
      const sy = ((clientY - rect.top) / rect.height) * vh;
      const nx = Math.max(0, Math.min(1, (sx - padX) / plotW));
      const ny = Math.max(-0.55, Math.min(1.55, Y_MAX - ((sy - padY) / plotH) * Y_SPAN));
      const next: BezierCurve = [...activeBezier] as BezierCurve;
      if (which === "p1") {
        next[0] = round2(nx);
        next[1] = round2(ny);
      } else {
        next[2] = round2(nx);
        next[3] = round2(ny);
      }
      onChange("custom", clampBezier(next));
    },
    [activeBezier, onChange, padX, padY, plotH, plotW, vh, vw],
  );

  function startDrag(which: "p1" | "p2", e: ReactPointerEvent<SVGCircleElement>) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(which);
    handlePointer(which, e.clientX, e.clientY);
  }

  function moveDrag(which: "p1" | "p2", e: ReactPointerEvent<SVGCircleElement>) {
    if (dragging !== which) return;
    e.preventDefault();
    handlePointer(which, e.clientX, e.clientY);
  }

  function endDrag(which: "p1" | "p2", e: ReactPointerEvent<SVGCircleElement>) {
    if (dragging !== which) return;
    e.preventDefault();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setDragging(null);
  }

  const p0x = toX(0);
  const p0y = toY(0);
  const p3x = toX(1);
  const p3y = toY(1);
  const p1x = toX(activeBezier[0]);
  const p1y = toY(activeBezier[1]);
  const p2x = toX(activeBezier[2]);
  const p2y = toY(activeBezier[3]);

  const dotVal = applyEasing(previewT, easing, bezier);
  const dotX = toX(previewT);
  const dotY = toY(dotVal);

  const handleR = large ? 7.5 : 5.5;
  const hitR = large ? 14 : 11;

  return (
    <div className="relative overflow-hidden rounded-lg border border-line bg-[#0b0d12]">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${vw} ${vh}`}
        className={`block w-full select-none touch-none ${large ? "h-[240px]" : "h-[124px]"}`}
        role="img"
        aria-label="Bezier easing curve graph"
      >
        {/* Inner [0..1] unit square highlight */}
        <rect
          x={toX(0)}
          y={toY(1)}
          width={plotW}
          height={toY(0) - toY(1)}
          fill="rgba(255,255,255,0.025)"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth="1"
        />

        {/* Grid subdivisions */}
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g}>
            <line
              x1={toX(g)}
              y1={toY(1)}
              x2={toX(g)}
              y2={toY(0)}
              stroke="rgba(255,255,255,0.06)"
              strokeWidth="1"
            />
            <line
              x1={toX(0)}
              y1={toY(g)}
              x2={toX(1)}
              y2={toY(g)}
              stroke="rgba(255,255,255,0.06)"
              strokeWidth="1"
            />
          </g>
        ))}

        {/* Axis labels in wide view */}
        {large && (
          <>
            <text x={toX(0) - 8} y={toY(1) + 4} textAnchor="end" fill="rgba(255,255,255,0.4)" fontSize="10" className="font-mono">
              100%
            </text>
            <text x={toX(0) - 8} y={toY(0) + 4} textAnchor="end" fill="rgba(255,255,255,0.4)" fontSize="10" className="font-mono">
              0%
            </text>
            <text x={toX(0)} y={vh - 6} textAnchor="middle" fill="rgba(255,255,255,0.35)" fontSize="9.5" className="font-mono">
              0
            </text>
            <text x={toX(0.5)} y={vh - 6} textAnchor="middle" fill="rgba(255,255,255,0.35)" fontSize="9.5" className="font-mono">
              Time
            </text>
            <text x={toX(1)} y={vh - 6} textAnchor="middle" fill="rgba(255,255,255,0.35)" fontSize="9.5" className="font-mono">
              1
            </text>
          </>
        )}

        {/* Linear reference diagonal */}
        <line
          x1={p0x}
          y1={p0y}
          x2={p3x}
          y2={p3y}
          stroke="rgba(255,255,255,0.16)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* Tangent handle lines */}
        {!isAnalytic && (
          <>
            <line x1={p0x} y1={p0y} x2={p1x} y2={p1y} stroke="var(--accent, #22d3ee)" strokeOpacity="0.65" strokeWidth="1.5" />
            <line x1={p3x} y1={p3y} x2={p2x} y2={p2y} stroke="#f59e0b" strokeOpacity="0.65" strokeWidth="1.5" />
          </>
        )}

        {/* Evaluated easing curve */}
        <path
          d={curvePath}
          fill="none"
          stroke="var(--accent, #22d3ee)"
          strokeWidth={large ? "2.6" : "2.1"}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Endpoint anchors */}
        <circle cx={p0x} cy={p0y} r={large ? 4 : 3} fill="#e5e7eb" />
        <circle cx={p3x} cy={p3y} r={large ? 4 : 3} fill="#e5e7eb" />

        {/* Live motion dot along curve */}
        <circle
          cx={dotX}
          cy={dotY}
          r={large ? 4.5 : 3.2}
          fill="#ffffff"
          fillOpacity="0.95"
          stroke="rgba(0,0,0,0.45)"
          strokeWidth="1"
        />

        {/* Draggable control handles P1 & P2 */}
        <g className={isAnalytic ? "opacity-55" : ""}>
          <circle
            cx={p1x}
            cy={p1y}
            r={hitR}
            fill="transparent"
            className="cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => startDrag("p1", e)}
            onPointerMove={(e) => moveDrag("p1", e)}
            onPointerUp={(e) => endDrag("p1", e)}
          />
          <circle
            cx={p1x}
            cy={p1y}
            r={handleR}
            fill="#0b0d12"
            stroke="var(--accent, #22d3ee)"
            strokeWidth="2"
            className="pointer-events-none"
          />

          <circle
            cx={p2x}
            cy={p2y}
            r={hitR}
            fill="transparent"
            className="cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => startDrag("p2", e)}
            onPointerMove={(e) => moveDrag("p2", e)}
            onPointerUp={(e) => endDrag("p2", e)}
          />
          <circle
            cx={p2x}
            cy={p2y}
            r={handleR}
            fill="#0b0d12"
            stroke="#f59e0b"
            strokeWidth="2"
            className="pointer-events-none"
          />
        </g>
      </svg>

      {dragging && (
        <div className="pointer-events-none absolute right-2 top-2 rounded border border-line bg-surface/90 px-1.5 py-0.5 font-mono text-[9.5px] tabular-nums text-ink">
          {dragging === "p1"
            ? `P1 (${activeBezier[0].toFixed(2)}, ${activeBezier[1].toFixed(2)})`
            : `P2 (${activeBezier[2].toFixed(2)}, ${activeBezier[3].toFixed(2)})`}
        </div>
      )}

      {isAnalytic && (
        <div className="pointer-events-none absolute left-2 top-1.5 font-mono text-[9px] text-muted">
          Seret handle untuk ubah ke Custom Bézier
        </div>
      )}
    </div>
  );
}

function MotionPreviewBar({ easing, bezier, previewT }: { easing: KeyframeEasing; bezier?: BezierCurve; previewT: number }) {
  const eased = applyEasing(previewT, easing, bezier);
  // Map eased value onto 10%..90% horizontal lane so overshoot visibly passes the guide markers.
  const pct = 10 + eased * 80;
  return (
    <div className="relative h-5 rounded-md border border-line bg-paper/70">
      <div className="absolute bottom-0.5 top-0.5 left-[10%] w-px bg-line-strong" />
      <div className="absolute bottom-0.5 top-0.5 left-[90%] w-px bg-line-strong" />
      <div
        className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent shadow-sm"
        style={{ left: `${pct.toFixed(2)}%` }}
      />
    </div>
  );
}

export default function EasingGraphEditor({
  easing = "ease-in-out",
  bezier,
  onChange,
  onApplyAll,
  segmentLabel,
  label = "Graph Editor · Easing",
  compact = false,
}: GraphProps) {
  const [expanded, setExpanded] = useState(false);
  const [previewT, setPreviewT] = useState(0);
  const [playingPreview, setPlayingPreview] = useState(false);

  const activeBezier = useMemo<BezierCurve>(() => {
    return getBezierForEasing(easing, bezier) ?? [0.42, 0, 0.58, 1];
  }, [easing, bezier]);

  const activeLabel = useMemo(
    () => EASING_OPTIONS.find((o) => o.id === easing)?.label ?? easing,
    [easing],
  );

  // Animate preview dot when expanded or when user clicks Replay.
  useEffect(() => {
    if (!playingPreview) return;
    let raf = 0;
    const start = performance.now();
    const duration = 1100;
    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / duration);
      setPreviewT(t);
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setPlayingPreview(false);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playingPreview]);

  function handlePreset(id: KeyframeEasing) {
    const presetBezier = EASING_BEZIER_PRESETS[id];
    onChange(id, presetBezier ? [...presetBezier] as BezierCurve : undefined);
    setPreviewT(0);
    setPlayingPreview(true);
  }

  function handleNumericChange(idx: 0 | 1 | 2 | 3, raw: string) {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const next: BezierCurve = [...activeBezier] as BezierCurve;
    next[idx] = parsed;
    onChange("custom", clampBezier(next));
  }

  function replay() {
    setPreviewT(0);
    setPlayingPreview(true);
  }

  const presetItems = EASING_OPTIONS.filter((o) => o.id !== "custom");

  return (
    <div className="space-y-2">
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[10.5px] font-semibold text-ink">{label}</span>
            {segmentLabel && (
              <span className="font-mono text-[9.5px] tabular-nums text-muted whitespace-nowrap">
                · {segmentLabel}
              </span>
            )}
          </div>
          <div className="font-mono text-[9.5px] tabular-nums text-muted">
            {activeLabel}
            {easing !== "spring" && easing !== "bounce"
              ? ` · (${activeBezier[0].toFixed(2)}, ${activeBezier[1].toFixed(2)}, ${activeBezier[2].toFixed(2)}, ${activeBezier[3].toFixed(2)})`
              : ""}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={replay}
            title="Pratinjau animasi kurva"
            className="focus-ring grid h-6 w-6 place-items-center rounded-md border border-line bg-surface text-muted transition hover:text-accent cursor-pointer"
          >
            <Play className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            title="Buka Graph Editor lebar"
            className="focus-ring inline-flex h-6 items-center gap-1 rounded-md border border-line bg-surface px-1.5 text-[10px] font-semibold text-muted transition hover:border-accent hover:text-ink cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="h-3 w-3" />
            {!compact && <span>Lebar</span>}
          </button>
        </div>
      </div>

      {/* Interactive curve canvas */}
      <CurveCanvas easing={easing} bezier={bezier} onChange={onChange} previewT={previewT} />

      {/* Live motion preview dot */}
      <MotionPreviewBar easing={easing} bezier={bezier} previewT={previewT} />

      {/* Preset easing grid */}
      <div className={`grid gap-1 ${compact ? "grid-cols-4" : "grid-cols-5"}`}>
        {presetItems.map((opt) => {
          const active = easing === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handlePreset(opt.id)}
              title={opt.label}
              className={`focus-ring flex flex-col items-center justify-center gap-0.5 rounded-md border px-1 py-1 text-[9px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                active
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
              }`}
            >
              <EasingCurveGlyph easing={opt.id} bezier={opt.bezier} className="h-3 w-5" />
              <span className="truncate leading-none">{opt.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Expanded Wide Graph Editor Modal */}
      {expanded &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={() => setExpanded(false)}
          >
            <div
              className="w-full max-w-[680px] space-y-4 rounded-xl border border-line-strong bg-surface p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
                <div>
                  <h3 className="text-[14px] font-semibold text-ink">
                    Graph Editor Easing
                  </h3>
                  <p className="font-mono text-[11px] tabular-nums text-muted">
                    {activeLabel}
                    {segmentLabel ? ` · Segmen ${segmentLabel}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={replay}
                    className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-paper px-3 text-[11.5px] font-semibold text-ink transition hover:border-accent cursor-pointer whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5 text-accent" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePreset("ease-in-out")}
                    className="focus-ring inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-paper px-2.5 text-[11px] font-medium text-muted transition hover:text-ink cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpanded(false)}
                    aria-label="Tutup Graph Editor"
                    className="focus-ring grid h-8 w-8 place-items-center rounded-lg border border-line bg-paper text-muted transition hover:text-ink cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-[1fr_210px]">
                <div className="space-y-3">
                  <CurveCanvas
                    easing={easing}
                    bezier={bezier}
                    onChange={onChange}
                    large
                    previewT={previewT}
                  />
                  <MotionPreviewBar easing={easing} bezier={bezier} previewT={previewT} />

                  {/* Numeric Bézier coordinate inputs */}
                  <div className="grid grid-cols-4 gap-2">
                    {(
                      [
                        { idx: 0 as const, name: "X1", min: 0, max: 1, color: "text-accent" },
                        { idx: 1 as const, name: "Y1", min: -0.6, max: 1.6, color: "text-accent" },
                        { idx: 2 as const, name: "X2", min: 0, max: 1, color: "text-amber-400" },
                        { idx: 3 as const, name: "Y2", min: -0.6, max: 1.6, color: "text-amber-400" },
                      ]
                    ).map((field) => (
                      <label key={field.name} className="space-y-1">
                        <span className={`block font-mono text-[10px] font-semibold ${field.color}`}>
                          {field.name}
                        </span>
                        <input
                          type="number"
                          step={0.01}
                          min={field.min}
                          max={field.max}
                          value={activeBezier[field.idx]}
                          onChange={(e) => handleNumericChange(field.idx, e.target.value)}
                          className="input h-8 w-full px-2 font-mono text-[11px] tabular-nums"
                        />
                      </label>
                    ))}
                  </div>
                </div>

                {/* Right preset library */}
                <div className="flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted">
                      Preset Easing
                    </span>
                    <div className="grid max-h-[280px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
                      {presetItems.map((opt) => {
                        const active = easing === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handlePreset(opt.id)}
                            className={`focus-ring flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-[10px] font-semibold transition cursor-pointer ${
                              active
                                ? "border-accent bg-accent/15 text-accent"
                                : "border-line bg-paper text-muted hover:border-line-strong hover:text-ink"
                            }`}
                          >
                            <EasingCurveGlyph easing={opt.id} bezier={opt.bezier} className="h-4 w-7" />
                            <span className="truncate">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {onApplyAll && (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyAll(
                          easing,
                          easing !== "spring" && easing !== "bounce"
                            ? clampBezier(activeBezier)
                            : undefined,
                        );
                      }}
                      className="focus-ring h-9 w-full rounded-lg border border-accent/60 bg-accent/15 text-[11.5px] font-semibold text-accent transition hover:bg-accent hover:text-accent-ink cursor-pointer whitespace-nowrap"
                    >
                      Terapkan ke Semua Keyframe
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
