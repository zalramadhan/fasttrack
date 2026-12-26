"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  ANALYTIC_EASINGS,
  applyEasing,
  clampBezier,
  EASING_BEZIER_PRESETS,
  formatEasingLabel,
  getBezierForEasing,
  normalizeEasingName,
  type BezierCurve,
  type KeyframeEasing,
} from "@/lib/types";
import { useFavoriteCurves } from "@/lib/keyframe-store";
import { EasingCurveGlyph, EasingsNetGrid } from "./EasingPicker";
import { Bookmark, ChevronDown, ChevronUp, Maximize2, Play, RotateCcw, Trash2, X } from "lucide-react";

type GraphMode = "value" | "speed";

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

/** Sample |d(eased)/dt| velocity curve in [0..1] returning normalized rate samples and peak speed. */
function sampleSpeedCurve(
  easing: KeyframeEasing,
  bezier?: BezierCurve,
  steps = 80,
): { samples: Array<{ t: number; v: number }>; peak: number } {
  const canon = normalizeEasingName(easing);
  if (canon === "hold") {
    return {
      samples: Array.from({ length: steps + 1 }, (_, i) => ({ t: i / steps, v: 0 })),
      peak: 0,
    };
  }
  const eps = 1 / 400;
  const samples: Array<{ t: number; v: number }> = [];
  let peak = 1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const t0 = Math.max(0, t - eps);
    const t1 = Math.min(1, t + eps);
    const dt = Math.max(1e-5, t1 - t0);
    const y0 = applyEasing(t0, easing, bezier);
    const y1 = applyEasing(t1, easing, bezier);
    const v = Math.min(8, Math.abs((y1 - y0) / dt));
    if (v > peak) peak = v;
    samples.push({ t, v });
  }
  return { samples, peak };
}

function CurveCanvas({
  easing,
  bezier,
  onChange,
  large = false,
  previewT,
  mode,
}: {
  easing: KeyframeEasing;
  bezier?: BezierCurve;
  onChange: (easing: KeyframeEasing, bezier?: BezierCurve) => void;
  large?: boolean;
  previewT: number;
  mode: GraphMode;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState<null | "p1" | "p2">(null);

  const vw = large ? 380 : 240;
  const vh = large ? 250 : 128;
  const padX = large ? 36 : 20;
  const padY = large ? 24 : 14;
  const plotW = vw - padX * 2;
  const plotH = vh - padY * 2;

  const toX = useCallback((x: number) => padX + x * plotW, [padX, plotW]);
  const toY = useCallback((y: number) => padY + ((Y_MAX - y) / Y_SPAN) * plotH, [padY, plotH]);

  const activeBezier = useMemo<BezierCurve>(() => {
    const resolved = getBezierForEasing(easing, bezier);
    if (resolved) return resolved;
    return [0.42, 0, 0.58, 1];
  }, [easing, bezier]);

  const canonEasing = normalizeEasingName(easing);
  const isAnalytic = ANALYTIC_EASINGS.has(canonEasing);
  const isHold = canonEasing === "hold";

  const speedData = useMemo(
    () => (mode === "speed" ? sampleSpeedCurve(easing, bezier, large ? 96 : 64) : null),
    [mode, easing, bezier, large],
  );
  const speedMax = useMemo(() => {
    if (!speedData) return 2;
    return Math.max(2, Math.ceil(speedData.peak * 1.15 * 2) / 2);
  }, [speedData]);
  const toSpeedY = useCallback(
    (v: number) => padY + (1 - Math.min(1, v / speedMax)) * plotH,
    [padY, plotH, speedMax],
  );

  const curvePath = useMemo(() => {
    if (isHold) {
      const x0 = toX(0).toFixed(2);
      const y0 = toY(0).toFixed(2);
      const x1 = toX(1).toFixed(2);
      const y1 = toY(1).toFixed(2);
      return `M${x0} ${y0} L${x1} ${y0} L${x1} ${y1}`;
    }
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
  }, [easing, bezier, isHold, toX, toY]);

  const speedPaths = useMemo(() => {
    if (!speedData) return null;
    const base = toSpeedY(0).toFixed(2);
    const linePts = speedData.samples.map((s, i) => {
      const x = toX(s.t).toFixed(2);
      const y = toSpeedY(s.v).toFixed(2);
      return `${i === 0 ? "M" : "L"}${x} ${y}`;
    });
    const line = linePts.join(" ");
    const area = `${line} L${toX(1).toFixed(2)} ${base} L${toX(0).toFixed(2)} ${base} Z`;
    return { line, area };
  }, [speedData, toSpeedY, toX]);

  const handlePointer = useCallback(
    (which: "p1" | "p2", clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const sx = ((clientX - rect.left) / rect.width) * vw;
      const sy = ((clientY - rect.top) / rect.height) * vh;
      const nx = Math.max(0, Math.min(1, (sx - padX) / plotW));
      const next: BezierCurve = [...activeBezier] as BezierCurve;
      if (mode === "speed") {
        // Horizontal drag controls AE-style ease influence (0..1) while keeping tangent angle smooth.
        if (which === "p1") next[0] = round2(nx);
        else next[2] = round2(nx);
      } else {
        const ny = Math.max(-0.55, Math.min(1.55, Y_MAX - ((sy - padY) / plotH) * Y_SPAN));
        if (which === "p1") {
          next[0] = round2(nx);
          next[1] = round2(ny);
        } else {
          next[2] = round2(nx);
          next[3] = round2(ny);
        }
      }
      onChange("custom", clampBezier(next));
    },
    [activeBezier, mode, onChange, padX, padY, plotH, plotW, vh, vw],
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

  const speedBaseY = toSpeedY(0);
  const sp1x = toX(activeBezier[0]);
  const sp2x = toX(activeBezier[2]);

  const dotVal = applyEasing(previewT, easing, bezier);
  const dotX = toX(previewT);
  const dotY = toY(dotVal);

  const liveSpeed = useMemo(() => {
    if (!speedData) return 0;
    const idx = Math.min(
      speedData.samples.length - 1,
      Math.max(0, Math.round(previewT * (speedData.samples.length - 1))),
    );
    return speedData.samples[idx]?.v ?? 0;
  }, [speedData, previewT]);

  const handleR = large ? 7.5 : 5.5;
  const hitR = large ? 14 : 11;

  return (
    <div className="relative overflow-hidden rounded-lg border border-line bg-[#0b0d12]">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${vw} ${vh}`}
        className={`block w-full select-none touch-none ${large ? "h-[240px]" : "h-[124px]"}`}
        role="img"
        aria-label={mode === "speed" ? "Speed velocity graph" : "Bezier easing curve graph"}
      >
        {mode === "value" ? (
          <>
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
            {[0.25, 0.5, 0.75].map((g) => (
              <g key={g}>
                <line x1={toX(g)} y1={toY(1)} x2={toX(g)} y2={toY(0)} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                <line x1={toX(0)} y1={toY(g)} x2={toX(1)} y2={toY(g)} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
              </g>
            ))}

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

            <line x1={p0x} y1={p0y} x2={p3x} y2={p3y} stroke="rgba(255,255,255,0.16)" strokeDasharray="3 3" strokeWidth="1" />

            {!isAnalytic && !isHold && (
              <>
                <line x1={p0x} y1={p0y} x2={p1x} y2={p1y} stroke="var(--accent, #22d3ee)" strokeOpacity="0.65" strokeWidth="1.5" />
                <line x1={p3x} y1={p3y} x2={p2x} y2={p2y} stroke="#f59e0b" strokeOpacity="0.65" strokeWidth="1.5" />
              </>
            )}

            <path
              d={curvePath}
              fill="none"
              stroke="var(--accent, #22d3ee)"
              strokeWidth={large ? "2.6" : "2.1"}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            <circle cx={p0x} cy={p0y} r={large ? 4 : 3} fill="#e5e7eb" />
            <circle cx={p3x} cy={p3y} r={large ? 4 : 3} fill="#e5e7eb" />

            <circle
              cx={dotX}
              cy={dotY}
              r={large ? 4.5 : 3.2}
              fill="#ffffff"
              fillOpacity="0.95"
              stroke="rgba(0,0,0,0.45)"
              strokeWidth="1"
            />

            <g className={isAnalytic || isHold ? "opacity-40" : ""}>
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
              <circle cx={p1x} cy={p1y} r={handleR} fill="#0b0d12" stroke="var(--accent, #22d3ee)" strokeWidth="2" className="pointer-events-none" />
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
              <circle cx={p2x} cy={p2y} r={handleR} fill="#0b0d12" stroke="#f59e0b" strokeWidth="2" className="pointer-events-none" />
            </g>
          </>
        ) : (
          <>
            {/* Speed Graph frame */}
            <defs>
              <linearGradient id={large ? "speedFillLg" : "speedFillSm"} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent, #22d3ee)" stopOpacity="0.38" />
                <stop offset="100%" stopColor="var(--accent, #22d3ee)" stopOpacity="0.03" />
              </linearGradient>
            </defs>
            <rect
              x={toX(0)}
              y={padY}
              width={plotW}
              height={plotH}
              fill="rgba(255,255,255,0.02)"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="1"
            />
            {[0.25, 0.5, 0.75].map((g) => (
              <line key={g} x1={toX(g)} y1={padY} x2={toX(g)} y2={speedBaseY} stroke="rgba(255,255,255,0.055)" strokeWidth="1" />
            ))}
            {/* 1.0x average linear speed reference line */}
            <line
              x1={toX(0)}
              y1={toSpeedY(1)}
              x2={toX(1)}
              y2={toSpeedY(1)}
              stroke="rgba(255,255,255,0.22)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            {large && (
              <>
                <text x={toX(0) - 6} y={padY + 4} textAnchor="end" fill="rgba(255,255,255,0.4)" fontSize="9.5" className="font-mono">
                  {speedMax.toFixed(1)}×
                </text>
                <text x={toX(0) - 6} y={toSpeedY(1) + 3} textAnchor="end" fill="rgba(255,255,255,0.45)" fontSize="9" className="font-mono">
                  1.0×
                </text>
                <text x={toX(0) - 6} y={speedBaseY + 3} textAnchor="end" fill="rgba(255,255,255,0.35)" fontSize="9" className="font-mono">
                  0×
                </text>
                <text x={toX(0.5)} y={vh - 6} textAnchor="middle" fill="rgba(255,255,255,0.35)" fontSize="9.5" className="font-mono">
                  Time (Kecepatan |dy/dt|)
                </text>
              </>
            )}
            {speedPaths && (
              <>
                <path d={speedPaths.area} fill={`url(#${large ? "speedFillLg" : "speedFillSm"})`} />
                <path
                  d={speedPaths.line}
                  fill="none"
                  stroke="var(--accent, #22d3ee)"
                  strokeWidth={large ? "2.4" : "2"}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </>
            )}
            {/* Live velocity dot */}
            <circle
              cx={dotX}
              cy={toSpeedY(liveSpeed)}
              r={large ? 4.5 : 3.2}
              fill="#ffffff"
              stroke="rgba(0,0,0,0.45)"
              strokeWidth="1"
            />
            {/* After Effects-style horizontal influence handles along baseline */}
            {!isAnalytic && !isHold && (
              <g>
                <line x1={toX(0)} y1={speedBaseY} x2={sp1x} y2={speedBaseY} stroke="var(--accent, #22d3ee)" strokeWidth="2" />
                <line x1={toX(1)} y1={speedBaseY} x2={sp2x} y2={speedBaseY} stroke="#f59e0b" strokeWidth="2" />
                <circle
                  cx={sp1x}
                  cy={speedBaseY}
                  r={hitR}
                  fill="transparent"
                  className="cursor-ew-resize"
                  onPointerDown={(e) => startDrag("p1", e)}
                  onPointerMove={(e) => moveDrag("p1", e)}
                  onPointerUp={(e) => endDrag("p1", e)}
                />
                <circle cx={sp1x} cy={speedBaseY} r={large ? 6 : 4.5} fill="#0b0d12" stroke="var(--accent, #22d3ee)" strokeWidth="2" className="pointer-events-none" />
                <circle
                  cx={sp2x}
                  cy={speedBaseY}
                  r={hitR}
                  fill="transparent"
                  className="cursor-ew-resize"
                  onPointerDown={(e) => startDrag("p2", e)}
                  onPointerMove={(e) => moveDrag("p2", e)}
                  onPointerUp={(e) => endDrag("p2", e)}
                />
                <circle cx={sp2x} cy={speedBaseY} r={large ? 6 : 4.5} fill="#0b0d12" stroke="#f59e0b" strokeWidth="2" className="pointer-events-none" />
              </g>
            )}
          </>
        )}
      </svg>

      {mode === "speed" && speedData && (
        <div className="pointer-events-none absolute right-2 top-1.5 rounded border border-white/10 bg-[#0b0d12]/85 px-1.5 py-0.5 font-mono text-[9px] tabular-nums text-accent">
          Peak {speedData.peak.toFixed(1)}× · Now {liveSpeed.toFixed(1)}×
        </div>
      )}

      {dragging && mode === "value" && (
        <div className="pointer-events-none absolute right-2 top-2 rounded border border-line bg-surface/90 px-1.5 py-0.5 font-mono text-[9.5px] tabular-nums text-ink">
          {dragging === "p1"
            ? `P1 (${activeBezier[0].toFixed(2)}, ${activeBezier[1].toFixed(2)})`
            : `P2 (${activeBezier[2].toFixed(2)}, ${activeBezier[3].toFixed(2)})`}
        </div>
      )}

      {dragging && mode === "speed" && (
        <div className="pointer-events-none absolute left-2 top-1.5 rounded border border-line bg-surface/90 px-1.5 py-0.5 font-mono text-[9px] tabular-nums text-ink">
          {dragging === "p1"
            ? `In ${Math.round(activeBezier[0] * 100)}%`
            : `Out ${Math.round((1 - activeBezier[2]) * 100)}%`}
        </div>
      )}

      {(isAnalytic || isHold) && (
        <div className="pointer-events-none absolute left-2 top-1.5 font-mono text-[9px] text-muted">
          {isHold
            ? "Hold: nilai terkunci hingga keyframe berikutnya"
            : "Seret handle untuk ubah ke Custom Bézier"}
        </div>
      )}
    </div>
  );
}

function MotionPreviewBar({ easing, bezier, previewT }: { easing: KeyframeEasing; bezier?: BezierCurve; previewT: number }) {
  const eased = applyEasing(previewT, easing, bezier);
  const pct = 10 + eased * 80;
  return (
    <div className="relative h-4 rounded-md border border-line bg-paper/70">
      <div className="absolute bottom-0.5 top-0.5 left-[10%] w-px bg-line-strong" />
      <div className="absolute bottom-0.5 top-0.5 left-[90%] w-px bg-line-strong" />
      <div
        className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent shadow-sm"
        style={{ left: `${pct.toFixed(2)}%` }}
      />
    </div>
  );
}

function FavoriteCurvesStrip({
  activeBezier,
  disabled,
  onSelect,
  compact,
}: {
  activeBezier: BezierCurve;
  disabled: boolean;
  onSelect: (bezier: BezierCurve) => void;
  compact?: boolean;
}) {
  const { favorites, saveFavorite, deleteFavorite } = useFavoriteCurves();
  const [naming, setNaming] = useState(false);
  const [draftName, setDraftName] = useState("");

  function commitSave() {
    saveFavorite(draftName || `Curve ${favorites.length + 1}`, activeBezier);
    setDraftName("");
    setNaming(false);
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-muted">
          <Bookmark className="h-2.5 w-2.5" /> Favorit ({favorites.length})
        </span>
        {!naming && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setDraftName("");
              setNaming(true);
            }}
            className="focus-ring rounded border border-line bg-surface px-1.5 py-0.5 text-[9.5px] font-semibold text-accent transition hover:border-accent disabled:opacity-35 cursor-pointer"
          >
            + Simpan Kurva
          </button>
        )}
      </div>

      {naming && (
        <div className="flex items-center gap-1">
          <input
            type="text"
            autoFocus
            maxLength={28}
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitSave();
              if (e.key === "Escape") setNaming(false);
            }}
            placeholder="Nama kurva (mis. Snappy)"
            className="input h-6 flex-1 px-2 text-[10.5px]"
          />
          <button
            type="button"
            onClick={commitSave}
            className="focus-ring h-6 rounded-md bg-accent px-2 text-[10px] font-semibold text-accent-ink cursor-pointer"
          >
            Simpan
          </button>
          <button
            type="button"
            onClick={() => setNaming(false)}
            className="focus-ring h-6 rounded-md border border-line bg-paper px-1.5 text-[10px] text-muted hover:text-ink cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {favorites.length > 0 && (
        <div className={`flex flex-wrap gap-1 ${compact ? "max-h-14 overflow-y-auto" : ""}`}>
          {favorites.map((fav) => (
            <div
              key={fav.id}
              className="group inline-flex items-center gap-1 rounded-md border border-line bg-surface pl-1.5 pr-1 py-0.5 transition hover:border-accent/60"
            >
              <button
                type="button"
                onClick={() => onSelect(fav.bezier)}
                title={`(${fav.bezier.map((n) => n.toFixed(2)).join(", ")})`}
                className="flex items-center gap-1 text-[9.5px] font-medium text-ink hover:text-accent cursor-pointer"
              >
                <EasingCurveGlyph easing="custom" bezier={fav.bezier} className="h-2.5 w-4 text-accent" />
                <span className="max-w-[82px] truncate">{fav.name}</span>
              </button>
              <button
                type="button"
                onClick={() => deleteFavorite(fav.id)}
                title="Hapus favorit"
                className="text-muted opacity-50 transition hover:text-red-400 hover:opacity-100 cursor-pointer"
              >
                <Trash2 className="h-2.5 w-2.5" />
              </button>
            </div>
          ))}
        </div>
      )}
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
  const [mode, setMode] = useState<GraphMode>("value");
  const [showPresets, setShowPresets] = useState(!compact);
  const [previewT, setPreviewT] = useState(0);
  const [playingPreview, setPlayingPreview] = useState(false);

  const canonEasing = normalizeEasingName(easing);
  const isAnalytic = ANALYTIC_EASINGS.has(canonEasing);
  const isHold = canonEasing === "hold";

  const activeBezier = useMemo<BezierCurve>(() => {
    return getBezierForEasing(easing, bezier) ?? [0.42, 0, 0.58, 1];
  }, [easing, bezier]);

  const activeLabel = useMemo(() => formatEasingLabel(easing), [easing]);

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
    onChange(id, presetBezier ? ([...presetBezier] as BezierCurve) : undefined);
    setPreviewT(0);
    setPlayingPreview(true);
  }

  function handleApplyFavorite(favBezier: BezierCurve) {
    onChange("custom", clampBezier(favBezier));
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

  return (
    <div className="space-y-2">
      {/* Header row with Value / Speed mode toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[10.5px] font-semibold text-ink">{label}</span>
            {segmentLabel && (
              <span className="font-mono text-[9px] tabular-nums text-muted whitespace-nowrap">
                · {segmentLabel}
              </span>
            )}
          </div>
          <div className="font-mono text-[9px] tabular-nums text-muted">
            {activeLabel}
            {!isAnalytic && !isHold
              ? ` · (${activeBezier[0].toFixed(2)}, ${activeBezier[1].toFixed(2)}, ${activeBezier[2].toFixed(2)}, ${activeBezier[3].toFixed(2)})`
              : ""}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <div className="inline-flex items-center rounded-md border border-line bg-paper p-0.5">
            {(["value", "speed"] as GraphMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`focus-ring rounded px-1.5 py-0.5 text-[9px] font-semibold transition cursor-pointer ${
                  mode === m ? "bg-accent text-accent-ink" : "text-muted hover:text-ink"
                }`}
              >
                {m === "value" ? "Val" : "Spd"}
              </button>
            ))}
          </div>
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
          </button>
        </div>
      </div>

      {/* Interactive curve / speed canvas */}
      <CurveCanvas easing={easing} bezier={bezier} onChange={onChange} previewT={previewT} mode={mode} />

      {/* Live motion preview dot */}
      <MotionPreviewBar easing={easing} bezier={bezier} previewT={previewT} />

      {/* Favorite Custom Curves strip */}
      <FavoriteCurvesStrip
        activeBezier={activeBezier}
        disabled={isAnalytic || isHold}
        onSelect={handleApplyFavorite}
        compact
      />

      {/* Collapsible 30-curve easings.net grid so inspector stays uncluttered */}
      <div className="border-t border-line pt-1.5">
        <button
          type="button"
          onClick={() => setShowPresets((v) => !v)}
          className="focus-ring flex w-full items-center justify-between rounded-md py-1 text-[10px] font-semibold text-muted transition hover:text-ink cursor-pointer"
        >
          <span>Katalog 30 Kurva (easings.net)</span>
          {showPresets ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
        {showPresets && (
          <div className="mt-1.5">
            <EasingsNetGrid
              compact={compact}
              value={easing}
              bezier={bezier}
              maxHeightClass={compact ? "max-h-[156px]" : "max-h-[192px]"}
              onSelect={handlePreset}
            />
          </div>
        )}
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
              className="w-full max-w-[820px] space-y-4 rounded-xl border border-line-strong bg-surface p-5 shadow-2xl"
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
                  <div className="inline-flex items-center rounded-lg border border-line bg-paper p-0.5">
                    {(["value", "speed"] as GraphMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMode(m)}
                        className={`focus-ring rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                          mode === m ? "bg-accent text-accent-ink" : "text-muted hover:text-ink"
                        }`}
                      >
                        {m === "value" ? "Value Graph" : "Speed Graph"}
                      </button>
                    ))}
                  </div>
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
                    onClick={() => handlePreset("easeInOutCubic")}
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

              <div className="grid gap-4 md:grid-cols-[1fr_296px]">
                <div className="space-y-3">
                  <CurveCanvas
                    easing={easing}
                    bezier={bezier}
                    onChange={onChange}
                    large
                    previewT={previewT}
                    mode={mode}
                  />
                  <MotionPreviewBar easing={easing} bezier={bezier} previewT={previewT} />

                  <FavoriteCurvesStrip
                    activeBezier={activeBezier}
                    disabled={isAnalytic || isHold}
                    onSelect={handleApplyFavorite}
                  />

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

                {/* Right easings.net 3-column catalog */}
                <div className="flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <span className="text-[10.5px] font-semibold text-muted">
                      Katalog Easing (30 kurva)
                    </span>
                    <EasingsNetGrid
                      value={easing}
                      bezier={bezier}
                      showNames
                      maxHeightClass="max-h-[320px]"
                      onSelect={handlePreset}
                    />
                  </div>

                  {onApplyAll && (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyAll(
                          easing,
                          !isAnalytic && !isHold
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
