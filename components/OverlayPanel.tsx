"use client";

import { useMemo, useRef, useState } from "react";
import { clamp, formatTime, uid } from "@/lib/format";
import { BUILTIN_STICKERS, type StickerItem } from "@/lib/stickers";
import { ensureOverlayImage } from "@/lib/render";
import {
  getKeyframePropEasing,
  isOverlayLoopEffect,
  keyframeHasProp,
  OVERLAY_ENTER_ANIMATIONS,
  OVERLAY_EXIT_ANIMATIONS,
  OVERLAY_LOOP_ANIMATIONS,
  sampleOverlayKeyframes,
  sortKeyframes,
  type BezierCurve,
  type ImageOverlay,
  type KeyframeEasing,
  type OverlayAnimation,
  type TextKeyframe,
  type TransformPropKey,
} from "@/lib/types";
import { useKeyframeClipboard } from "@/lib/keyframe-store";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  ImageIcon,
  TrashIcon,
  XIcon,
} from "./icons";
import { Divider, EmptyHint, Field, FieldGroup, Panel, SliderField } from "./ui";
import BlurKeyframeControl from "./BlurKeyframeControl";
import EasingGraphEditor from "./EasingGraphEditor";
import { EasingControlButton } from "./EasingPicker";
import PremiereKeyframeLane, { resolveActiveSegment } from "./PremiereKeyframeLane";
import PropertyKeyframeRows, { type PropRowConfig } from "./PropertyKeyframeRows";
import { PosterizeFpsControl } from "./EffectsLibraryPanel";

type Props = {
  overlays: ImageOverlay[];
  selectedId: string | null;
  duration: number;
  time: number;
  onSelect: (id: string | null) => void;
  onAdd: (overlay: ImageOverlay) => void;
  onChange: (id: string, patch: Partial<ImageOverlay>) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onReorder?: (id: string, direction: "up" | "down") => void;
  onSeek?: (time: number) => void;
};

const KF_MATCH_TOL = 0.08;

async function fileToOverlayDataUrl(file: File): Promise<{ src: string; aspect: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read image."));
      el.src = objectUrl;
    });
    const maxSide = 720;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 256) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 256) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable.");
    ctx.drawImage(img, 0, 0, w, h);
    const usePng = file.type === "image/png" || file.type === "image/svg+xml" || file.type === "image/webp";
    const src = canvas.toDataURL(usePng ? "image/png" : "image/jpeg", 0.9);
    return { src, aspect: w / h };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function OverlayPanel({
  overlays,
  selectedId,
  duration,
  time,
  onSelect,
  onAdd,
  onChange,
  onDelete,
  onDuplicate,
  onReorder,
  onSeek,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = overlays.find((o) => o.id === selectedId) ?? null;
  const maxEnd = Math.max(0.5, duration);

  function addSticker(sticker: StickerItem) {
    const start = clamp(time, 0, Math.max(0, maxEnd - 0.5));
    const end = Math.min(maxEnd, Math.max(start + 2.5, maxEnd));
    void ensureOverlayImage(sticker.src);
    onAdd({
      id: uid("ov"),
      name: sticker.name,
      src: sticker.src,
      kind: "sticker",
      x: 0.5,
      y: 0.28,
      scale: 1,
      rotation: 0,
      opacity: 1,
      baseSize: sticker.baseSize,
      aspect: sticker.aspect,
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
    });
  }

  async function handleUpload(file: File | undefined | null) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const { src, aspect } = await fileToOverlayDataUrl(file);
      await ensureOverlayImage(src);
      const start = clamp(time, 0, Math.max(0, maxEnd - 0.5));
      const end = maxEnd;
      onAdd({
        id: uid("ov"),
        name: file.name.replace(/\.[^.]+$/, "").slice(0, 24) || "Logo",
        src,
        kind: "image",
        x: 0.5,
        y: 0.22,
        scale: 1,
        rotation: 0,
        opacity: 1,
        baseSize: 0.28,
        aspect,
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      flat
      title="Stickers & logos"
      action={
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="focus-ring inline-flex items-center gap-1 rounded-lg border border-accent/40 bg-accent/10 px-2 py-1 text-[10.5px] font-semibold text-accent transition hover:bg-accent/20 disabled:opacity-40 cursor-pointer"
        >
          <ImageIcon className="h-3 w-3" /> {busy ? "…" : "Upload"}
        </button>
      }
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        hidden
        onChange={(e) => {
          void handleUpload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {error && <p className="alert mb-2.5">{error}</p>}

      {/* Built-in promo stickers & badges */}
      <div className="mb-3">
        <div className="label mb-1.5">Promo badges & stickers</div>
        <div className="grid grid-cols-3 gap-1.5">
          {BUILTIN_STICKERS.map((sticker) => (
            <button
              key={sticker.id}
              type="button"
              onClick={() => addSticker(sticker)}
              title={`Add ${sticker.name}`}
              className="focus-ring flex h-12 items-center justify-center rounded-lg border border-line bg-paper/60 p-1.5 transition hover:border-accent hover:bg-paper cursor-pointer"
            >
              <img
                src={sticker.src}
                alt={sticker.name}
                className="max-h-full max-w-full object-contain pointer-events-none"
              />
            </button>
          ))}
        </div>
      </div>

      <Divider />

      {/* Active overlays list */}
      <div className="space-y-1.5">
        <div className="label">Active overlays</div>
        {overlays.length === 0 && (
          <EmptyHint>Tap a sticker above or upload a PNG logo / watermark.</EmptyHint>
        )}
        {overlays.map((item, idx) => {
          const active = time >= item.start && time <= item.end;
          return (
            <div
              key={item.id}
              className={`flex items-center gap-1.5 rounded-[10px] border px-2 py-1.5 transition ${
                item.id === selectedId
                  ? "border-accent/60 bg-accent/[0.08]"
                  : "border-line bg-paper/45 hover:border-line-strong"
              } ${item.hidden ? "opacity-55" : ""}`}
            >
              <button
                type="button"
                onClick={() => onSelect(item.id)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded bg-surface p-0.5">
                  <img src={item.src} alt="" className="max-h-full max-w-full object-contain" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[11.5px] font-medium text-ink">
                    {item.name}
                  </span>
                  <span
                    className={`block font-mono text-[9.5px] tabular-nums ${
                      active && !item.hidden ? "text-accent" : "text-muted"
                    }`}
                  >
                    {formatTime(item.start, true)} – {formatTime(item.end, true)}
                  </span>
                </span>
              </button>
              <div className="flex shrink-0 items-center gap-0.5">
                {onReorder && overlays.length > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={idx === overlays.length - 1}
                      onClick={() => onReorder(item.id, "up")}
                      title="Bring forward"
                      className="focus-ring rounded p-1 text-muted hover:text-ink disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUpIcon className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onReorder(item.id, "down")}
                      title="Send backward"
                      className="focus-ring rounded p-1 text-muted hover:text-ink disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDownIcon className="h-3 w-3" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onChange(item.id, { hidden: !item.hidden })}
                  title={item.hidden ? "Show" : "Hide"}
                  className="focus-ring rounded p-1 text-muted hover:text-ink cursor-pointer"
                >
                  {item.hidden ? <EyeOffIcon className="h-3.5 w-3.5" /> : <EyeIcon className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicate(item.id)}
                  title="Duplicate"
                  className="focus-ring rounded p-1 text-muted hover:text-ink cursor-pointer"
                >
                  <CopyIcon className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  title="Delete"
                  className="focus-ring rounded p-1 text-muted hover:text-red-400 cursor-pointer"
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected overlay controls */}
      {selected && (
        <>
          <Divider />
          <OverlayControls
            overlay={selected}
            maxEnd={maxEnd}
            time={time}
            onChange={onChange}
            onSeek={onSeek}
          />
        </>
      )}
    </Panel>
  );
}

function OverlayControls({
  overlay,
  maxEnd,
  time,
  onChange,
  onSeek,
}: {
  overlay: ImageOverlay;
  maxEnd: number;
  time: number;
  onChange: (id: string, patch: Partial<ImageOverlay>) => void;
  onSeek?: (time: number) => void;
}) {
  const clampedTime =
    Math.round(clamp(time, overlay.start, Math.max(overlay.start, overlay.end)) * 100) / 100;
  const keyframes = sortKeyframes(overlay.keyframes);
  const sampled = sampleOverlayKeyframes(overlay, clampedTime);
  const activeKf = keyframes.find((k) => Math.abs(k.time - clampedTime) <= KF_MATCH_TOL) ?? null;
  const prevKf = [...keyframes].reverse().find((k) => k.time < clampedTime - KF_MATCH_TOL) ?? null;
  const nextKf = keyframes.find((k) => k.time > clampedTime + KF_MATCH_TOL) ?? null;
  const [animTab, setAnimTab] = useState<"in" | "loop" | "out">(() =>
    isOverlayLoopEffect(overlay.enter) ? "loop" : "in",
  );
  const [selectedKfIds, setSelectedKfIds] = useState<string[]>([]);
  const [activeSegEndId, setActiveSegEndId] = useState<string | null>(null);
  const [laneMode, setLaneMode] = useState<"combined" | "props">("combined");
  const [activeProp, setActiveProp] = useState<TransformPropKey>("x");
  const { clipboard, hasClipboard, copyKeyframes } = useKeyframeClipboard();

  const activePropKfs = useMemo(
    () => (laneMode === "props" ? keyframes.filter((k) => keyframeHasProp(k, activeProp)) : keyframes),
    [laneMode, keyframes, activeProp],
  );
  const activeSeg = useMemo(
    () => resolveActiveSegment(activePropKfs, activeSegEndId, clampedTime, 0.08),
    [activePropKfs, activeSegEndId, clampedTime],
  );
  const activeGraphEasing = activeSeg.target
    ? laneMode === "props"
      ? getKeyframePropEasing(activeSeg.target, activeProp)
      : { easing: activeSeg.target.easing ?? "ease-in-out", bezier: activeSeg.target.bezier }
    : { easing: "ease-in-out" as KeyframeEasing, bezier: undefined };

  function batchUpdateTimes(updates: Array<{ id: string; time: number }>) {
    const map = new Map(updates.map((u) => [u.id, u.time]));
    onChange(overlay.id, {
      keyframes: sortKeyframes(
        keyframes.map((k) => (map.has(k.id) ? { ...k, time: map.get(k.id)! } : k)),
      ),
    });
  }

  function batchUpdateEasing(ids: string[], easing: KeyframeEasing, bezier?: BezierCurve) {
    const idSet = new Set(ids);
    onChange(overlay.id, {
      keyframes: sortKeyframes(
        keyframes.map((k) => {
          if (!idSet.has(k.id)) return k;
          if (laneMode === "props") {
            return { ...k, propEasing: { ...(k.propEasing ?? {}), [activeProp]: { easing, bezier } } };
          }
          return { ...k, easing, bezier };
        }),
      ),
    });
  }

  function batchDelete(ids: string[]) {
    const idSet = new Set(ids);
    const next = keyframes.filter((k) => !idSet.has(k.id));
    onChange(overlay.id, { keyframes: next.length ? next : undefined });
  }

  function handleCopy(ids: string[]) {
    const idSet = new Set(ids);
    copyKeyframes(keyframes.filter((k) => idSet.has(k.id)));
  }

  function handlePaste() {
    if (!clipboard.length) return;
    const endCap = Math.max(overlay.start + 0.1, overlay.end);
    const pasted: TextKeyframe[] = clipboard.map((item) => ({
      id: uid("kf"),
      time: Math.round(clamp(clampedTime + item.offset, overlay.start, endCap) * 100) / 100,
      x: item.x ?? sampled.x,
      y: item.y ?? sampled.y,
      scale: item.scale ?? sampled.scale,
      opacity: item.opacity ?? sampled.opacity,
      rotation: item.rotation ?? sampled.rotation,
      easing: item.easing ?? "ease-in-out",
      bezier: item.bezier ? ([...item.bezier] as BezierCurve) : undefined,
      props: item.props ? [...item.props] : undefined,
      propEasing: item.propEasing ? { ...item.propEasing } : undefined,
    }));
    onChange(overlay.id, { keyframes: sortKeyframes([...keyframes, ...pasted]) });
    setSelectedKfIds(pasted.map((p) => p.id));
    setActiveSegEndId(pasted[pasted.length - 1].id);
  }

  function togglePropKf(prop: TransformPropKey) {
    if (activeKf) {
      const hasAll = !activeKf.props || activeKf.props.length === 0;
      const curr: TransformPropKey[] = hasAll
        ? ["x", "y", "scale", "rotation", "opacity"]
        : [...activeKf.props!];
      if (curr.includes(prop)) {
        const nextProps = curr.filter((p) => p !== prop);
        const next =
          nextProps.length === 0
            ? keyframes.filter((k) => k.id !== activeKf.id)
            : keyframes.map((k) => (k.id === activeKf.id ? { ...k, props: nextProps } : k));
        onChange(overlay.id, { keyframes: next.length ? sortKeyframes(next) : undefined });
      } else {
        const nextProps = [...curr, prop];
        onChange(overlay.id, {
          keyframes: sortKeyframes(
            keyframes.map((k) =>
              k.id === activeKf.id
                ? { ...k, props: nextProps.length >= 5 ? undefined : nextProps }
                : k,
            ),
          ),
        });
      }
      return;
    }
    const created: TextKeyframe = {
      id: uid("kf"),
      time: clampedTime,
      x: sampled.x,
      y: sampled.y,
      scale: sampled.scale,
      opacity: sampled.opacity,
      rotation: sampled.rotation,
      easing: "ease-in-out",
      props: [prop],
    };
    onChange(overlay.id, { keyframes: sortKeyframes([...keyframes, created]) });
    setActiveSegEndId(created.id);
  }

  function upsertKf(
    patch: Partial<
      Pick<TextKeyframe, "x" | "y" | "scale" | "opacity" | "rotation" | "easing" | "bezier">
    >,
  ) {
    const base = activeKf ?? {
      id: uid("kf"),
      time: clampedTime,
      x: sampled.x,
      y: sampled.y,
      scale: sampled.scale,
      opacity: sampled.opacity,
      rotation: sampled.rotation,
      easing: "ease-in-out" as KeyframeEasing,
    };
    const updated: TextKeyframe = { ...base, ...patch };
    const next = activeKf
      ? keyframes.map((k) => (k.id === activeKf.id ? updated : k))
      : sortKeyframes([...keyframes, updated]);
    onChange(overlay.id, { keyframes: next });
  }

  function toggleKf() {
    if (activeKf) {
      const next = keyframes.filter((k) => k.id !== activeKf.id);
      onChange(overlay.id, { keyframes: next.length ? next : undefined });
      return;
    }
    onChange(overlay.id, {
      keyframes: sortKeyframes([
        ...keyframes,
        {
          id: uid("kf"),
          time: clampedTime,
          x: sampled.x,
          y: sampled.y,
          scale: sampled.scale,
          opacity: sampled.opacity,
          rotation: sampled.rotation,
          easing: "ease-in-out",
        },
      ]),
    });
  }

  const updateProp = (key: "scale" | "opacity" | "rotation", value: number) => {
    if (keyframes.length > 0) upsertKf({ [key]: value });
    else onChange(overlay.id, { [key]: value });
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Show at" hint={formatTime(overlay.start, true)}>
          <input
            type="number"
            min={0}
            max={Math.max(0, overlay.end - 0.1)}
            step={0.1}
            value={Number(overlay.start.toFixed(2))}
            onChange={(e) => {
              const start = clamp(Number(e.target.value) || 0, 0, Math.max(0, maxEnd - 0.1));
              onChange(overlay.id, { start, end: Math.max(start + 0.1, overlay.end) });
            }}
            className="input tabular-nums"
          />
        </Field>
        <Field label="Hide at" hint={formatTime(overlay.end, true)}>
          <input
            type="number"
            min={overlay.start + 0.1}
            max={maxEnd}
            step={0.1}
            value={Number(overlay.end.toFixed(2))}
            onChange={(e) => {
              const end = clamp(
                Number(e.target.value) || 0,
                overlay.start + 0.1,
                Math.max(overlay.start + 0.1, maxEnd),
              );
              onChange(overlay.id, { end });
            }}
            className="input tabular-nums"
          />
        </Field>
      </div>

      <SliderField
        label="Scale"
        value={Math.round(sampled.scale * 100)}
        min={20}
        max={350}
        step={5}
        onChange={(v) => updateProp("scale", v / 100)}
        suffix="%"
      />
      <SliderField
        label="Rotation"
        value={Math.round(sampled.rotation)}
        min={-180}
        max={180}
        step={1}
        onChange={(v) => updateProp("rotation", v)}
        suffix="°"
      />
      <SliderField
        label="Opacity"
        value={Math.round(sampled.opacity * 100)}
        min={0}
        max={100}
        step={2}
        onChange={(v) => updateProp("opacity", v / 100)}
        suffix="%"
      />

      <div className="border-t border-line pt-2.5">
        <BlurKeyframeControl
          label="Blur"
          baseBlur={overlay.blur ?? 0}
          blurKeyframes={overlay.blurKeyframes}
          time={time}
          minTime={overlay.start}
          maxTime={Math.max(overlay.start + 0.1, overlay.end)}
          onChangeBase={(blur) => onChange(overlay.id, { blur })}
          onChangeKeyframes={(blurKeyframes) =>
            onChange(overlay.id, { blurKeyframes })
          }
          onSeek={onSeek}
        />
      </div>

      <PosterizeFpsControl
        compact
        value={overlay.posterizeFps}
        onChange={(posterizeFps) => onChange(overlay.id, { posterizeFps })}
      />

      <FieldGroup label="Animation">
        <div className="space-y-2 border-t border-line pt-2">
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-paper p-0.5">
            {(["in", "loop", "out"] as const).map((tab) => {
              const active = animTab === tab;
              const label = tab === "in" ? "In" : tab === "loop" ? "Loop" : "Out";
              const dot =
                (tab === "in" && overlay.enter && overlay.enter !== "none" && !isOverlayLoopEffect(overlay.enter)) ||
                (tab === "loop" && isOverlayLoopEffect(overlay.enter)) ||
                (tab === "out" && overlay.exit && overlay.exit !== "none");
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setAnimTab(tab)}
                  className={`focus-ring inline-flex h-6 items-center justify-center gap-1 rounded-md text-[10px] font-semibold transition cursor-pointer ${
                    active
                      ? "bg-accent text-accent-ink"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  <span>{label}</span>
                  {dot && !active && (
                    <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-3 gap-1">
            {(animTab === "in"
              ? OVERLAY_ENTER_ANIMATIONS
              : animTab === "loop"
                ? [{ id: "none" as OverlayAnimation, label: "Off" }, ...OVERLAY_LOOP_ANIMATIONS]
                : OVERLAY_EXIT_ANIMATIONS
            ).map((opt) => {
              const current =
                animTab === "out"
                  ? overlay.exit ?? "none"
                  : animTab === "loop"
                    ? isOverlayLoopEffect(overlay.enter)
                      ? overlay.enter
                      : "none"
                    : !isOverlayLoopEffect(overlay.enter)
                      ? overlay.enter ?? "none"
                      : "none";
              const selected = current === opt.id;
              return (
                <button
                  key={`${animTab}-${opt.id}`}
                  type="button"
                  onClick={() => {
                    if (animTab === "out") {
                      onChange(overlay.id, { exit: opt.id });
                    } else {
                      onChange(overlay.id, { enter: opt.id });
                    }
                    if (onSeek && opt.id !== "none") {
                      if (animTab === "out") {
                        onSeek(Math.max(overlay.start, overlay.end - Math.min(0.4, (overlay.animDuration ?? 0.4) * 0.6)));
                      } else {
                        onSeek(Math.min(overlay.end, overlay.start + 0.08));
                      }
                    }
                  }}
                  className={`focus-ring truncate rounded-md border px-1.5 py-1.5 text-[10px] font-semibold transition cursor-pointer ${
                    selected
                      ? "border-accent bg-accent text-accent-ink"
                      : "border-line bg-surface text-ink/85 hover:border-accent/60 hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {animTab === "loop" && isOverlayLoopEffect(overlay.enter) ? (
            <SliderField
              label="Loop speed"
              value={overlay.loopSpeed ?? 1}
              min={0.5}
              max={2.5}
              step={0.1}
              onChange={(v) => onChange(overlay.id, { loopSpeed: v })}
              format={(v) => `${v.toFixed(1)}×`}
            />
          ) : (
            ((animTab === "in" && overlay.enter && overlay.enter !== "none" && !isOverlayLoopEffect(overlay.enter)) ||
              (animTab === "out" && overlay.exit && overlay.exit !== "none")) && (
              <div className="space-y-2.5">
                <SliderField
                  label="Duration"
                  value={overlay.animDuration ?? 0.4}
                  min={0.15}
                  max={1.2}
                  step={0.05}
                  onChange={(v) => onChange(overlay.id, { animDuration: v })}
                  format={(v) => `${v.toFixed(2)}s`}
                />
                {animTab === "out" ? (
                  <EasingControlButton
                    label="Easing Keluar (Out)"
                    value={overlay.exitEasing ?? "easeInCubic"}
                    bezier={overlay.exitBezier}
                    onChange={(exitEasing, exitBezier) =>
                      onChange(overlay.id, { exitEasing, exitBezier })
                    }
                  />
                ) : (
                  <EasingControlButton
                    label="Easing Masuk (In)"
                    value={overlay.enterEasing ?? "easeOutCubic"}
                    bezier={overlay.enterBezier}
                    onChange={(enterEasing, enterBezier) =>
                      onChange(overlay.id, { enterEasing, enterBezier })
                    }
                  />
                )}
              </div>
            )
          )}
        </div>
      </FieldGroup>

      <FieldGroup label="Keyframes">
        <div className="mb-1.5 flex items-center justify-end">
          <div className="inline-flex items-center rounded-md border border-line bg-paper p-0.5">
            <button
              type="button"
              onClick={() => setLaneMode("combined")}
              className={`focus-ring rounded px-2 py-0.5 text-[9.5px] font-semibold transition cursor-pointer ${
                laneMode === "combined" ? "bg-accent text-accent-ink" : "text-muted hover:text-ink"
              }`}
            >
              Gabungan
            </button>
            <button
              type="button"
              onClick={() => setLaneMode("props")}
              className={`focus-ring rounded px-2 py-0.5 text-[9.5px] font-semibold transition cursor-pointer ${
                laneMode === "props" ? "bg-accent text-accent-ink" : "text-muted hover:text-ink"
              }`}
            >
              Per Properti
            </button>
          </div>
        </div>
        <div className="border-t border-line pt-2">
          <PremiereKeyframeLane
            label="Overlay Keyframes"
            rangeStart={overlay.start}
            rangeEnd={Math.max(overlay.start + 0.1, overlay.end)}
            currentTime={clampedTime}
            keyframes={activePropKfs.map((kf) => ({
              id: kf.id,
              time: kf.time,
              easing: laneMode === "props" ? getKeyframePropEasing(kf, activeProp).easing : kf.easing,
              bezier: laneMode === "props" ? getKeyframePropEasing(kf, activeProp).bezier : kf.bezier,
              label: `${Math.round(kf.scale * 100)}%`,
            }))}
            selectedIds={selectedKfIds}
            onSelectIds={setSelectedKfIds}
            activeSegmentEndId={activeSegEndId}
            onSelectSegmentEndId={setActiveSegEndId}
            onUpdateTimes={batchUpdateTimes}
            onUpdateEasing={batchUpdateEasing}
            onDeleteIds={batchDelete}
            onCopyIds={handleCopy}
            onPaste={handlePaste}
            canPaste={hasClipboard}
            onSeek={onSeek}
            onToggleKeyframe={laneMode === "props" ? () => togglePropKf(activeProp) : toggleKf}
            isAtKeyframe={
              laneMode === "props"
                ? activePropKfs.some((k) => Math.abs(k.time - clampedTime) <= KF_MATCH_TOL)
                : Boolean(activeKf)
            }
            compact={laneMode === "props"}
          />
        </div>
        {laneMode === "props" && keyframes.length > 0 && (
          <div className="mt-2">
            <PropertyKeyframeRows
              rows={[
                { key: "x", label: "Pos X", color: "#22d3ee", value: Math.round(sampled.x * 100), min: 0, max: 100, step: 1, format: (v) => `${v}%` },
                { key: "y", label: "Pos Y", color: "#a78bfa", value: Math.round(sampled.y * 100), min: 0, max: 100, step: 1, format: (v) => `${v}%` },
                { key: "scale", label: "Scale", color: "#34d399", value: Math.round(sampled.scale * 100), min: 20, max: 350, step: 5, format: (v) => `${v}%` },
                { key: "rotation", label: "Rotate", color: "#fbbf24", value: Math.round(sampled.rotation), min: -180, max: 180, step: 1, format: (v) => `${v}°` },
                { key: "opacity", label: "Opacity", color: "#f472b6", value: Math.round(sampled.opacity * 100), min: 0, max: 100, step: 2, format: (v) => `${v}%` },
              ] as PropRowConfig[]}
              keyframes={keyframes}
              rangeStart={overlay.start}
              rangeEnd={Math.max(overlay.start + 0.1, overlay.end)}
              currentTime={clampedTime}
              activeProp={activeProp}
              activeSegmentEndId={activeSegEndId}
              onSelectProp={setActiveProp}
              onSelectSegmentEndId={setActiveSegEndId}
              onTogglePropKeyframe={togglePropKf}
              onChangePropValue={(prop, value) => {
                if (prop === "x") upsertKf({ x: value / 100 });
                else if (prop === "y") upsertKf({ y: value / 100 });
                else if (prop === "scale") upsertKf({ scale: value / 100 });
                else if (prop === "opacity") upsertKf({ opacity: value / 100 });
                else upsertKf({ rotation: value });
              }}
              onUpdateKeyframeTime={(id, nextTime) => batchUpdateTimes([{ id, time: nextTime }])}
              onSeek={onSeek}
            />
          </div>
        )}
        {activeSeg.target && (
          <div className="mt-2.5 border-t border-line pt-2.5">
            <EasingGraphEditor
              easing={activeGraphEasing.easing}
              bezier={activeGraphEasing.bezier}
              segmentLabel={activeSeg.label}
              compact
              onChange={(easing, bezier) =>
                batchUpdateEasing([activeSeg.target!.id], easing, bezier)
              }
              onApplyAll={(easing, bezier) =>
                onChange(overlay.id, {
                  keyframes: sortKeyframes(
                    keyframes.map((k) =>
                      laneMode === "props"
                        ? { ...k, propEasing: { ...(k.propEasing ?? {}), [activeProp]: { easing, bezier } } }
                        : { ...k, easing, bezier },
                    ),
                  ),
                })
              }
            />
          </div>
        )}
      </FieldGroup>
    </div>
  );
}
