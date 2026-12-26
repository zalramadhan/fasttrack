"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CATEGORY_ORDER,
  TRANSITIONS,
  type TransitionCategory,
  type TransitionDef,
} from "@/lib/transitions";
import { useI18n, type MessageKey } from "@/lib/i18n";
import {
  MAX_TRANSITION,
  TRANSITION_DRAG_TYPE,
  type Clip,
  type ClipTransition,
  type TimelineItem,
} from "@/lib/types";
import { EasingControlButton } from "./EasingPicker";
import { PlayIcon } from "./icons";
import { Panel, SliderField } from "./ui";

type Props = {
  clips: Clip[];
  timeline: TimelineItem[];
  selectedClipKey?: string | null;
  onSelectSeam?: (clipKey: string) => void;
  onChange: (key: string, transition: ClipTransition) => void;
  onApplyAll?: (transition: ClipTransition) => void;
  onPreview: (key: string) => void;
};

type FilterKey = "all" | TransitionCategory;

function TransitionThumb({ id, category }: { id: string; category: TransitionCategory }) {
  // Crisp geometric dual-frame icon cue for each transition style (zero GPU overhead).
  const isDissolve = id === "dissolve" || id === "blur-dissolve";
  const isBlack = id === "dip-black";
  const isWhite = id === "dip-white" || id === "flash" || id === "light-leak";
  const isSlideL = id === "slide-left" || id === "slide" || id === "whip-pan";
  const isSlideR = id === "slide-right";
  const isPushUp = id === "push-up";
  const isSlideDown = id === "slide-down";
  const isZoom = id === "zoom-in" || id === "zoom-out" || id === "zoom-punch" || id === "zoom-blur";
  const isWipeL = id === "wipe-left" || id === "luma-wipe";
  const isWipeR = id === "wipe-right";
  const isCircle = id === "circle-wipe" || id === "clock-wipe" || id === "swirl" || id === "ripple";
  const isCurtain = id === "curtain" || id === "blinds";

  if (id === "none") {
    return (
      <div className="relative h-full w-full overflow-hidden bg-zinc-900">
        <div className="absolute inset-y-0 left-0 w-1/2 bg-zinc-700/80" />
        <div className="absolute inset-y-0 right-0 w-1/2 bg-zinc-800" />
        <div className="absolute inset-y-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-white/60" />
      </div>
    );
  }

  if (isBlack) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-black">
        <div className="absolute inset-y-0 left-0 w-[38%] bg-gradient-to-r from-lime-300/75 to-black" />
        <div className="absolute inset-y-0 right-0 w-[38%] bg-gradient-to-l from-sky-300/75 to-black" />
      </div>
    );
  }

  if (isWhite) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-zinc-900">
        <div className="absolute inset-0 bg-gradient-to-r from-amber-300/70 via-white to-sky-300/70" />
      </div>
    );
  }

  if (isDissolve) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-zinc-900">
        <div className="absolute inset-0 bg-gradient-to-r from-lime-300/80 via-emerald-400/55 to-sky-400/85" />
        {id === "blur-dissolve" && (
          <div className="absolute inset-0 backdrop-blur-[2px] bg-white/10" />
        )}
      </div>
    );
  }

  if (isSlideL || isSlideR) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-zinc-900">
        <div
          className={`absolute inset-y-0 w-[56%] ${isSlideL ? "left-0 bg-lime-300/75" : "right-0 bg-lime-300/75"}`}
        />
        <div
          className={`absolute inset-y-0 w-[48%] border-white/75 bg-sky-400/80 ${
            isSlideL ? "right-0 border-l-2" : "left-0 border-r-2"
          }`}
        />
        <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-black/80 drop-shadow-sm">
          {isSlideL ? "←" : "→"}
        </span>
      </div>
    );
  }

  if (isPushUp || isSlideDown) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-zinc-900">
        <div
          className={`absolute inset-x-0 h-[55%] ${isPushUp ? "top-0 bg-lime-300/75" : "bottom-0 bg-lime-300/75"}`}
        />
        <div
          className={`absolute inset-x-0 h-[48%] border-white/75 bg-sky-400/80 ${
            isPushUp ? "bottom-0 border-t-2" : "top-0 border-b-2"
          }`}
        />
        <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-black/80">
          {isPushUp ? "↑" : "↓"}
        </span>
      </div>
    );
  }

  if (isZoom) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-lime-300/70">
        <div
          className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-[3px] border border-white/85 bg-sky-400/90 ${
            id === "zoom-out" ? "h-[78%] w-[78%]" : "h-[52%] w-[52%]"
          }`}
        />
      </div>
    );
  }

  if (isWipeL || isWipeR) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-zinc-900">
        <div className="absolute inset-0 bg-lime-300/75" />
        <div
          className="absolute inset-0 bg-sky-400/85"
          style={{
            clipPath: isWipeL
              ? "polygon(0 0, 56% 0, 42% 100%, 0 100%)"
              : "polygon(58% 0, 100% 0, 100% 100%, 44% 100%)",
          }}
        />
      </div>
    );
  }

  if (isCircle) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-lime-300/70">
        <div className="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/80 bg-sky-400/90" />
      </div>
    );
  }

  if (isCurtain) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-sky-400/85">
        <div className="absolute inset-y-0 left-0 w-[26%] bg-lime-300/85" />
        <div className="absolute inset-y-0 right-0 w-[26%] bg-lime-300/85" />
      </div>
    );
  }

  if (category === "glitch") {
    return (
      <div className="relative h-full w-full overflow-hidden bg-zinc-900">
        <div className="absolute inset-x-0 top-1 h-2 bg-rose-500/80" />
        <div className="absolute inset-x-2 top-3.5 h-2 bg-cyan-400/85" />
        <div className="absolute inset-x-0 bottom-1 h-2 bg-lime-300/80" />
      </div>
    );
  }

  if (category === "3d") {
    return (
      <div className="relative h-full w-full overflow-hidden bg-zinc-900">
        <div
          className="absolute inset-1.5 rounded-[2px] border border-white/70 bg-gradient-to-br from-lime-300/80 to-sky-400/85"
          style={{ transform: "perspective(40px) rotateY(22deg)" }}
        />
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-zinc-900">
      <div className="absolute inset-0 bg-gradient-to-br from-lime-300/70 via-zinc-900/40 to-sky-400/80" />
    </div>
  );
}

export default function TransitionPanel({
  clips,
  timeline,
  selectedClipKey = null,
  onSelectSeam,
  onChange,
  onApplyAll,
  onPreview,
}: Props) {
  const { t, lang } = useI18n();
  const isId = lang === "id";
  const [category, setCategory] = useState<FilterKey>("all");
  const [localSeamKey, setLocalSeamKey] = useState<string | null>(null);

  const seams = useMemo(
    () =>
      clips.slice(1).map((clip, idx) => ({
        clip,
        index: idx + 1,
        item: timeline[idx + 1],
      })),
    [clips, timeline],
  );

  const seamKeySig = useMemo(
    () =>
      clips
        .slice(1)
        .map((c) => c.key)
        .join("|"),
    [clips],
  );

  // Sync active seam with timeline diamond selection when provided.
  useEffect(() => {
    if (!selectedClipKey) return;
    const keys = seamKeySig ? seamKeySig.split("|") : [];
    if (!keys.includes(selectedClipKey)) return;
    setLocalSeamKey((prev) => (prev === selectedClipKey ? prev : selectedClipKey));
  }, [selectedClipKey, seamKeySig]);

  const activeSeam =
    seams.find((s) => s.clip.key === localSeamKey) ?? seams[0] ?? null;

  const filtered = useMemo<TransitionDef[]>(() => {
    if (category === "all") return TRANSITIONS;
    return TRANSITIONS.filter((tr) => tr.category === category);
  }, [category]);

  if (clips.length < 2 || !activeSeam) return null;

  const { clip, index, item } = activeSeam;
  const active = clip.transition.type !== "none" && (item?.transitionIn ?? 0) > 0;
  const clamped = active && (item?.transitionIn ?? 0) < clip.transition.duration - 0.01;

  const pickTransition = (typeId: string) => {
    const next: ClipTransition = {
      type: typeId,
      duration: clip.transition.duration || 0.6,
      easing: clip.transition.easing ?? "easeInOutCubic",
      bezier: clip.transition.bezier,
    };
    onChange(clip.key, next);
    if (typeId !== "none") {
      window.setTimeout(() => onPreview(clip.key), 60);
    }
  };

  const handleDragStart = (event: React.DragEvent, typeId: string) => {
    const payload: ClipTransition = {
      type: typeId,
      duration: clip.transition.duration || 0.6,
      easing: clip.transition.easing ?? "easeInOutCubic",
      bezier: clip.transition.bezier,
    };
    event.dataTransfer.setData(TRANSITION_DRAG_TYPE, JSON.stringify(payload));
    event.dataTransfer.setData("text/plain", `transition:${typeId}`);
    event.dataTransfer.effectAllowed = "copy";
  };

  return (
    <Panel
      flat
      title={t("transition.title")}
      action={
        <span className="font-mono text-[10.5px] font-medium tabular-nums text-muted">
          {t(clips.length === 2 ? "transition.seamsOne" : "transition.seams", {
            count: clips.length - 1,
          })}
        </span>
      }
    >
      <div className="space-y-3">
        {/* Seam selector when there are multiple cuts */}
        {seams.length > 1 && (
          <div className="flex flex-wrap gap-1 border-b border-line pb-2.5">
            {seams.map((s) => {
              const isCurrent = s.clip.key === clip.key;
              const hasFx = s.clip.transition.type !== "none" && (s.item?.transitionIn ?? 0) > 0;
              return (
                <button
                  key={s.clip.key}
                  type="button"
                  onClick={() => {
                    setLocalSeamKey(s.clip.key);
                    onSelectSeam?.(s.clip.key);
                  }}
                  className={`focus-ring inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[10.5px] font-semibold transition cursor-pointer ${
                    isCurrent
                      ? "bg-accent text-accent-ink"
                      : hasFx
                        ? "bg-accent/12 text-accent hover:bg-accent/20"
                        : "bg-paper text-muted hover:text-ink"
                  }`}
                >
                  {s.index}→{s.index + 1}
                </button>
              );
            })}
          </div>
        )}

        {/* Active seam readout + play preview */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[12px] font-semibold text-ink">
              {active ? labelFor(clip.transition.type) : t("transition.cut")}
            </p>
            <p className="font-mono text-[10px] tabular-nums text-muted">
              {index} → {index + 1}
              {active ? ` · ${(item?.transitionIn ?? 0).toFixed(2)}s` : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onApplyAll && seams.length > 1 && (
              <button
                type="button"
                onClick={() => onApplyAll({ ...clip.transition })}
                className="focus-ring h-7 rounded-md border border-line bg-paper px-2 text-[10px] font-semibold text-ink transition hover:border-accent cursor-pointer"
              >
                {isId ? "Terapkan semua" : "Apply all"}
              </button>
            )}
            <button
              type="button"
              onClick={() => onPreview(clip.key)}
              disabled={!active}
              aria-label={t("transition.previewAria")}
              title={t("transition.previewAria")}
              className="focus-ring grid h-7 w-7 place-items-center rounded-md border border-line bg-paper text-accent transition hover:border-accent disabled:opacity-35 cursor-pointer"
            >
              <PlayIcon className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Duration & Ease Curve */}
        <div className="space-y-2.5 border-b border-line pb-2.5">
          <SliderField
            label={isId ? "Durasi" : "Duration"}
            value={clip.transition.duration}
            min={0.15}
            max={MAX_TRANSITION}
            step={0.05}
            disabled={!active}
            onChange={(duration) =>
              onChange(clip.key, {
                ...clip.transition,
                duration,
              })
            }
            format={(v) => `${v.toFixed(2)}s`}
          />
          {clamped && (
            <p className="text-[10px] leading-snug text-muted">
              {t("transition.clamped", { seconds: (item?.transitionIn ?? 0).toFixed(2) })}
            </p>
          )}
          <div className={!active ? "pointer-events-none opacity-45" : ""}>
            <EasingControlButton
              label={isId ? "Kurva ease" : "Ease curve"}
              value={clip.transition.easing ?? "easeInOutCubic"}
              bezier={clip.transition.bezier}
              onChange={(easing, bezier) =>
                onChange(clip.key, {
                  ...clip.transition,
                  easing,
                  bezier,
                })
              }
            />
          </div>
        </div>

        <p className="text-[10.5px] leading-snug text-muted">
          {isId
            ? "Seret kartu transisi ke sambungan antar klip di timeline, atau klik untuk menerapkan."
            : "Drag any transition card onto a cut between clips on the timeline, or click to apply."}
        </p>

        {/* Category filter tabs */}
        <div
          role="tablist"
          aria-label={isId ? "Filter kategori transisi" : "Filter transition category"}
          className="flex items-center gap-1 overflow-x-auto pb-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={category === "all"}
            onClick={() => setCategory("all")}
            className={`focus-ring shrink-0 rounded-md px-2 py-1 text-[10px] font-semibold transition cursor-pointer ${
              category === "all"
                ? "bg-accent/15 text-accent"
                : "text-muted hover:bg-ink/[0.04] hover:text-ink"
            }`}
          >
            {isId ? "Semua" : "All"}
          </button>
          {CATEGORY_ORDER.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={category === cat}
              onClick={() => setCategory(cat)}
              className={`focus-ring shrink-0 rounded-md px-2 py-1 text-[10px] font-semibold transition cursor-pointer ${
                category === cat
                  ? "bg-accent/15 text-accent"
                  : "text-muted hover:bg-ink/[0.04] hover:text-ink"
              }`}
            >
              {t(`transition.category.${cat}` as MessageKey)}
            </button>
          ))}
        </div>

        {/* Visual 3-column thumbnail grid */}
        <div className="grid grid-cols-3 gap-1.5">
          {category === "all" && (
            <button
              type="button"
              draggable
              onDragStart={(e) => handleDragStart(e, "none")}
              onClick={() => pickTransition("none")}
              className={`focus-ring group flex flex-col overflow-hidden rounded-[9px] text-left transition cursor-grab active:cursor-grabbing ${
                clip.transition.type === "none"
                  ? "bg-accent/12 ring-1 ring-accent"
                  : "bg-paper/70 ring-1 ring-line hover:bg-ink/[0.05]"
              }`}
            >
              <div className="aspect-[16/10] w-full overflow-hidden">
                <TransitionThumb id="none" category="dissolve" />
              </div>
              <span
                className={`truncate px-1.5 py-1 text-center text-[9.5px] font-semibold ${
                  clip.transition.type === "none"
                    ? "text-accent"
                    : "text-ink/85 group-hover:text-ink"
                }`}
              >
                {t("transition.none")}
              </span>
            </button>
          )}
          {filtered.map((effect) => {
            const isSelected = clip.transition.type === effect.id;
            return (
              <button
                key={effect.id}
                type="button"
                draggable
                onDragStart={(e) => handleDragStart(e, effect.id)}
                title={`${effect.description} — Drag onto a timeline cut`}
                onClick={() => pickTransition(effect.id)}
                className={`focus-ring group relative flex flex-col overflow-hidden rounded-[9px] text-left transition cursor-grab active:cursor-grabbing ${
                  isSelected
                    ? "bg-accent/12 ring-1 ring-accent"
                    : "bg-paper/70 ring-1 ring-line hover:bg-ink/[0.05]"
                }`}
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden">
                  <TransitionThumb id={effect.id} category={effect.category} />
                  {isSelected && (
                    <span
                      aria-hidden="true"
                      className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent shadow-[0_0_6px_rgba(195,243,107,0.85)]"
                    />
                  )}
                </div>
                <span
                  className={`truncate px-1.5 py-1 text-center text-[9.5px] font-semibold ${
                    isSelected ? "text-accent" : "text-ink/85 group-hover:text-ink"
                  }`}
                >
                  {effect.name}
                </span>
              </button>
            );
          })}
        </div>

        <p className="text-[10.5px] leading-relaxed text-muted">{t("transition.note")}</p>
      </div>
    </Panel>
  );
}

function labelFor(type: string) {
  return TRANSITIONS.find((effect) => effect.id === type)?.name ?? type;
}
