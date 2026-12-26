"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  EASING_BEZIER_PRESETS,
  normalizeEasingName,
  type BezierCurve,
  type KeyframeEasing,
} from "@/lib/types";
import { clamp, formatTime } from "@/lib/format";
import { EasingCurveGlyph } from "./EasingPicker";
import { ChevronLeft, ChevronRight, ClipboardPaste, Copy, Diamond, Trash2 } from "lucide-react";

export type LaneKeyframe = {
  id: string;
  time: number;
  easing?: KeyframeEasing;
  bezier?: BezierCurve;
  label?: string;
};

type QuickInterp = {
  id: KeyframeEasing;
  label: string;
  shortLabel: string;
};

const QUICK_INTERPS: QuickInterp[] = [
  { id: "linear", label: "Linear", shortLabel: "Lin" },
  { id: "easeInCubic", label: "easeInCubic", shortLabel: "In" },
  { id: "easeOutCubic", label: "easeOutCubic", shortLabel: "Out" },
  { id: "easeInOutCubic", label: "easeInOutCubic", shortLabel: "InOut" },
  { id: "hold", label: "Hold (Step)", shortLabel: "Hold" },
];

export const KEYFRAME_MATCH_TOLERANCE = 0.08;

/**
 * Pick the active (prevKf -> targetKf) segment for the Graph Editor.
 * Prefers an explicitly clicked segment/keyframe, then the keyframe at the playhead,
 * then the segment spanning the current playhead.
 */
export function resolveActiveSegment<T extends LaneKeyframe>(
  sorted: T[],
  activeSegmentEndId: string | null,
  currentTime: number,
  tolerance = KEYFRAME_MATCH_TOLERANCE,
): { prev: T | null; target: T | null; label: string } {
  if (!sorted.length) return { prev: null, target: null, label: "" };

  const formatLabel = (prev: T | null, target: T) =>
    prev
      ? `${formatTime(prev.time, true)} → ${formatTime(target.time, true)}`
      : `${formatTime(target.time, true)}`;

  if (activeSegmentEndId) {
    const idx = sorted.findIndex((k) => k.id === activeSegmentEndId);
    if (idx >= 0) {
      const prev = idx > 0 ? sorted[idx - 1] : null;
      return { prev, target: sorted[idx], label: formatLabel(prev, sorted[idx]) };
    }
  }

  const atIdx = sorted.findIndex((k) => Math.abs(k.time - currentTime) <= tolerance);
  if (atIdx >= 0) {
    const prev = atIdx > 0 ? sorted[atIdx - 1] : null;
    return { prev, target: sorted[atIdx], label: formatLabel(prev, sorted[atIdx]) };
  }

  // Segment containing playhead (A < currentTime < B)
  for (let i = 0; i < sorted.length - 1; i++) {
    if (currentTime >= sorted[i].time && currentTime <= sorted[i + 1].time) {
      return {
        prev: sorted[i],
        target: sorted[i + 1],
        label: formatLabel(sorted[i], sorted[i + 1]),
      };
    }
  }

  const fallbackIdx = sorted.length >= 2 ? 1 : 0;
  const prev = fallbackIdx > 0 ? sorted[fallbackIdx - 1] : null;
  return { prev, target: sorted[fallbackIdx], label: formatLabel(prev, sorted[fallbackIdx]) };
}

type DragState =
  | {
      kind: "scrub";
    }
  | {
      kind: "move";
      anchorId: string;
      startClientX: number;
      origTimes: Record<string, number>;
      moved: boolean;
    }
  | {
      kind: "marquee";
      startPct: number;
      currPct: number;
      additive: boolean;
      baseSelected: string[];
    };

type Props = {
  label?: string;
  rangeStart: number;
  rangeEnd: number;
  currentTime: number;
  keyframes: LaneKeyframe[];
  selectedIds: string[];
  onSelectIds: (ids: string[]) => void;
  activeSegmentEndId: string | null;
  onSelectSegmentEndId: (id: string | null) => void;
  onUpdateTimes: (updates: Array<{ id: string; time: number }>) => void;
  onUpdateEasing: (ids: string[], easing: KeyframeEasing, bezier?: BezierCurve) => void;
  onDeleteIds: (ids: string[]) => void;
  onCopyIds?: (ids: string[]) => void;
  onPaste?: () => void;
  canPaste?: boolean;
  onSeek?: (time: number) => void;
  onToggleKeyframe?: () => void;
  isAtKeyframe?: boolean;
  hideHeaderNav?: boolean;
  compact?: boolean;
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export default function PremiereKeyframeLane({
  label = "Keyframes",
  rangeStart,
  rangeEnd,
  currentTime,
  keyframes,
  selectedIds,
  onSelectIds,
  activeSegmentEndId,
  onSelectSegmentEndId,
  onUpdateTimes,
  onUpdateEasing,
  onDeleteIds,
  onCopyIds,
  onPaste,
  canPaste = false,
  onSeek,
  onToggleKeyframe,
  isAtKeyframe,
  hideHeaderNav = false,
  compact = false,
}: Props) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [dragTooltip, setDragTooltip] = useState<{ pct: number; text: string } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    targetIds: string[];
  } | null>(null);

  const safeStart = Number.isFinite(rangeStart) ? rangeStart : 0;
  const safeEnd = Math.max(safeStart + 0.1, Number.isFinite(rangeEnd) ? rangeEnd : safeStart + 0.1);
  const span = safeEnd - safeStart;

  const sorted = useMemo(
    () => [...keyframes].sort((a, b) => a.time - b.time),
    [keyframes],
  );

  // Drop stale selected IDs when keyframes change.
  const validSelectedIds = useMemo(() => {
    const idSet = new Set(sorted.map((k) => k.id));
    return selectedIds.filter((id) => idSet.has(id));
  }, [sorted, selectedIds]);

  const timeToPct = useCallback(
    (t: number) => clamp(((t - safeStart) / span) * 100, 0, 100),
    [safeStart, span],
  );

  const clientXToTime = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return safeStart;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return safeStart;
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      return round2(safeStart + ratio * span);
    },
    [safeStart, span],
  );

  const clientXToPct = useCallback((clientX: number) => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
  }, []);

  const prevKf = useMemo(
    () => [...sorted].reverse().find((kf) => kf.time < currentTime - KEYFRAME_MATCH_TOLERANCE) ?? null,
    [sorted, currentTime],
  );
  const nextKf = useMemo(
    () => sorted.find((kf) => kf.time > currentTime + KEYFRAME_MATCH_TOLERANCE) ?? null,
    [sorted, currentTime],
  );

  const activeSeg = useMemo(
    () => resolveActiveSegment(sorted, activeSegmentEndId, currentTime),
    [sorted, activeSegmentEndId, currentTime],
  );

  const interpTargets = useMemo(() => {
    if (validSelectedIds.length > 0) return validSelectedIds;
    if (activeSeg.target) return [activeSeg.target.id];
    return [];
  }, [validSelectedIds, activeSeg.target]);

  const currentInterp: KeyframeEasing | null = useMemo(() => {
    if (!interpTargets.length) return null;
    const first = sorted.find((k) => k.id === interpTargets[0]);
    if (!first) return null;
    const e = normalizeEasingName(first.easing ?? "easeInOutCubic");
    const allSame = interpTargets.every((id) => {
      const item = sorted.find((k) => k.id === id);
      return normalizeEasingName(item?.easing ?? "easeInOutCubic") === e;
    });
    return allSame ? e : null;
  }, [interpTargets, sorted]);

  // Close context menu on outside click / Escape.
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  function applyQuickEasing(ids: string[], easing: KeyframeEasing) {
    if (!ids.length) return;
    const preset = EASING_BEZIER_PRESETS[easing];
    onUpdateEasing(ids, easing, preset ? ([...preset] as BezierCurve) : undefined);
  }

  function handleRulerPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ kind: "scrub" });
    onSeek?.(clientXToTime(e.clientX));
  }

  function handleLanePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    // Empty area inside lane starts marquee multi-select box.
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    const startPct = clientXToPct(e.clientX);
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    setDrag({
      kind: "marquee",
      startPct,
      currPct: startPct,
      additive,
      baseSelected: additive ? [...validSelectedIds] : [],
    });
    if (!additive) {
      onSelectIds([]);
    }
  }

  function handleDiamondPointerDown(kf: LaneKeyframe, e: ReactPointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);

    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    let nextSelected: string[];

    if (additive) {
      nextSelected = validSelectedIds.includes(kf.id)
        ? validSelectedIds.filter((id) => id !== kf.id)
        : [...validSelectedIds, kf.id];
      onSelectIds(nextSelected);
    } else if (validSelectedIds.includes(kf.id) && validSelectedIds.length > 1) {
      // Preserve multi-selection when starting a drag on one of the selected diamonds.
      nextSelected = validSelectedIds;
    } else {
      nextSelected = [kf.id];
      onSelectIds(nextSelected);
    }

    onSelectSegmentEndId(kf.id);

    const origTimes: Record<string, number> = {};
    for (const id of nextSelected) {
      const item = sorted.find((k) => k.id === id);
      if (item) origTimes[id] = item.time;
    }

    setDrag({
      kind: "move",
      anchorId: kf.id,
      startClientX: e.clientX,
      origTimes,
      moved: false,
    });
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLElement>) {
    if (!drag) return;
    if (drag.kind === "scrub") {
      onSeek?.(clientXToTime(e.clientX));
      return;
    }
    if (drag.kind === "marquee") {
      const currPct = clientXToPct(e.clientX);
      setDrag({ ...drag, currPct });
      const lo = Math.min(drag.startPct, currPct);
      const hi = Math.max(drag.startPct, currPct);
      const inside = sorted
        .filter((k) => {
          const p = timeToPct(k.time);
          return p >= lo && p <= hi;
        })
        .map((k) => k.id);
      const merged = Array.from(new Set([...drag.baseSelected, ...inside]));
      onSelectIds(merged);
      if (inside.length > 0) {
        onSelectSegmentEndId(inside[inside.length - 1]);
      }
      return;
    }
    if (drag.kind === "move") {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const dxPx = e.clientX - drag.startClientX;
      if (!drag.moved && Math.abs(dxPx) < 3) return;
      if (!drag.moved) setDrag({ ...drag, moved: true });

      const rawDt = (dxPx / rect.width) * span;
      const entries = Object.entries(drag.origTimes);
      if (!entries.length) return;

      // Clamp delta so every moved diamond stays within [safeStart, safeEnd].
      let minDt = -Infinity;
      let maxDt = Infinity;
      for (const [, origT] of entries) {
        minDt = Math.max(minDt, safeStart - origT);
        maxDt = Math.min(maxDt, safeEnd - origT);
      }
      const clampedDt = clamp(rawDt, minDt, maxDt);
      const updates = entries.map(([id, origT]) => ({
        id,
        time: round2(clamp(origT + clampedDt, safeStart, safeEnd)),
      }));
      onUpdateTimes(updates);

      const anchorOrig = drag.origTimes[drag.anchorId];
      if (anchorOrig !== undefined) {
        const nextAnchor = round2(clamp(anchorOrig + clampedDt, safeStart, safeEnd));
        setDragTooltip({
          pct: timeToPct(nextAnchor),
          text:
            updates.length > 1
              ? `${formatTime(nextAnchor, true)} (${updates.length} kf)`
              : formatTime(nextAnchor, true),
        });
      }
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLElement>) {
    if (!drag) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (drag.kind === "move" && !drag.moved) {
      const clicked = sorted.find((k) => k.id === drag.anchorId);
      if (clicked) {
        onSeek?.(clicked.time);
        // Single tap on a multi-selected group collapses selection if not Shift/Ctrl.
        if (
          !(e.shiftKey || e.metaKey || e.ctrlKey) &&
          validSelectedIds.length > 1
        ) {
          onSelectIds([clicked.id]);
        }
      }
    }
    setDrag(null);
    setDragTooltip(null);
  }

  function handleDiamondContextMenu(kf: LaneKeyframe, e: ReactMouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    const targets = validSelectedIds.includes(kf.id) ? validSelectedIds : [kf.id];
    if (!validSelectedIds.includes(kf.id)) {
      onSelectIds([kf.id]);
    }
    onSelectSegmentEndId(kf.id);
    const menuW = 168;
    const menuH = 248;
    const x = Math.min(window.innerWidth - menuW - 8, Math.max(8, e.clientX));
    const y = Math.min(window.innerHeight - menuH - 8, Math.max(8, e.clientY));
    setContextMenu({ x, y, targetIds: targets });
  }

  function handleLaneKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c" && onCopyIds && validSelectedIds.length > 0) {
      e.preventDefault();
      onCopyIds(validSelectedIds);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v" && onPaste && canPaste) {
      e.preventDefault();
      onPaste();
      return;
    }
    if (!validSelectedIds.length) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onDeleteIds(validSelectedIds);
      onSelectIds([]);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      onSelectIds([]);
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const step = (e.shiftKey ? 0.2 : 0.05) * (e.key === "ArrowLeft" ? -1 : 1);
      let minDt = -Infinity;
      let maxDt = Infinity;
      for (const id of validSelectedIds) {
        const item = sorted.find((k) => k.id === id);
        if (!item) continue;
        minDt = Math.max(minDt, safeStart - item.time);
        maxDt = Math.min(maxDt, safeEnd - item.time);
      }
      const dt = clamp(step, minDt, maxDt);
      const updates = validSelectedIds
        .map((id) => {
          const item = sorted.find((k) => k.id === id);
          if (!item) return null;
          return { id, time: round2(clamp(item.time + dt, safeStart, safeEnd)) };
        })
        .filter((u): u is { id: string; time: number } => u !== null);
      if (updates.length) onUpdateTimes(updates);
    }
  }

  const playheadPct = timeToPct(currentTime);
  const marqueeLeft = drag?.kind === "marquee" ? Math.min(drag.startPct, drag.currPct) : 0;
  const marqueeWidth = drag?.kind === "marquee" ? Math.abs(drag.currPct - drag.startPct) : 0;

  return (
    <div className="space-y-1.5">
      {/* Header row with Premiere Pro < ◆ > navigation */}
      {!hideHeaderNav && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[10.5px] font-semibold text-ink">{label}</span>
            {validSelectedIds.length > 1 && (
              <span className="font-mono text-[9.5px] tabular-nums text-accent whitespace-nowrap">
                · {validSelectedIds.length} dipilih
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              disabled={!prevKf}
              onClick={() => prevKf && onSeek?.(prevKf.time)}
              title="Keyframe sebelumnya"
              aria-label="Keyframe sebelumnya"
              className="focus-ring grid h-6 w-6 place-items-center rounded-md border border-line bg-surface text-muted transition hover:text-ink disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            {onToggleKeyframe && (
              <button
                type="button"
                onClick={onToggleKeyframe}
                title={isAtKeyframe ? "Hapus keyframe di playhead" : "Tambah keyframe di playhead"}
                className={`focus-ring inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  isAtKeyframe
                    ? "border-accent bg-accent text-accent-ink"
                    : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
                }`}
              >
                <Diamond className="h-2.5 w-2.5 fill-current" />
                {isAtKeyframe ? "Keyed" : "Key"}
              </button>
            )}
            <button
              type="button"
              disabled={!nextKf}
              onClick={() => nextKf && onSeek?.(nextKf.time)}
              title="Keyframe berikutnya"
              aria-label="Keyframe berikutnya"
              className="focus-ring grid h-6 w-6 place-items-center rounded-md border border-line bg-surface text-muted transition hover:text-ink disabled:opacity-30 cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            {onCopyIds && (
              <button
                type="button"
                disabled={validSelectedIds.length === 0 && sorted.length === 0}
                onClick={() => {
                  const targets =
                    validSelectedIds.length > 0
                      ? validSelectedIds
                      : activeSeg.target
                        ? [activeSeg.target.id]
                        : sorted.map((k) => k.id);
                  if (targets.length) onCopyIds(targets);
                }}
                title={
                  validSelectedIds.length > 0
                    ? `Salin ${validSelectedIds.length} keyframe (Ctrl+C)`
                    : "Salin semua keyframe (Ctrl+C)"
                }
                aria-label="Salin keyframe"
                className="focus-ring grid h-6 w-6 place-items-center rounded-md border border-line bg-surface text-muted transition hover:border-accent hover:text-accent disabled:opacity-30 cursor-pointer"
              >
                <Copy className="h-3 w-3" />
              </button>
            )}
            {onPaste && (
              <button
                type="button"
                disabled={!canPaste}
                onClick={onPaste}
                title="Tempel keyframe di playhead (Ctrl+V)"
                aria-label="Tempel keyframe"
                className="focus-ring grid h-6 w-6 place-items-center rounded-md border border-line bg-surface text-muted transition hover:border-accent hover:text-accent disabled:opacity-30 cursor-pointer"
              >
                <ClipboardPaste className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mini timeline ruler + draggable diamond lane */}
      <div className="overflow-hidden rounded-lg border border-line bg-[#0d1016]">
        {/* Top ruler (click/drag to scrub) */}
        <div
          onPointerDown={handleRulerPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="relative flex h-4 select-none touch-none items-center justify-between border-b border-white/[0.08] bg-white/[0.025] px-2 font-mono text-[8.5px] tabular-nums text-white/45 cursor-ew-resize"
        >
          <span>{formatTime(safeStart, true)}</span>
          <span className="text-white/30">{formatTime(safeStart + span * 0.5, true)}</span>
          <span>{formatTime(safeEnd, true)}</span>
          {/* Ruler playhead head */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-accent"
            style={{ left: `calc(8px + (100% - 16px) * ${playheadPct / 100})` }}
          >
            <div className="absolute -left-[3.5px] top-0 h-0 w-0 border-x-[4px] border-t-[5px] border-x-transparent border-t-accent" />
          </div>
        </div>

        {/* Main keyframe lane */}
        <div
          ref={trackRef}
          tabIndex={0}
          role="region"
          aria-label={`Keyframe lane ${label}`}
          onPointerDown={handleLanePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onKeyDown={handleLaneKeyDown}
          className={`focus-ring relative select-none touch-none px-2 outline-none ${
            compact ? "h-8" : "h-9"
          }`}
        >
          <div className="relative h-full w-full">
            {/* Baseline guide */}
            <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/10" />

            {/* Subtle quarter ticks */}
            {[25, 50, 75].map((pct) => (
              <div
                key={pct}
                className="pointer-events-none absolute top-1/2 h-2 w-px -translate-y-1/2 bg-white/[0.07]"
                style={{ left: `${pct}%` }}
              />
            ))}

            {/* Clickable interpolation segments between consecutive keyframes */}
            {sorted.slice(0, -1).map((a, idx) => {
              const b = sorted[idx + 1];
              const leftPct = timeToPct(a.time);
              const rightPct = timeToPct(b.time);
              const widthPct = Math.max(0.5, rightPct - leftPct);
              const isSelectedSeg = activeSeg.target?.id === b.id;
              const segEasing = b.easing ?? "ease-in-out";
              const isHold = segEasing === "hold";
              const isLin = segEasing === "linear";
              return (
                <button
                  key={`${a.id}_${b.id}`}
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelectSegmentEndId(b.id);
                    onSelectIds([b.id]);
                  }}
                  title={`Segmen ${formatTime(a.time, true)} → ${formatTime(b.time, true)} · ${segEasing}`}
                  className="group/seg absolute top-1/2 h-4 -translate-y-1/2 cursor-pointer"
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                >
                  <span
                    className={`block w-full transition-colors ${
                      isHold
                        ? "h-[2px] border-t-2 border-dashed"
                        : isLin
                          ? "h-[2px]"
                          : "h-[3px] rounded-full"
                    } ${
                      isSelectedSeg
                        ? isHold
                          ? "border-accent"
                          : "bg-accent shadow-[0_0_8px_rgba(34,211,238,0.45)]"
                        : isHold
                          ? "border-amber-400/65 group-hover/seg:border-amber-300"
                          : isLin
                            ? "bg-white/35 group-hover/seg:bg-white/60"
                            : "bg-accent/45 group-hover/seg:bg-accent/75"
                    }`}
                  />
                </button>
              );
            })}

            {/* Marquee selection box */}
            {drag?.kind === "marquee" && marqueeWidth > 0.5 && (
              <div
                className="pointer-events-none absolute top-1 bottom-1 rounded border border-accent bg-accent/20"
                style={{ left: `${marqueeLeft}%`, width: `${marqueeWidth}%` }}
              />
            )}

            {/* Vertical playhead line */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-accent/90"
              style={{ left: `${playheadPct}%` }}
            />

            {/* Empty hint */}
            {sorted.length === 0 && (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[9.5px] text-white/35">
                Klik Key (◆) untuk mulai animasi
              </span>
            )}

            {/* Draggable Keyframe Diamonds */}
            {sorted.map((kf) => {
              const pct = timeToPct(kf.time);
              const selected = validSelectedIds.includes(kf.id);
              const isSegEnd = activeSeg.target?.id === kf.id;
              const e = kf.easing ?? "ease-in-out";
              const isHold = e === "hold";
              const isLin = e === "linear";
              return (
                <button
                  key={kf.id}
                  type="button"
                  onPointerDown={(ev) => handleDiamondPointerDown(kf, ev)}
                  onContextMenu={(ev) => handleDiamondContextMenu(kf, ev)}
                  title={`${formatTime(kf.time, true)}${kf.label ? ` · ${kf.label}` : ""} · ${e}\nGeser kiri/kanan · Shift+klik multi-select · Klik kanan ubah easing`}
                  aria-label={`Keyframe ${formatTime(kf.time, true)}`}
                  style={{ left: `${pct}%` }}
                  className="focus-ring absolute top-1/2 z-20 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center cursor-ew-resize"
                >
                  {isHold ? (
                    <span
                      className={`block h-2.5 w-2.5 rounded-[1px] border transition-transform ${
                        selected
                          ? "scale-110 border-white bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.6)]"
                          : isSegEnd
                            ? "border-amber-300 bg-amber-400/75"
                            : "border-amber-300/80 bg-[#0d1016] hover:bg-amber-400/50"
                      }`}
                    />
                  ) : (
                    <span
                      className={`block h-2.5 w-2.5 rotate-45 border transition-transform ${
                        selected
                          ? "scale-110 border-white bg-accent shadow-[0_0_8px_rgba(34,211,238,0.65)]"
                          : isSegEnd
                            ? "border-accent bg-accent/70"
                            : isLin
                              ? "border-white/80 bg-[#0d1016] hover:bg-white/30"
                              : "border-accent/80 bg-[#0d1016] hover:bg-accent/35"
                      }`}
                    />
                  )}
                </button>
              );
            })}

            {/* Live drag time tooltip */}
            {dragTooltip && (
              <div
                className="pointer-events-none absolute -top-6 z-30 -translate-x-1/2 rounded border border-accent/60 bg-[#0b0d12] px-1.5 py-0.5 font-mono text-[9px] tabular-nums text-accent shadow-md whitespace-nowrap"
                style={{ left: `${clamp(dragTooltip.pct, 10, 90)}%` }}
              >
                {dragTooltip.text}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Premiere-style Temporal Interpolation Quick Bar (applies to selected keyframes / segment) */}
      {sorted.length >= 1 && (
        <div className="flex flex-wrap items-center justify-between gap-1">
          <div className="inline-flex min-w-0 flex-1 items-center gap-0.5 rounded-md border border-line bg-paper/70 p-0.5">
            {QUICK_INTERPS.map((opt) => {
              const active = currentInterp === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={!interpTargets.length}
                  onClick={() => applyQuickEasing(interpTargets, opt.id)}
                  title={`${opt.label}${activeSeg.label ? ` (${activeSeg.label})` : ""}`}
                  className={`focus-ring flex flex-1 items-center justify-center gap-1 rounded px-1 py-1 text-[9.5px] font-semibold transition cursor-pointer disabled:opacity-35 whitespace-nowrap ${
                    active
                      ? "bg-accent text-accent-ink shadow-xs"
                      : "text-muted hover:bg-surface hover:text-ink"
                  }`}
                >
                  <EasingCurveGlyph easing={opt.id} className="h-2.5 w-3.5 shrink-0" />
                  <span>{opt.shortLabel}</span>
                </button>
              );
            })}
          </div>
          {validSelectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onDeleteIds(validSelectedIds);
                onSelectIds([]);
              }}
              title={
                validSelectedIds.length > 1
                  ? `Hapus ${validSelectedIds.length} keyframe terpilih`
                  : "Hapus keyframe terpilih"
              }
              aria-label="Hapus keyframe terpilih"
              className="focus-ring grid h-[26px] w-[26px] shrink-0 place-items-center rounded-md border border-line bg-surface text-muted transition hover:border-red-500/50 hover:text-red-500 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {/* Subtle segment caption / multi-select hint */}
      {sorted.length >= 2 && activeSeg.label && (
        <div className="flex items-center justify-between gap-2 px-0.5 text-[9.5px] text-muted">
          <span className="truncate font-mono tabular-nums">
            Segmen: {activeSeg.label}
          </span>
          <span className="hidden sm:inline whitespace-nowrap">
            Shift+klik / drag kotak multi-select
          </span>
        </div>
      )}

      {/* Right-click Temporal Interpolation Context Menu */}
      {contextMenu &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="fixed z-[150] w-[168px] overflow-hidden rounded-lg border border-line-strong bg-surface p-1 shadow-2xl"
          >
            <div className="px-2 py-1 text-[9.5px] font-semibold text-muted">
              Interpolasi ({contextMenu.targetIds.length} kf)
            </div>
            {QUICK_INTERPS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  applyQuickEasing(contextMenu.targetIds, opt.id);
                  setContextMenu(null);
                }}
                className="focus-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] font-medium text-ink transition hover:bg-accent/15 hover:text-accent cursor-pointer"
              >
                <EasingCurveGlyph easing={opt.id} className="h-3 w-5 shrink-0 text-accent" />
                <span>{opt.label}</span>
              </button>
            ))}
            <div className="my-1 border-t border-line" />
            {onCopyIds && (
              <button
                type="button"
                onClick={() => {
                  onCopyIds(contextMenu.targetIds);
                  setContextMenu(null);
                }}
                className="focus-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] font-medium text-ink transition hover:bg-accent/15 hover:text-accent cursor-pointer"
              >
                <Copy className="h-3 w-3" />
                <span>Salin Keyframe</span>
              </button>
            )}
            {onPaste && canPaste && (
              <button
                type="button"
                onClick={() => {
                  onPaste();
                  setContextMenu(null);
                }}
                className="focus-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] font-medium text-ink transition hover:bg-accent/15 hover:text-accent cursor-pointer"
              >
                <ClipboardPaste className="h-3 w-3" />
                <span>Tempel di Playhead</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onDeleteIds(contextMenu.targetIds);
                onSelectIds([]);
                setContextMenu(null);
              }}
              className="focus-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] font-medium text-red-400 transition hover:bg-red-500/15 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              <span>Hapus Keyframe</span>
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
