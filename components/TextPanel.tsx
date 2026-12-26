"use client";

import { useEffect, useMemo, useState } from "react";
import { clamp, formatTime, uid } from "@/lib/format";
import { ensureFont, FONT_WEIGHTS, GOOGLE_FONTS } from "@/lib/fonts";
import { TEXT_PRESETS } from "@/lib/presets";
import { isLoopEffect } from "@/lib/text-animations";
import {
  getKeyframePropEasing,
  keyframeHasProp,
  sampleTextKeyframes,
  sortKeyframes,
  type BezierCurve,
  type Clip,
  type FreeVideoClip,
  type KeyframeEasing,
  type MediaAsset,
  type PresetSoundRef,
  type SavedPreset,
  type SfxClip,
  type TextAnimation,
  type TextKeyframe,
  type TextLayer,
  type TextTransform,
  type TransformPropKey,
} from "@/lib/types";
import { useKeyframeClipboard } from "@/lib/keyframe-store";
import { BookmarkPlus, Captions, Cloud, HardDrive, Pencil, Volume2 } from "lucide-react";
import AnimationPreviewGrid, { type AnimationMode } from "./AnimationPreviewGrid";
import AutoCaptionDrawer from "./AutoCaptionDrawer";
import BlurKeyframeControl from "./BlurKeyframeControl";
import EasingGraphEditor from "./EasingGraphEditor";
import { EasingControlButton } from "./EasingPicker";
import PremiereKeyframeLane, { resolveActiveSegment } from "./PremiereKeyframeLane";
import PropertyKeyframeRows, { type PropRowConfig } from "./PropertyKeyframeRows";
import { PosterizeFpsControl } from "./EffectsLibraryPanel";
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DiamondIcon,
  EyeIcon,
  EyeOffIcon,
  PlayIcon,
  PlusIcon,
  SubtitleIcon,
  TrashIcon,
  XIcon,
} from "./icons";
import {
  ColorField,
  EmptyHint,
  Field,
  FieldGroup,
  Panel,
  Segmented,
  SliderField,
} from "./ui";
import { useI18n } from "@/lib/i18n";

const STYLE_KEYS = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "color",
  "outlineWidth",
  "outlineColor",
  "transform",
  "align",
  "enter",
  "exit",
  "animDuration",
  "loopSpeed",
  "bgColor",
  "bgOpacity",
  "bgPadding",
  "bgRadius",
  "shadowColor",
  "shadowBlur",
  "shadowOpacity",
  "rotation",
] as const;

type LayerStyle = Pick<TextLayer, (typeof STYLE_KEYS)[number]>;

type CustomTextPreset = {
  id: string;
  name: string;
  style: LayerStyle;
};

type EditorTab = "style" | "animate" | "layout" | "keys";

const CUSTOM_PRESETS_KEY = "fasttrack-custom-text-presets";

function readCustomPresets(): CustomTextPreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomTextPreset =>
        Boolean(item) &&
        typeof (item as CustomTextPreset).id === "string" &&
        typeof (item as CustomTextPreset).name === "string" &&
        Boolean((item as CustomTextPreset).style),
    );
  } catch {
    return [];
  }
}

function writeCustomPresets(presets: CustomTextPreset[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // Ignore quota errors.
  }
}

function pickStyle(layer: TextLayer): LayerStyle {
  return {
    fontFamily: layer.fontFamily,
    fontSize: layer.fontSize,
    fontWeight: layer.fontWeight,
    letterSpacing: layer.letterSpacing,
    lineHeight: layer.lineHeight,
    color: layer.color,
    outlineWidth: layer.outlineWidth,
    outlineColor: layer.outlineColor,
    transform: layer.transform,
    align: layer.align,
    enter: layer.enter,
    exit: layer.exit,
    animDuration: layer.animDuration,
    loopSpeed: layer.loopSpeed,
    bgColor: layer.bgColor,
    bgOpacity: layer.bgOpacity,
    bgPadding: layer.bgPadding,
    bgRadius: layer.bgRadius,
    shadowColor: layer.shadowColor,
    shadowBlur: layer.shadowBlur,
    shadowOpacity: layer.shadowOpacity,
    rotation: layer.rotation,
  };
}

type Props = {
  layers: TextLayer[];
  selectedId: string | null;
  duration: number;
  time: number;
  onSelect: (id: string | null) => void;
  onChange: (id: string, patch: Partial<TextLayer>) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onPreviewAnimation: (
    id: string,
    direction: "enter" | "exit",
    effect: TextAnimation,
  ) => void;
  onSeek?: (time: number) => void;
  onReorderLayer?: (id: string, direction: "up" | "down") => void;
  onBatchAdd?: (
    items: { text: string; start: number; end: number }[],
    stylePatch?: Partial<TextLayer>,
    options?: { replaceExisting?: boolean },
  ) => void;
  clips?: Clip[];
  extraVideoClips?: FreeVideoClip[];
  music?: MediaAsset | null;
  sfxClips?: SfxClip[];
  sfxMuted?: boolean;
  openAutoCaptionSignal?: number;
  savedPresets?: SavedPreset[];
  presetsLoading?: boolean;
  isCloudSignedIn?: boolean;
  onSavePreset?: (input: {
    layer: TextLayer;
    name: string;
    includeText: boolean;
    includeAnimation: boolean;
    sound: PresetSoundRef | null;
  }) => Promise<void> | void;
  onApplyPreset?: (preset: SavedPreset, targetLayerId: string | null) => Promise<void> | void;
  onRenamePreset?: (id: string, name: string) => Promise<void> | void;
  onDeletePreset?: (id: string) => Promise<void> | void;
};

function FontPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GOOGLE_FONTS;
    return GOOGLE_FONTS.filter((font) => font.family.toLowerCase().includes(q));
  }, [query]);

  useEffect(() => {
    if (!open) return;
    filtered.slice(0, 18).forEach((font) => void ensureFont(font.family, 400));
  }, [filtered, open]);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="input flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <span className="truncate" style={{ fontFamily: `"${value}", sans-serif` }}>
          {value}
        </span>
        <ChevronDownIcon className="h-3.5 w-3.5 shrink-0 text-muted" />
      </button>

      {open && (
        <>
          <button
            type="button"
            className="fixed inset-0 z-20 cursor-default"
            aria-label={t("text.closeFonts")}
            onClick={() => setOpen(false)}
          />
          <div className="absolute left-0 right-0 z-30 mt-1 rounded-xl border border-line bg-surface p-1.5 shadow-[0_16px_40px_-16px_rgba(20,20,25,0.35)]">
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("text.searchFont")}
              className="input mb-1"
            />
            <div className="max-h-56 overflow-y-auto">
              {filtered.map((font) => (
                <button
                  key={font.family}
                  type="button"
                  onClick={() => {
                    onChange(font.family);
                    setOpen(false);
                    setQuery("");
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] transition hover:bg-paper cursor-pointer ${
                    font.family === value ? "bg-paper font-semibold text-accent" : "text-ink/85"
                  }`}
                  style={{ fontFamily: `"${font.family}", sans-serif` }}
                >
                  <span className="truncate">{font.family}</span>
                  <span className="shrink-0 text-[9.5px] uppercase tracking-[0.1em] text-muted">
                    {font.category}
                  </span>
                </button>
              ))}
              {filtered.length === 0 && (
                <p className="px-2 py-3 text-[11.5px] text-muted">{t("text.noFonts")}</p>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function TextPanel({
  layers,
  selectedId,
  duration,
  time,
  onSelect,
  onChange,
  onAdd,
  onDelete,
  onDuplicate,
  onPreviewAnimation,
  onSeek,
  onReorderLayer,
  onBatchAdd,
  clips = [],
  extraVideoClips = [],
  music = null,
  sfxClips = [],
  sfxMuted = false,
  openAutoCaptionSignal = 0,
  savedPresets = [],
  presetsLoading = false,
  isCloudSignedIn = false,
  onSavePreset,
  onApplyPreset,
  onRenamePreset,
  onDeletePreset,
}: Props) {
  const { t, lang } = useI18n();
  const isId = lang === "id";
  const layer = layers.find((item) => item.id === selectedId) ?? null;
  const maxEnd = Math.max(0.5, duration);

  const [tab, setTab] = useState<EditorTab>("style");
  const [animMode, setAnimMode] = useState<AnimationMode>("enter");
  const [copiedStyle, setCopiedStyle] = useState<LayerStyle | null>(null);
  const [customPresets, setCustomPresets] = useState<CustomTextPreset[]>([]);
  const [presetModalOpen, setPresetModalOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [incText, setIncText] = useState(true);
  const [incAnim, setIncAnim] = useState(true);
  const [incSound, setIncSound] = useState(false);
  const [pickedSfxId, setPickedSfxId] = useState<string>("");
  const [savingPreset, setSavingPreset] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [srtOpen, setSrtOpen] = useState(false);
  const [autoCaptionOpen, setAutoCaptionOpen] = useState(false);
  const [srtInput, setSrtInput] = useState("");
  const [srtDuration, setSrtDuration] = useState(2.5);

  useEffect(() => {
    if (openAutoCaptionSignal > 0) {
      setAutoCaptionOpen(true);
      setSrtOpen(false);
    }
  }, [openAutoCaptionSignal]);

  useEffect(() => {
    const loaded = readCustomPresets();
    if (!loaded.length) return;
    setCustomPresets(loaded);
    for (const preset of loaded) {
      void ensureFont(preset.style.fontFamily, preset.style.fontWeight);
    }
  }, []);

  useEffect(() => {
    for (const preset of savedPresets) {
      if (preset.textPatch?.fontFamily) {
        void ensureFont(preset.textPatch.fontFamily, preset.textPatch.fontWeight ?? 700);
      }
    }
  }, [savedPresets]);

  useEffect(() => {
    for (const preset of TEXT_PRESETS) {
      void ensureFont(preset.patch.fontFamily, preset.patch.fontWeight);
    }
  }, []);

  // Keep Animate sub-tab matched when user picks a loop vs entrance layer
  useEffect(() => {
    if (!layer || tab !== "animate") return;
    if (isLoopEffect(layer.enter)) {
      setAnimMode((prev) => (prev === "enter" ? "loop" : prev));
    }
  }, [layer?.id]);

  const copyStyle = () => {
    if (!layer) return;
    setCopiedStyle(pickStyle(layer));
  };

  const pasteStyle = () => {
    if (!layer || !copiedStyle) return;
    onChange(layer.id, copiedStyle);
    void ensureFont(copiedStyle.fontFamily, copiedStyle.fontWeight);
  };

  const openSavePresetDrawer = () => {
    if (!layer) return;
    setPresetName(layer.text.trim().slice(0, 28) || "My Preset");
    setIncText(true);
    setIncAnim(true);
    // Pick the SFX clip closest to the text layer's start time by default.
    if (sfxClips.length > 0) {
      const closest = [...sfxClips].sort(
        (a, b) => Math.abs(a.start - layer.start) - Math.abs(b.start - layer.start),
      )[0];
      setPickedSfxId(closest.id);
      setIncSound(Math.abs(closest.start - layer.start) <= 1.5);
    } else {
      setPickedSfxId("");
      setIncSound(false);
    }
    setPresetModalOpen(true);
  };

  const handleConfirmSavePreset = async () => {
    if (!layer) return;
    const cleanName = presetName.trim().slice(0, 40);
    if (!cleanName || (!incText && !incAnim && !incSound)) return;
    const pickedSfx = incSound ? sfxClips.find((s) => s.id === pickedSfxId) ?? null : null;
    const soundRef: PresetSoundRef | null = pickedSfx
      ? {
          assetId: pickedSfx.asset.id,
          url: pickedSfx.asset.url,
          label: pickedSfx.label,
          kind: pickedSfx.kind,
          duration: pickedSfx.asset.duration,
          volume: pickedSfx.volume,
          trimStart: pickedSfx.trimStart,
          trimEnd: pickedSfx.trimEnd,
          fadeIn: pickedSfx.fadeIn,
          fadeOut: pickedSfx.fadeOut,
          offset: Math.max(-2, Math.min(5, Math.round((pickedSfx.start - layer.start) * 100) / 100)),
        }
      : null;

    if (onSavePreset) {
      setSavingPreset(true);
      try {
        await onSavePreset({
          layer,
          name: cleanName,
          includeText: incText,
          includeAnimation: incAnim,
          sound: soundRef,
        });
        setPresetModalOpen(false);
        setPresetName("");
      } finally {
        setSavingPreset(false);
      }
      return;
    }

    // Legacy fallback if parent doesn't supply onSavePreset
    const next: CustomTextPreset[] = [
      {
        id: `cp_${Date.now().toString(36)}`,
        name: cleanName.slice(0, 24),
        style: pickStyle(layer),
      },
      ...customPresets,
    ].slice(0, 12);
    setCustomPresets(next);
    writeCustomPresets(next);
    setPresetModalOpen(false);
    setPresetName("");
  };

  const deleteCustomPreset = (id: string) => {
    const next = customPresets.filter((item) => item.id !== id);
    setCustomPresets(next);
    writeCustomPresets(next);
  };

  function handleImportSubtitles() {
    if (!onBatchAdd) return;
    const items = parseSubtitlesOrLines(srtInput, time, Math.max(0.5, duration), srtDuration);
    if (!items.length) return;
    onBatchAdd(items);
    setSrtInput("");
    setSrtOpen(false);
  }

  function handlePickAnimation(effect: TextAnimation) {
    if (!layer) return;
    if (animMode === "exit") {
      onChange(layer.id, { exit: effect });
      if (effect !== "none") onPreviewAnimation(layer.id, "exit", effect);
      return;
    }
    onChange(layer.id, { enter: effect });
    if (effect !== "none") onPreviewAnimation(layer.id, "enter", effect);
  }

  const activeAnimValue: TextAnimation = layer
    ? animMode === "exit"
      ? layer.exit
      : animMode === "loop"
        ? isLoopEffect(layer.enter)
          ? layer.enter
          : "none"
        : isLoopEffect(layer.enter)
          ? "none"
          : layer.enter
    : "none";

  const kfCount = layer?.keyframes?.length ?? 0;

  return (
    <Panel
      flat
      title={t("text.title")}
      action={
        <div className="flex items-center gap-1">
          {onBatchAdd && (
            <>
              <button
                type="button"
                onClick={() => {
                  setAutoCaptionOpen((prev) => !prev);
                  setSrtOpen(false);
                }}
                title={isId ? "Generate caption otomatis dengan Whisper AI" : "Auto-generate captions with Whisper AI"}
                className={`focus-ring inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  autoCaptionOpen
                    ? "border-accent bg-accent text-accent-ink"
                    : "border-line bg-paper text-ink hover:border-accent/50"
                }`}
              >
                <Captions className="h-3 w-3" /> {isId ? "Auto" : "Captions"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSrtOpen((prev) => !prev);
                  setAutoCaptionOpen(false);
                }}
                title="Batch add subtitles or paste SRT"
                className={`focus-ring inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  srtOpen
                    ? "border-accent bg-accent text-accent-ink"
                    : "border-line bg-paper text-ink hover:border-accent/50"
                }`}
              >
                <SubtitleIcon className="h-3 w-3" /> SRT
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onAdd}
            className="focus-ring inline-flex items-center gap-1 rounded-lg border border-accent/40 bg-accent/10 px-2 py-1 text-[10.5px] font-semibold text-accent transition hover:bg-accent/20 cursor-pointer whitespace-nowrap shrink-0"
          >
            <PlusIcon className="h-3 w-3" /> {t("text.addLayer")}
          </button>
        </div>
      }
    >
      {/* Inline On-Device Whisper Auto Caption drawer */}
      {autoCaptionOpen && onBatchAdd && (
        <AutoCaptionDrawer
          clips={clips}
          extraVideoClips={extraVideoClips}
          sfxClips={sfxClips}
          sfxMuted={sfxMuted}
          music={music}
          duration={duration}
          hasExistingCaptions={layers.some((l) => Boolean(l.captionBatchId))}
          onSeek={onSeek}
          onClose={() => setAutoCaptionOpen(false)}
          onApplyCaptions={(items, stylePatch, options) => {
            onBatchAdd(items, stylePatch, options);
          }}
        />
      )}

      {/* Inline SRT / batch captions drawer */}
      {srtOpen && onBatchAdd && (
        <div className="mb-3 space-y-2 rounded-xl border border-accent/35 bg-paper/75 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-ink">Batch subtitles / SRT</span>
            <button
              type="button"
              onClick={() => setSrtOpen(false)}
              className="text-muted hover:text-ink cursor-pointer"
              aria-label="Close"
            >
              <XIcon className="h-3.5 w-3.5" />
            </button>
          </div>
          <textarea
            value={srtInput}
            onChange={(e) => setSrtInput(e.target.value)}
            rows={4}
            placeholder={"Paste SRT timestamps or one line per caption:\nFirst caption\nSecond caption"}
            className="input resize-none font-mono text-[10.5px] leading-relaxed"
          />
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-[10.5px] text-muted">
              <span>Sec/line</span>
              <input
                type="number"
                min={0.5}
                max={15}
                step={0.5}
                value={srtDuration}
                onChange={(e) => setSrtDuration(clamp(Number(e.target.value) || 2.5, 0.5, 15))}
                className="input w-14 px-1.5 py-0.5 text-[10.5px] tabular-nums"
              />
            </label>
            <button
              type="button"
              onClick={handleImportSubtitles}
              disabled={!srtInput.trim()}
              className="btn btn-primary h-7 px-3 py-0 text-[11px]"
            >
              Add captions
            </button>
          </div>
        </div>
      )}

      {/* Compact Layer List */}
      <div className="space-y-1.5">
        {layers.length === 0 && <EmptyHint>{t("text.empty")}</EmptyHint>}
        {layers.length > 0 && (
          <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
            {layers.map((item, idx) => {
              const active = time >= item.start && time <= item.end;
              const selected = item.id === selectedId;
              return (
                <div
                  key={item.id}
                  className={`group flex items-center gap-1 rounded-[10px] border px-2 py-1 transition ${
                    selected
                      ? "border-accent/65 bg-accent/[0.09]"
                      : "border-line bg-paper/45 hover:border-line-strong"
                  } ${item.hidden ? "opacity-50" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(item.id)}
                    className="focus-ring flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        active && !item.hidden ? "bg-accent" : "bg-line-strong"
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11.5px] font-medium text-ink">
                        {item.text.trim() || t("text.untitled")}
                      </span>
                      <span className="block font-mono text-[9.5px] tabular-nums text-muted">
                        {formatTime(item.start, true)} – {formatTime(item.end, true)}
                      </span>
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {onReorderLayer && layers.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={idx === layers.length - 1}
                          onClick={() => onReorderLayer(item.id, "up")}
                          title="Bring forward"
                          aria-label="Bring forward"
                          className="focus-ring rounded p-1 text-muted transition hover:text-ink disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowUpIcon className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onReorderLayer(item.id, "down")}
                          title="Send backward"
                          aria-label="Send backward"
                          className="focus-ring rounded p-1 text-muted transition hover:text-ink disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowDownIcon className="h-3 w-3" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onChange(item.id, { hidden: !item.hidden })}
                      title={item.hidden ? "Show layer" : "Hide layer"}
                      aria-label={item.hidden ? "Show layer" : "Hide layer"}
                      className="focus-ring rounded p-1 text-muted transition hover:text-ink cursor-pointer"
                    >
                      {item.hidden ? (
                        <EyeOffIcon className="h-3.5 w-3.5" />
                      ) : (
                        <EyeIcon className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicate(item.id)}
                      title={t("text.duplicate")}
                      aria-label={t("text.duplicateAria")}
                      className="focus-ring rounded p-1 text-muted transition hover:text-ink cursor-pointer"
                    >
                      <CopyIcon className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      title="Delete"
                      aria-label={t("text.deleteAria")}
                      className="focus-ring rounded p-1 text-muted transition hover:text-red-400 cursor-pointer"
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Active Layer Workspace */}
      {layer && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          {/* Always-accessible content editor */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="label">{t("text.content")}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={copyStyle}
                  title={t("text.styleHint")}
                  className="focus-ring rounded-md border border-line bg-paper px-1.5 py-0.5 text-[10px] font-medium text-muted transition hover:border-line-strong hover:text-ink cursor-pointer"
                >
                  {copiedStyle ? "Copied" : t("text.copy")}
                </button>
                <button
                  type="button"
                  onClick={pasteStyle}
                  disabled={!copiedStyle}
                  className="focus-ring rounded-md border border-line bg-paper px-1.5 py-0.5 text-[10px] font-medium text-muted transition hover:border-line-strong hover:text-ink disabled:opacity-35 cursor-pointer"
                >
                  {t("text.paste")}
                </button>
              </div>
            </div>
            <textarea
              value={layer.text}
              onChange={(event) => onChange(layer.id, { text: event.target.value })}
              rows={2}
              className="input resize-none leading-snug"
              placeholder={t("text.placeholder")}
            />
          </div>

          {/* CapCut-style 4-tab bar */}
          <div
            role="tablist"
            className="grid grid-cols-4 gap-0.5 rounded-[11px] border border-line bg-paper p-0.5"
          >
            {(
              [
                { id: "style", label: t("text.tabStyle") },
                { id: "animate", label: t("text.tabAnimate") },
                { id: "layout", label: t("text.tabLayout") },
                { id: "keys", label: t("text.tabKeys") },
              ] as { id: EditorTab; label: string }[]
            ).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setTab(item.id);
                    if (item.id === "animate" && isLoopEffect(layer.enter)) {
                      setAnimMode("loop");
                    }
                  }}
                  className={`focus-ring relative flex h-7 items-center justify-center gap-1 rounded-[8px] px-1 text-[10.5px] font-semibold transition cursor-pointer ${
                    active
                      ? "bg-accent text-accent-ink font-bold shadow-sm"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  <span className="truncate">{item.label}</span>
                  {item.id === "keys" && kfCount > 0 && (
                    <span
                      className={`inline-flex h-3.5 min-w-[14px] items-center justify-center rounded-full px-1 font-mono text-[8.5px] leading-none ${
                        active ? "bg-accent-ink/20 text-accent-ink" : "bg-accent/20 text-accent"
                      }`}
                    >
                      {kfCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* TAB 1: STYLE */}
          {tab === "style" && (
            <div className="space-y-3 animate-in">
              {/* Visual style preset strip */}
              <div className="space-y-1.5">
                <div className="label">{t("text.presetsSection")}</div>
                <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
                  {TEXT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      title={t("text.applyPreset", { name: preset.name })}
                      onClick={() => {
                        onChange(layer.id, preset.patch);
                        void ensureFont(preset.patch.fontFamily, preset.patch.fontWeight);
                      }}
                      className="focus-ring flex w-[64px] shrink-0 flex-col items-center overflow-hidden rounded-[10px] border border-line bg-stage/95 transition hover:border-accent/65 cursor-pointer"
                    >
                      <span
                        className="flex h-10 w-full items-center justify-center text-[17px] leading-none"
                        style={{
                          fontFamily: `"${preset.patch.fontFamily}", sans-serif`,
                          fontWeight: preset.patch.fontWeight,
                          color: preset.patch.color || "#ffffff",
                          textTransform:
                            preset.patch.transform === "uppercase" ? "uppercase" : undefined,
                          textShadow:
                            preset.patch.outlineWidth > 0
                              ? `0 0 2px ${preset.patch.outlineColor}`
                              : undefined,
                        }}
                      >
                        Aa
                      </span>
                      <span className="w-full truncate bg-paper/90 px-1 py-0.5 text-center text-[9px] font-medium text-muted">
                        {preset.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Typography */}
              <div className="space-y-2.5 border-t border-line pt-3">
                <div className="label">{t("text.fontSection")}</div>
                <FontPicker
                  value={layer.fontFamily}
                  onChange={(fontFamily) => onChange(layer.id, { fontFamily })}
                />
                <div className="grid grid-cols-2 gap-2">
                  <Field label={t("text.size")} hint={`${layer.fontSize}px`}>
                    <input
                      type="number"
                      min={8}
                      max={320}
                      value={layer.fontSize}
                      onChange={(event) =>
                        onChange(layer.id, {
                          fontSize: clamp(Number(event.target.value) || 8, 8, 320),
                        })
                      }
                      className="input h-8 tabular-nums"
                    />
                  </Field>
                  <Field label={t("text.weight")}>
                    <select
                      value={layer.fontWeight}
                      onChange={(event) =>
                        onChange(layer.id, { fontWeight: Number(event.target.value) })
                      }
                      className="input h-8"
                    >
                      {FONT_WEIGHTS.map((weight) => (
                        <option key={weight} value={weight}>
                          {weight}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <FieldGroup label={t("text.letterCase")}>
                    <Segmented<TextTransform>
                      value={layer.transform}
                      onChange={(transform) => onChange(layer.id, { transform })}
                      options={[
                        { value: "none", label: "Aa" },
                        { value: "uppercase", label: "AA" },
                        { value: "lowercase", label: "aa" },
                      ]}
                    />
                  </FieldGroup>
                  <FieldGroup label={t("text.align")}>
                    <div
                      role="group"
                      aria-label={t("text.align")}
                      className="grid grid-cols-3 gap-0.5 rounded-[10px] border border-line bg-paper p-0.5"
                    >
                      {(
                        [
                          { value: "left", label: t("text.left"), Icon: AlignLeftIcon },
                          { value: "center", label: t("text.center"), Icon: AlignCenterIcon },
                          { value: "right", label: t("text.right"), Icon: AlignRightIcon },
                        ] as const
                      ).map(({ value, label, Icon }) => {
                        const active = layer.align === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            onClick={() => onChange(layer.id, { align: value })}
                            aria-label={label}
                            aria-pressed={active}
                            title={label}
                            className={`focus-ring grid h-7 place-items-center rounded-[7px] transition cursor-pointer ${
                              active
                                ? "bg-surface text-accent shadow-sm"
                                : "text-muted hover:text-ink"
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </button>
                        );
                      })}
                    </div>
                  </FieldGroup>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <SliderField
                    label={t("text.kerning")}
                    value={layer.letterSpacing}
                    min={-12}
                    max={40}
                    step={0.5}
                    onChange={(letterSpacing) => onChange(layer.id, { letterSpacing })}
                    suffix="px"
                  />
                  <SliderField
                    label={t("text.lineHeight")}
                    value={layer.lineHeight}
                    min={0.7}
                    max={2.4}
                    step={0.01}
                    onChange={(lineHeight) => onChange(layer.id, { lineHeight })}
                    format={(v) => v.toFixed(2)}
                  />
                </div>
                <SliderField
                  label={t("text.maxWidth")}
                  value={Math.round(layer.maxWidth * 100)}
                  min={30}
                  max={100}
                  onChange={(value) => onChange(layer.id, { maxWidth: value / 100 })}
                  suffix="%"
                />
              </div>

              {/* Color & Stroke */}
              <div className="space-y-2.5 border-t border-line pt-3">
                <div className="grid grid-cols-2 gap-2">
                  <ColorField
                    label={t("text.color")}
                    value={layer.color}
                    onChange={(color) => onChange(layer.id, { color })}
                  />
                  <ColorField
                    label={t("text.outlineColor")}
                    value={layer.outlineColor}
                    onChange={(outlineColor) => onChange(layer.id, { outlineColor })}
                  />
                </div>
                <SliderField
                  label={t("text.outlineWidth")}
                  value={layer.outlineWidth}
                  min={0}
                  max={24}
                  step={0.5}
                  onChange={(outlineWidth) => onChange(layer.id, { outlineWidth })}
                  suffix="px"
                />
              </div>

              {/* Box & Shadow */}
              <div className="space-y-2.5 border-t border-line pt-3">
                <div className="label">{t("text.styleEffects")}</div>
                {/* Background Box */}
                <div className="space-y-1.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_102px] items-center gap-2">
                    <SliderField
                      label={t("text.bgBox")}
                      value={layer.bgOpacity ?? 0}
                      min={0}
                      max={1}
                      step={0.05}
                      onChange={(bgOpacity) =>
                        onChange(layer.id, {
                          bgOpacity,
                          bgColor: layer.bgColor ?? "#000000",
                        })
                      }
                      format={(v) => `${Math.round(v * 100)}%`}
                    />
                    <ColorField
                      label={t("text.bgColor")}
                      value={layer.bgColor ?? "#000000"}
                      onChange={(bgColor) => onChange(layer.id, { bgColor })}
                    />
                  </div>
                  {(layer.bgOpacity ?? 0) > 0.01 && (
                    <div className="grid grid-cols-2 gap-2">
                      <SliderField
                        label={t("text.bgPadding")}
                        value={layer.bgPadding ?? 24}
                        min={6}
                        max={64}
                        step={2}
                        onChange={(bgPadding) => onChange(layer.id, { bgPadding })}
                        suffix="px"
                      />
                      <SliderField
                        label={t("text.bgRadius")}
                        value={layer.bgRadius ?? 18}
                        min={0}
                        max={64}
                        step={2}
                        onChange={(bgRadius) => onChange(layer.id, { bgRadius })}
                        suffix="px"
                      />
                    </div>
                  )}
                </div>

                {/* Drop Shadow */}
                <div className="space-y-1.5 border-t border-line/70 pt-2">
                  <div className="grid grid-cols-[minmax(0,1fr)_102px] items-center gap-2">
                    <SliderField
                      label={t("text.shadow")}
                      value={layer.shadowBlur ?? 0}
                      min={0}
                      max={48}
                      step={1}
                      onChange={(shadowBlur) =>
                        onChange(layer.id, {
                          shadowBlur,
                          shadowColor: layer.shadowColor ?? "#000000",
                          shadowOpacity: layer.shadowOpacity ?? 0.65,
                        })
                      }
                      suffix="px"
                    />
                    <ColorField
                      label={t("text.shadowColor")}
                      value={layer.shadowColor ?? "#000000"}
                      onChange={(shadowColor) => onChange(layer.id, { shadowColor })}
                    />
                  </div>
                  {(layer.shadowBlur ?? 0) > 0 && (
                    <SliderField
                      label={t("text.shadowOpacity")}
                      value={layer.shadowOpacity ?? 0.65}
                      min={0.1}
                      max={1}
                      step={0.05}
                      onChange={(shadowOpacity) => onChange(layer.id, { shadowOpacity })}
                      format={(v) => `${Math.round(v * 100)}%`}
                    />
                  )}
                </div>

                {/* Keyframeable Blur */}
                <div className="border-t border-line/70 pt-2">
                  <BlurKeyframeControl
                    label={isId ? "Blur Teks" : "Text Blur"}
                    baseBlur={layer.blur ?? 0}
                    blurKeyframes={layer.blurKeyframes}
                    time={time}
                    minTime={layer.start}
                    maxTime={Math.max(layer.start + 0.1, layer.end)}
                    onChangeBase={(blur) => onChange(layer.id, { blur })}
                    onChangeKeyframes={(blurKeyframes) =>
                      onChange(layer.id, { blurKeyframes })
                    }
                    onSeek={onSeek}
                  />
                </div>
              </div>

              {/* Saved Presets: Text Properties + Animation + Sound (Cloud Firestore synced) */}
              <div className="space-y-2 border-t border-line pt-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="label">{t("text.customPresets")}</span>
                    <span
                      title={
                        isCloudSignedIn
                          ? isId
                            ? "Tersinkron ke Cloud Firestore"
                            : "Synced to Cloud Firestore"
                          : isId
                            ? "Tersimpan lokal (masuk untuk sinkron cloud)"
                            : "Stored locally (sign in to cloud sync)"
                      }
                      className={`inline-flex items-center gap-0.5 text-[9.5px] font-medium ${
                        isCloudSignedIn ? "text-emerald-500" : "text-muted"
                      }`}
                    >
                      {isCloudSignedIn ? (
                        <Cloud className="h-3 w-3" />
                      ) : (
                        <HardDrive className="h-3 w-3" />
                      )}
                      <span>{isCloudSignedIn ? "Cloud" : "Local"}</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={openSavePresetDrawer}
                    className="focus-ring inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-2 text-[10px] font-semibold text-accent transition hover:bg-accent/20 cursor-pointer"
                  >
                    <BookmarkPlus className="h-3 w-3" />
                    <span>{isId ? "Simpan" : "Save"}</span>
                  </button>
                </div>

                {presetModalOpen && (
                  <div className="space-y-2 rounded-xl border border-accent/35 bg-paper/80 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-ink">
                        {isId ? "Simpan Preset Lengkap" : "Save Full Preset"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPresetModalOpen(false)}
                        aria-label="Close"
                        className="text-muted hover:text-ink cursor-pointer"
                      >
                        <XIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <input
                      autoFocus
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleConfirmSavePreset();
                        }
                      }}
                      maxLength={40}
                      placeholder={isId ? "Nama preset..." : "Preset name..."}
                      className="input h-8 text-[11.5px]"
                    />
                    <div className="space-y-1 text-[11px]">
                      <label className="flex items-center gap-2 text-ink cursor-pointer">
                        <input
                          type="checkbox"
                          checked={incText}
                          onChange={(e) => setIncText(e.target.checked)}
                          className="accent-[var(--color-accent)]"
                        />
                        <span>{isId ? "Properti Teks (Font, Warna, Box, Shadow)" : "Text Properties (Font, Color, Box, Shadow)"}</span>
                      </label>
                      <label className="flex items-center gap-2 text-ink cursor-pointer">
                        <input
                          type="checkbox"
                          checked={incAnim}
                          onChange={(e) => setIncAnim(e.target.checked)}
                          className="accent-[var(--color-accent)]"
                        />
                        <span>
                          {isId ? "Animasi & Keyframe" : "Animation & Keyframes"}
                          {(layer.keyframes?.length ?? 0) > 0 && (
                            <span className="ml-1 font-mono text-[9.5px] text-muted">
                              ({layer.keyframes?.length} kf)
                            </span>
                          )}
                        </span>
                      </label>
                      <label
                        className={`flex items-center gap-2 ${
                          sfxClips.length ? "text-ink cursor-pointer" : "text-muted opacity-60"
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!sfxClips.length}
                          checked={incSound && sfxClips.length > 0}
                          onChange={(e) => setIncSound(e.target.checked)}
                          className="accent-[var(--color-accent)]"
                        />
                        <span>
                          {isId
                            ? "Suara SFX (tempel otomatis di awal teks)"
                            : "Linked SFX (auto-attached at text start)"}
                        </span>
                      </label>
                    </div>
                    {incSound && sfxClips.length > 0 && (
                      <select
                        value={pickedSfxId}
                        onChange={(e) => setPickedSfxId(e.target.value)}
                        className="input h-8 text-[11px]"
                      >
                        {sfxClips.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label} ({formatTime(s.start, true)})
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      disabled={savingPreset || !presetName.trim() || (!incText && !incAnim && !incSound)}
                      onClick={() => void handleConfirmSavePreset()}
                      className="btn btn-primary h-8 w-full py-0 text-[11px]"
                    >
                      {savingPreset
                        ? isId
                          ? "Menyimpan..."
                          : "Saving..."
                        : isId
                          ? "Simpan Preset"
                          : "Save Preset"}
                    </button>
                  </div>
                )}

                {presetsLoading && savedPresets.length === 0 && (
                  <p className="text-[10.5px] text-muted">
                    {isId ? "Memuat preset cloud..." : "Loading saved presets..."}
                  </p>
                )}

                {savedPresets.length > 0 ? (
                  <div className="space-y-1.5 pt-0.5">
                    {savedPresets.map((preset) => {
                      const isRenaming = renamingId === preset.id;
                      const metaParts: string[] = [];
                      if (preset.animation?.enter && preset.animation.enter !== "none") {
                        metaParts.push(preset.animation.enter);
                      }
                      if (preset.animation?.keyframes?.length) {
                        metaParts.push(`${preset.animation.keyframes.length} kf`);
                      }
                      if (preset.sound) {
                        metaParts.push(preset.sound.label || "SFX");
                      }
                      return (
                        <div
                          key={preset.id}
                          className="group flex items-center gap-2 rounded-lg border border-line bg-surface p-1.5 transition hover:border-accent/55"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (onApplyPreset) {
                                void onApplyPreset(preset, layer.id);
                              } else if (preset.textPatch) {
                                onChange(layer.id, preset.textPatch);
                              }
                            }}
                            title={t("text.applyPreset", { name: preset.name })}
                            className="focus-ring flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                          >
                            <span
                              aria-hidden="true"
                              className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-stage/95 text-[13px] leading-none"
                              style={{
                                fontFamily: preset.textPatch?.fontFamily
                                  ? `"${preset.textPatch.fontFamily}", sans-serif`
                                  : undefined,
                                fontWeight: preset.textPatch?.fontWeight ?? 700,
                                color: preset.textPatch?.color ?? "#ffffff",
                                textShadow:
                                  (preset.textPatch?.outlineWidth ?? 0) > 0
                                    ? `0 0 2px ${preset.textPatch?.outlineColor ?? "#000"}`
                                    : undefined,
                              }}
                            >
                              Aa
                            </span>
                            <span className="min-w-0 flex-1">
                              {isRenaming ? (
                                <input
                                  autoFocus
                                  value={renameDraft}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    e.stopPropagation();
                                    if (e.key === "Enter") {
                                      const clean = renameDraft.trim().slice(0, 40);
                                      if (clean && onRenamePreset) void onRenamePreset(preset.id, clean);
                                      setRenamingId(null);
                                    } else if (e.key === "Escape") {
                                      setRenamingId(null);
                                    }
                                  }}
                                  onBlur={() => {
                                    const clean = renameDraft.trim().slice(0, 40);
                                    if (clean && clean !== preset.name && onRenamePreset) {
                                      void onRenamePreset(preset.id, clean);
                                    }
                                    setRenamingId(null);
                                  }}
                                  maxLength={40}
                                  className="input h-6 px-1.5 text-[11px]"
                                />
                              ) : (
                                <>
                                  <span className="block truncate text-[11px] font-semibold text-ink">
                                    {preset.name}
                                  </span>
                                  <span className="flex min-w-0 items-center gap-1 truncate text-[9.5px] text-muted">
                                    {preset.sound && <Volume2 className="h-2.5 w-2.5 shrink-0 text-sky-500" />}
                                    <span className="truncate">
                                      {metaParts.length ? metaParts.join(" · ") : preset.textPatch?.fontFamily ?? "Style"}
                                    </span>
                                  </span>
                                </>
                              )}
                            </span>
                          </button>
                          <div className="flex shrink-0 items-center gap-0.5 opacity-70 transition group-hover:opacity-100">
                            {onRenamePreset && !isRenaming && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(preset.id);
                                  setRenameDraft(preset.name);
                                }}
                                aria-label="Rename preset"
                                className="focus-ring rounded p-1 text-muted hover:text-ink cursor-pointer"
                              >
                                <Pencil className="h-2.5 w-2.5" />
                              </button>
                            )}
                            {onDeletePreset && (
                              <button
                                type="button"
                                onClick={() => void onDeletePreset(preset.id)}
                                aria-label={t("text.deletePreset", { name: preset.name })}
                                className="focus-ring rounded p-1 text-muted hover:text-red-400 cursor-pointer"
                              >
                                <TrashIcon className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : customPresets.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {customPresets.map((preset) => (
                      <div
                        key={preset.id}
                        className="inline-flex items-center rounded-lg border border-line bg-surface py-0.5 pl-2 pr-1 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onChange(layer.id, preset.style);
                            void ensureFont(preset.style.fontFamily, preset.style.fontWeight);
                          }}
                          className="focus-ring pr-1 font-medium text-ink transition hover:text-accent cursor-pointer"
                          title={t("text.applyPreset", { name: preset.name })}
                        >
                          {preset.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteCustomPreset(preset.id)}
                          aria-label={t("text.deletePreset", { name: preset.name })}
                          className="focus-ring rounded p-0.5 text-muted transition hover:text-ink cursor-pointer"
                        >
                          <XIcon className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  !presetModalOpen && !presetsLoading && (
                    <p className="text-[10.5px] text-muted">
                      {isId
                        ? "Belum ada preset tersimpan. Klik Simpan untuk menyimpan gaya teks, animasi & suara."
                        : "No saved presets yet. Click Save to capture text style, animation & sound."}
                    </p>
                  )
                )}
              </div>
            </div>
          )}

          {/* TAB 2: ANIMATE (CapCut-style live preview cards) */}
          {tab === "animate" && (
            <div className="space-y-2.5 animate-in">
              <div className="flex items-center justify-between gap-2">
                <div className="grid flex-1 grid-cols-3 gap-0.5 rounded-[9px] border border-line bg-paper p-0.5">
                  {(
                    [
                      { value: "enter", label: t("text.animIn") },
                      { value: "exit", label: t("text.animOut") },
                      { value: "loop", label: t("text.animLoop") },
                    ] as { value: AnimationMode; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setAnimMode(opt.value)}
                      className={`focus-ring h-6 rounded-[6px] text-[10.5px] font-semibold transition cursor-pointer ${
                        animMode === opt.value
                          ? "bg-surface text-accent shadow-sm"
                          : "text-muted hover:text-ink"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={activeAnimValue === "none"}
                  onClick={() =>
                    onPreviewAnimation(
                      layer.id,
                      animMode === "exit" ? "exit" : "enter",
                      activeAnimValue,
                    )
                  }
                  title={t("text.replayPreview")}
                  className="focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-line bg-paper px-2 text-[10px] font-semibold text-ink transition hover:border-accent disabled:opacity-35 cursor-pointer"
                >
                  <PlayIcon className="h-3 w-3" />
                </button>
              </div>

              {/* Duration or Loop Speed right above the grid for fast tweaking */}
              {animMode === "loop" && isLoopEffect(layer.enter) ? (
                <div className="space-y-2 border-t border-line pt-2.5">
                  <SliderField
                    label={t("text.loopSpeed")}
                    value={Math.round((layer.loopSpeed ?? 1) * 100)}
                    min={25}
                    max={300}
                    step={5}
                    onChange={(value) => onChange(layer.id, { loopSpeed: value / 100 })}
                    suffix="%"
                  />
                  {layer.end < duration - 0.05 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChange(layer.id, {
                          end: Math.max(layer.start + 0.1, duration),
                        })
                      }
                      className="focus-ring w-full rounded-md border border-line bg-paper py-1.5 text-[10px] font-semibold text-ink transition hover:border-accent cursor-pointer"
                    >
                      {t("text.loopFullLength")}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5 border-t border-line pt-2.5">
                  <SliderField
                    label={t("text.animDuration")}
                    value={layer.animDuration}
                    min={0.1}
                    max={1.5}
                    step={0.05}
                    onChange={(animDuration) => onChange(layer.id, { animDuration })}
                    format={(value) => `${value.toFixed(2)}s`}
                  />
                  {animMode !== "loop" && activeAnimValue !== "none" && (
                    animMode === "exit" ? (
                      <EasingControlButton
                        label="Easing Keluar (Out)"
                        value={layer.exitEasing ?? "easeInCubic"}
                        bezier={layer.exitBezier}
                        onChange={(exitEasing, exitBezier) =>
                          onChange(layer.id, { exitEasing, exitBezier })
                        }
                      />
                    ) : (
                      <EasingControlButton
                        label="Easing Masuk (In)"
                        value={layer.enterEasing ?? "easeOutCubic"}
                        bezier={layer.enterBezier}
                        onChange={(enterEasing, enterBezier) =>
                          onChange(layer.id, { enterEasing, enterBezier })
                        }
                      />
                    )
                  )}
                </div>
              )}

              {/* Live Animated Preview Grid */}
              <AnimationPreviewGrid
                mode={animMode}
                layer={layer}
                activeValue={activeAnimValue}
                onSelect={handlePickAnimation}
              />

              <div className="border-t border-line pt-2.5">
                <PosterizeFpsControl
                  compact
                  value={layer.posterizeFps}
                  onChange={(posterizeFps) => onChange(layer.id, { posterizeFps })}
                />
              </div>
            </div>
          )}

          {/* TAB 3: LAYOUT (Timing, Quick Align, Coordinates, Rotation) */}
          {tab === "layout" && (
            <div className="space-y-3 animate-in">
              <div className="space-y-2">
                <UseTiming layer={layer} duration={duration} maxEnd={maxEnd} onChange={onChange} />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const span = Math.max(0.5, layer.end - layer.start);
                      const nextStart = clamp(time, 0, Math.max(0, maxEnd - 0.2));
                      onChange(layer.id, {
                        start: Number(nextStart.toFixed(2)),
                        end: Number(Math.min(maxEnd, nextStart + span).toFixed(2)),
                      });
                    }}
                    className="focus-ring rounded-md border border-line bg-surface py-1 text-[10px] font-semibold text-ink transition hover:border-accent cursor-pointer"
                  >
                    {t("text.atPlayhead")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(layer.id, { start: 0, end: maxEnd })}
                    className="focus-ring rounded-md border border-line bg-surface py-1 text-[10px] font-semibold text-ink transition hover:border-accent cursor-pointer"
                  >
                    {t("text.loopFullLength")}
                  </button>
                </div>
              </div>

              <div className="space-y-2 border-t border-line pt-3">
                <div className="label">{t("text.positionAlign")}</div>
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() => onChange(layer.id, { x: 0.16 })}
                    className="focus-ring rounded-md border border-line bg-surface px-2 py-1.5 text-[10.5px] font-medium text-ink transition hover:border-accent/55 cursor-pointer"
                  >
                    {t("text.alignLeft")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(layer.id, { x: 0.5 })}
                    className="focus-ring rounded-md border border-line bg-surface px-2 py-1.5 text-[10.5px] font-medium text-ink transition hover:border-accent/55 cursor-pointer"
                  >
                    {t("text.alignCenterX")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(layer.id, { x: 0.84 })}
                    className="focus-ring rounded-md border border-line bg-surface px-2 py-1.5 text-[10.5px] font-medium text-ink transition hover:border-accent/55 cursor-pointer"
                  >
                    {t("text.alignRight")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(layer.id, { y: 0.16 })}
                    className="focus-ring rounded-md border border-line bg-surface px-2 py-1.5 text-[10.5px] font-medium text-ink transition hover:border-accent/55 cursor-pointer"
                  >
                    {t("text.alignTop")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(layer.id, { y: 0.5 })}
                    className="focus-ring rounded-md border border-line bg-surface px-2 py-1.5 text-[10.5px] font-medium text-ink transition hover:border-accent/55 cursor-pointer"
                  >
                    {t("text.alignMiddleY")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(layer.id, { y: 0.84 })}
                    className="focus-ring rounded-md border border-line bg-surface px-2 py-1.5 text-[10.5px] font-medium text-ink transition hover:border-accent/55 cursor-pointer"
                  >
                    {t("text.alignBottom")}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onChange(layer.id, { x: 0.5, y: 0.5, rotation: 0 })}
                  className="btn h-8 w-full py-0 text-[11px]"
                >
                  {t("text.centerCanvas")}
                </button>
              </div>

              <div className="space-y-2 border-t border-line pt-3">
                <div className="grid grid-cols-2 gap-2">
                  <SliderField
                    label={t("text.x")}
                    value={Math.round(layer.x * 100)}
                    min={0}
                    max={100}
                    onChange={(value) => onChange(layer.id, { x: value / 100 })}
                    suffix="%"
                  />
                  <SliderField
                    label={t("text.y")}
                    value={Math.round(layer.y * 100)}
                    min={0}
                    max={100}
                    onChange={(value) => onChange(layer.id, { y: value / 100 })}
                    suffix="%"
                  />
                </div>
                <SliderField
                  label={t("text.rotation")}
                  value={Math.round(layer.rotation ?? 0)}
                  min={-180}
                  max={180}
                  step={1}
                  onChange={(rotation) => onChange(layer.id, { rotation })}
                  suffix="°"
                />
              </div>
            </div>
          )}

          {/* TAB 4: KEYFRAMES */}
          {tab === "keys" && (
            <div className="animate-in">
              <KeyframeSection
                layer={layer}
                time={time}
                onChange={onChange}
                onSeek={onSeek}
              />
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

const KF_MATCH_TOL = 0.08;

function KeyframeSection({
  layer,
  time,
  onChange,
  onSeek,
}: {
  layer: TextLayer;
  time: number;
  onChange: (id: string, patch: Partial<TextLayer>) => void;
  onSeek?: (time: number) => void;
}) {
  const { t } = useI18n();
  const [selectedKfIds, setSelectedKfIds] = useState<string[]>([]);
  const [activeSegEndId, setActiveSegEndId] = useState<string | null>(null);
  const [laneMode, setLaneMode] = useState<"combined" | "props">("combined");
  const [activeProp, setActiveProp] = useState<TransformPropKey>("x");
  const { clipboard, hasClipboard, copyKeyframes } = useKeyframeClipboard();

  const clampedTime = Math.round(clamp(time, layer.start, Math.max(layer.start, layer.end)) * 100) / 100;
  const keyframes = sortKeyframes(layer.keyframes);
  const sampled = sampleTextKeyframes(layer, clampedTime);
  const activeKf = keyframes.find((k) => Math.abs(k.time - clampedTime) <= KF_MATCH_TOL) ?? null;
  const activePropKfs = useMemo(
    () => (laneMode === "props" ? keyframes.filter((k) => keyframeHasProp(k, activeProp)) : keyframes),
    [laneMode, keyframes, activeProp],
  );
  const activeSeg = useMemo(
    () => resolveActiveSegment(activePropKfs, activeSegEndId, clampedTime, KF_MATCH_TOL),
    [activePropKfs, activeSegEndId, clampedTime],
  );
  const activeGraphEasing = activeSeg.target
    ? laneMode === "props"
      ? getKeyframePropEasing(activeSeg.target, activeProp)
      : { easing: activeSeg.target.easing ?? "ease-in-out", bezier: activeSeg.target.bezier }
    : { easing: "ease-in-out" as KeyframeEasing, bezier: undefined };

  function upsertKeyframe(
    patch: Partial<
      Pick<TextKeyframe, "x" | "y" | "scale" | "opacity" | "rotation" | "easing" | "bezier" | "props" | "propEasing">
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
    onChange(layer.id, { keyframes: next });
  }

  function toggleKeyframeAtPlayhead() {
    if (activeKf) {
      const next = keyframes.filter((k) => k.id !== activeKf.id);
      onChange(layer.id, { keyframes: next.length ? next : undefined });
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
    };
    onChange(layer.id, { keyframes: sortKeyframes([...keyframes, created]) });
  }

  function togglePropKeyframe(prop: TransformPropKey) {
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
        onChange(layer.id, { keyframes: next.length ? sortKeyframes(next) : undefined });
      } else {
        const nextProps = [...curr, prop];
        onChange(layer.id, {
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
    onChange(layer.id, { keyframes: sortKeyframes([...keyframes, created]) });
    setActiveSegEndId(created.id);
  }

  function batchUpdateTimes(updates: Array<{ id: string; time: number }>) {
    const map = new Map(updates.map((u) => [u.id, u.time]));
    onChange(layer.id, {
      keyframes: sortKeyframes(
        keyframes.map((k) => (map.has(k.id) ? { ...k, time: map.get(k.id)! } : k)),
      ),
    });
  }

  function batchUpdateEasing(ids: string[], easing: KeyframeEasing, bezier?: BezierCurve) {
    const idSet = new Set(ids);
    onChange(layer.id, {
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
    onChange(layer.id, { keyframes: next.length ? next : undefined });
  }

  function handleCopy(ids: string[]) {
    const idSet = new Set(ids);
    copyKeyframes(keyframes.filter((k) => idSet.has(k.id)));
  }

  function handlePaste() {
    if (!clipboard.length) return;
    const maxEnd = Math.max(layer.start + 0.1, layer.end);
    const pasted: TextKeyframe[] = clipboard.map((item) => ({
      id: uid("kf"),
      time: Math.round(clamp(clampedTime + item.offset, layer.start, maxEnd) * 100) / 100,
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
    onChange(layer.id, { keyframes: sortKeyframes([...keyframes, ...pasted]) });
    setSelectedKfIds(pasted.map((p) => p.id));
    setActiveSegEndId(pasted[pasted.length - 1].id);
  }

  const propRows: PropRowConfig[] = [
    { key: "x", label: "Pos X", color: "#22d3ee", value: Math.round(sampled.x * 100), min: 0, max: 100, step: 1, format: (v) => `${v}%` },
    { key: "y", label: "Pos Y", color: "#a78bfa", value: Math.round(sampled.y * 100), min: 0, max: 100, step: 1, format: (v) => `${v}%` },
    { key: "scale", label: "Scale", color: "#34d399", value: Math.round(sampled.scale * 100), min: 20, max: 300, step: 5, format: (v) => `${v}%` },
    { key: "rotation", label: "Rotate", color: "#fbbf24", value: Math.round(sampled.rotation), min: -180, max: 180, step: 1, format: (v) => `${v}°` },
    { key: "opacity", label: "Opacity", color: "#f472b6", value: Math.round(sampled.opacity * 100), min: 0, max: 100, step: 2, format: (v) => `${v}%` },
  ];

  return (
    <div className="space-y-2.5 pt-1">
      <div className="flex items-center justify-end">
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

      <PremiereKeyframeLane
        label={t("text.keyframes")}
        rangeStart={layer.start}
        rangeEnd={Math.max(layer.start + 0.1, layer.end)}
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
        onToggleKeyframe={laneMode === "props" ? () => togglePropKeyframe(activeProp) : toggleKeyframeAtPlayhead}
        isAtKeyframe={
          laneMode === "props"
            ? activePropKfs.some((k) => Math.abs(k.time - clampedTime) <= KF_MATCH_TOL)
            : Boolean(activeKf)
        }
        compact={laneMode === "props"}
      />

      {keyframes.length > 0 && (
        <div className="space-y-2.5">
          {laneMode === "props" ? (
            <PropertyKeyframeRows
              rows={propRows}
              keyframes={keyframes}
              rangeStart={layer.start}
              rangeEnd={Math.max(layer.start + 0.1, layer.end)}
              currentTime={clampedTime}
              activeProp={activeProp}
              activeSegmentEndId={activeSegEndId}
              onSelectProp={setActiveProp}
              onSelectSegmentEndId={setActiveSegEndId}
              onTogglePropKeyframe={togglePropKeyframe}
              onChangePropValue={(prop, value) => {
                if (prop === "x") upsertKeyframe({ x: value / 100 });
                else if (prop === "y") upsertKeyframe({ y: value / 100 });
                else if (prop === "scale") upsertKeyframe({ scale: value / 100 });
                else if (prop === "opacity") upsertKeyframe({ opacity: value / 100 });
                else upsertKeyframe({ rotation: value });
              }}
              onUpdateKeyframeTime={(id, nextTime) => batchUpdateTimes([{ id, time: nextTime }])}
              onSeek={onSeek}
            />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <SliderField label={t("text.kfPosX")} value={Math.round(sampled.x * 100)} min={0} max={100} step={1} onChange={(v) => upsertKeyframe({ x: v / 100 })} suffix="%" />
                <SliderField label={t("text.kfPosY")} value={Math.round(sampled.y * 100)} min={0} max={100} step={1} onChange={(v) => upsertKeyframe({ y: v / 100 })} suffix="%" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <SliderField label={t("text.kfScale")} value={Math.round(sampled.scale * 100)} min={20} max={300} step={5} onChange={(v) => upsertKeyframe({ scale: v / 100 })} suffix="%" />
                <SliderField label={t("text.kfOpacity")} value={Math.round(sampled.opacity * 100)} min={0} max={100} step={2} onChange={(v) => upsertKeyframe({ opacity: v / 100 })} suffix="%" />
              </div>
              <SliderField label={t("text.rotation")} value={Math.round(sampled.rotation)} min={-180} max={180} step={1} onChange={(v) => upsertKeyframe({ rotation: v })} suffix="°" />
            </>
          )}

          {activeSeg.target && (
            <div className="border-t border-line pt-2">
              <EasingGraphEditor
                label={t("text.kfEasing")}
                easing={activeGraphEasing.easing}
                bezier={activeGraphEasing.bezier}
                segmentLabel={activeSeg.label}
                compact
                onChange={(easing, bezier) =>
                  batchUpdateEasing([activeSeg.target!.id], easing, bezier)
                }
                onApplyAll={(easing, bezier) =>
                  onChange(
                    layer.id,
                    {
                      keyframes: sortKeyframes(
                        keyframes.map((k) =>
                          laneMode === "props"
                            ? { ...k, propEasing: { ...(k.propEasing ?? {}), [activeProp]: { easing, bezier } } }
                            : { ...k, easing, bezier },
                        ),
                      ),
                    },
                  )
                }
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function UseTiming({
  layer,
  duration,
  maxEnd,
  onChange,
}: {
  layer: TextLayer;
  duration: number;
  maxEnd: number;
  onChange: (id: string, patch: Partial<TextLayer>) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-2 gap-2">
      <Field label={t("text.showAt")} hint={formatTime(layer.start, true)}>
        <input
          type="number"
          min={0}
          max={Math.max(0, layer.end - 0.1)}
          step={0.1}
          value={Number(layer.start.toFixed(2))}
          onChange={(event) => {
            const start = clamp(Number(event.target.value) || 0, 0, Math.max(0, duration - 0.1));
            onChange(layer.id, { start, end: Math.max(start + 0.1, layer.end) });
          }}
          className="input h-8 tabular-nums"
        />
      </Field>
      <Field label={t("text.hideAt")} hint={formatTime(layer.end, true)}>
        <input
          type="number"
          min={layer.start + 0.1}
          max={maxEnd}
          step={0.1}
          value={Number(layer.end.toFixed(2))}
          onChange={(event) => {
            const end = clamp(
              Number(event.target.value) || 0,
              layer.start + 0.1,
              Math.max(layer.start + 0.1, maxEnd),
            );
            onChange(layer.id, { end });
          }}
          className="input h-8 tabular-nums"
        />
      </Field>
    </div>
  );
}

function parseSrtTimestamp(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  const s = Number(m[3]);
  const ms = Number(m[4].padEnd(3, "0"));
  return h * 3600 + min * 60 + s + ms / 1000;
}

function parseSubtitlesOrLines(
  raw: string,
  startAt: number,
  maxDuration: number,
  secPerLine: number,
): { text: string; start: number; end: number }[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  if (/-->/.test(normalized)) {
    const blocks = normalized.split(/\n{2,}/);
    const out: { text: string; start: number; end: number }[] = [];
    for (const block of blocks) {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      const timeIdx = lines.findIndex((l) => l.includes("-->"));
      if (timeIdx < 0) continue;
      const [a, b] = lines[timeIdx].split("-->");
      const start = parseSrtTimestamp(a);
      const end = parseSrtTimestamp(b);
      const text = lines.slice(timeIdx + 1).join("\n").trim();
      if (start === null || end === null || !text) continue;
      const clampedStart = clamp(start, 0, Math.max(0, maxDuration - 0.1));
      const clampedEnd = clamp(Math.max(clampedStart + 0.3, end), clampedStart + 0.1, maxDuration);
      out.push({ text, start: clampedStart, end: clampedEnd });
    }
    if (out.length) return out;
  }

  const lines = normalized.split("\n").map((l) => l.trim()).filter(Boolean);
  const out: { text: string; start: number; end: number }[] = [];
  let cursor = clamp(startAt, 0, Math.max(0, maxDuration - 0.3));
  for (const text of lines) {
    const start = Number(cursor.toFixed(2));
    const end = Number(Math.min(maxDuration, start + secPerLine).toFixed(2));
    if (end - start < 0.2) break;
    out.push({ text, start, end });
    cursor = end;
    if (cursor >= maxDuration - 0.1) break;
  }
  return out;
}
