"use client";

import { useState, type ReactNode } from "react";
import { clamp, formatTime } from "@/lib/format";
import {
  type AdjustmentLayer,
  type Clip,
  type ClipTransition,
  type FreeVideoClip,
  type ImageOverlay,
  type MediaAsset,
  type NestedSequence,
  type PosterizeFps,
  type PresetSoundRef,
  type SavedPreset,
  type SfxBookmark,
  type SfxCategory,
  type SfxClip,
  type TextAnimation,
  type TextLayer,
  type TimelineItem,
  type VideoFrame,
  clipSpeed,
  effectiveClipSourceDuration,
  freeVideoClipLength,
  MAX_CLIPS,
  sfxClipLength,
} from "@/lib/types";
import BlurKeyframeControl from "./BlurKeyframeControl";
import TransformKeyframeControl from "./TransformKeyframeControl";
import { PosterizeFpsControl } from "./EffectsLibraryPanel";
import type { StudioSelection } from "./StudioTimeline";
import TextPanel from "./TextPanel";
import OverlayPanel from "./OverlayPanel";
import AdjustmentPanel from "./AdjustmentPanel";
import TransitionPanel from "./TransitionPanel";
import VideoFramePanel from "./VideoFramePanel";
import AudioPanel from "./AudioPanel";
import { ChevronDown, ChevronUp, Eraser, FolderInput, FolderOpen, ScanFace, Scissors, Ungroup } from "lucide-react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  FlipHIcon,
  FlipVIcon,
  MicIcon,
  RotateCwIcon,
  ScissorsIcon,
  TrashIcon,
  VolumeIcon,
  VolumeMuteIcon,
} from "./icons";
import { useI18n } from "@/lib/i18n";

type Props = {
  clips: Clip[];
  timeline: TimelineItem[];
  totalDuration: number;
  exportWidth: number;
  exportHeight: number;
  layers: TextLayer[];
  music: MediaAsset | null;
  videoFrame: VideoFrame;
  time: number;
  selection: StudioSelection;
  sourceVolume: number;
  masterMuted: boolean;
  musicVolume: number;
  musicOffset: number;
  musicFadeIn: number;
  musicFadeOut: number;
  canSplit: boolean;
  splitReason: string | null;
  onSelect: (sel: StudioSelection) => void;
  onClipTrim: (key: string, start: number, end: number) => void;
  onClipVolume: (key: string, volume: number) => void;
  onClipSpeed: (key: string, speed: number) => void;
  onClipTransform?: (
    key: string,
    patch: Partial<
      Pick<
        Clip,
        | "flipH"
        | "flipV"
        | "rotate"
        | "zoom"
        | "posterizeFps"
        | "blur"
        | "blurKeyframes"
        | "transformKeyframes"
      >
    >,
  ) => void;
  onClipToggleMute: (key: string) => void;
  onClipReorder: (from: number, to: number) => void;
  onClipSplit: () => void;
  onClipDuplicate: (key: string) => void;
  onClipDelete: (key: string) => void;
  onTransitionChange: (key: string, transition: ClipTransition) => void;
  onTransitionApplyAll?: (transition: ClipTransition) => void;
  onTransitionPreview: (key: string) => void;
  onFrameChange: (frame: VideoFrame) => void;
  onLayerChange: (id: string, patch: Partial<TextLayer>) => void;
  onLayerAdd: () => void;
  onLayerDelete: (id: string) => void;
  onLayerDuplicate: (id: string) => void;
  onLayerReorder?: (id: string, direction: "up" | "down") => void;
  onLayerBatchAdd?: (
    items: { text: string; start: number; end: number }[],
    stylePatch?: Partial<TextLayer>,
    options?: { replaceExisting?: boolean },
  ) => void;
  onLayerPreviewAnimation: (id: string, direction: "enter" | "exit", effect: TextAnimation) => void;
  overlays?: ImageOverlay[];
  onOverlayAdd?: (overlay: ImageOverlay) => void;
  onOverlayChange?: (id: string, patch: Partial<ImageOverlay>) => void;
  onOverlayDelete?: (id: string) => void;
  onOverlayDuplicate?: (id: string) => void;
  onOverlayReorder?: (id: string, direction: "up" | "down") => void;
  onMusicChange: (asset: MediaAsset | null) => void;
  onMusicVolume: (value: number) => void;
  onMusicOffset: (value: number) => void;
  onMusicFadeIn: (value: number) => void;
  onMusicFadeOut: (value: number) => void;
  sfxClips?: SfxClip[];
  sfxVolume?: number;
  onSfxVolume?: (value: number) => void;
  sfxMuted?: boolean;
  onSfxMuted?: (value: boolean) => void;
  onSfxAdd?: (clip: SfxClip) => void;
  onSfxChange?: (id: string, patch: Partial<SfxClip>) => void;
  onSfxDelete?: (id: string) => void;
  onSfxDuplicate?: (id: string) => void;
  onSfxToggleMute?: (id: string) => void;
  onSourceVolume: (value: number) => void;
  onMasterMuted: (value: boolean) => void;
  onSeek?: (time: number) => void;
  onOpenExport: () => void;
  adjustmentLayers?: AdjustmentLayer[];
  onAdjustmentChange?: (id: string, patch: Partial<AdjustmentLayer>) => void;
  onAdjustmentDelete?: (id: string) => void;
  onAdjustmentDuplicate?: (id: string) => void;
  onAdjustmentAdd?: () => void;
  nestedSequences?: Record<string, NestedSequence>;
  isInsideNest?: boolean;
  selectedClipKeys?: string[];
  onEnterNest?: (nestedId: string) => void;
  onUnnest?: (clipKey: string) => void;
  onNestSelected?: () => void;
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
  sfxBookmarks?: SfxBookmark[];
  onToggleSfxBookmark?: (input: {
    source: "builtin" | "upload";
    label: string;
    category: SfxCategory;
    duration: number;
    builtinId?: string;
    assetId?: string;
    url?: string;
  }) => Promise<void> | void;
  onDeleteSfxBookmark?: (id: string) => Promise<void> | void;
  extraVideoClips?: FreeVideoClip[];
  onExtraVideoChange?: (id: string, patch: Partial<FreeVideoClip>) => void;
  onExtraVideoDelete?: (id: string) => void;
  onOpenAiTool?: (tab: "bg" | "face" | "clip") => void;
};

function InspectorSection({
  title,
  badge,
  defaultOpen = false,
  children,
}: {
  title: string;
  badge?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-paper/35">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="focus-ring flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-surface/70 cursor-pointer"
      >
        <span className="text-[11px] font-semibold text-ink">{title}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          {badge && (
            <span className="font-mono text-[9.5px] tabular-nums text-muted">
              {badge}
            </span>
          )}
          {open ? (
            <ChevronUp className="h-3.5 w-3.5 text-muted" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-muted" />
          )}
        </span>
      </button>
      {open && <div className="border-t border-line px-3 py-3">{children}</div>}
    </div>
  );
}

export default function StudioInspector(props: Props) {
  const { t } = useI18n();
  const { selection, clips, timeline, layers, totalDuration } = props;

  if (selection?.kind === "text") {
    return (
      <div className="flex flex-col gap-3">
        <TextPanel
          layers={layers}
          selectedId={selection.id}
          duration={totalDuration}
          time={props.time}
          onSelect={(id) => props.onSelect(id ? { kind: "text", id } : null)}
          onChange={props.onLayerChange}
          onAdd={props.onLayerAdd}
          onDelete={props.onLayerDelete}
          onDuplicate={props.onLayerDuplicate}
          onPreviewAnimation={props.onLayerPreviewAnimation}
          onSeek={props.onSeek}
          onReorderLayer={props.onLayerReorder}
          onBatchAdd={props.onLayerBatchAdd}
          clips={clips}
          music={props.music}
          sfxClips={props.sfxClips}
          savedPresets={props.savedPresets}
          presetsLoading={props.presetsLoading}
          isCloudSignedIn={props.isCloudSignedIn}
          onSavePreset={props.onSavePreset}
          onApplyPreset={props.onApplyPreset}
          onRenamePreset={props.onRenamePreset}
          onDeletePreset={props.onDeletePreset}
        />
      </div>
    );
  }

  if (selection?.kind === "adjustment" && props.onAdjustmentChange && props.onAdjustmentDelete) {
    const adj = (props.adjustmentLayers ?? []).find((a) => a.id === selection.id) ?? null;
    if (adj) {
      return (
        <div className="flex flex-col gap-3">
          <AdjustmentPanel
            layer={adj}
            duration={totalDuration}
            time={props.time}
            onChange={props.onAdjustmentChange}
            onDelete={props.onAdjustmentDelete}
            onDuplicate={(id) => props.onAdjustmentDuplicate?.(id)}
            onSeek={props.onSeek}
          />
        </div>
      );
    }
  }

  if (selection?.kind === "overlay" && props.onOverlayAdd && props.onOverlayChange && props.onOverlayDelete && props.onOverlayDuplicate) {
    return (
      <div className="flex flex-col gap-3">
        <OverlayPanel
          overlays={props.overlays ?? []}
          selectedId={selection.id}
          duration={totalDuration}
          time={props.time}
          onSelect={(id) => props.onSelect(id ? { kind: "overlay", id } : null)}
          onAdd={props.onOverlayAdd}
          onChange={props.onOverlayChange}
          onDelete={props.onOverlayDelete}
          onDuplicate={props.onOverlayDuplicate}
          onReorder={props.onOverlayReorder}
          onSeek={props.onSeek}
        />
        {props.onOpenAiTool && (
          <button
            type="button"
            onClick={() => props.onOpenAiTool?.("bg")}
            className="btn h-8 w-full justify-center py-0 text-[11px]"
          >
            <Eraser className="h-3.5 w-3.5 text-accent" />
            Remove Background
          </button>
        )}
      </div>
    );
  }

  if (selection?.kind === "transition") {
    return (
      <div className="flex flex-col gap-3">
        {clips.length > 1 ? (
          <TransitionPanel
            clips={clips}
            timeline={timeline}
            selectedClipKey={selection.clipKey}
            onSelectSeam={(key) => props.onSelect({ kind: "transition", clipKey: key })}
            onChange={props.onTransitionChange}
            onApplyAll={props.onTransitionApplyAll}
            onPreview={props.onTransitionPreview}
          />
        ) : (
          <p className="py-2 text-[12px] text-muted">
            {t("studio.noTransitionYet")}
          </p>
        )}
      </div>
    );
  }

  if (selection?.kind === "music") {
    return (
      <div className="flex flex-col gap-3">
        <AudioPanel
          music={props.music}
          onMusic={props.onMusicChange}
          musicVolume={props.musicVolume}
          onMusicVolume={props.onMusicVolume}
          musicOffset={props.musicOffset}
          onMusicOffset={props.onMusicOffset}
          musicFadeIn={props.musicFadeIn}
          onMusicFadeIn={props.onMusicFadeIn}
          musicFadeOut={props.musicFadeOut}
          onMusicFadeOut={props.onMusicFadeOut}
          sourceVolume={props.sourceVolume}
          onSourceVolume={props.onSourceVolume}
          muted={props.masterMuted}
          onMuted={props.onMasterMuted}
          sfxClips={props.sfxClips}
          sfxVolume={props.sfxVolume}
          onSfxVolume={props.onSfxVolume}
          sfxMuted={props.sfxMuted}
          onSfxMuted={props.onSfxMuted}
          time={props.time}
          duration={totalDuration}
          onAddSfx={props.onSfxAdd}
          onSelectSfx={(id) => props.onSelect({ kind: "sfx", id })}
          onDeleteSfx={props.onSfxDelete}
          sfxBookmarks={props.sfxBookmarks}
          isCloudSignedIn={props.isCloudSignedIn}
          onToggleSfxBookmark={props.onToggleSfxBookmark}
          onDeleteSfxBookmark={props.onDeleteSfxBookmark}
        />
        <p className="px-1 text-[11px] leading-relaxed text-muted">
          {t("studio.musicOffsetHint")}
        </p>
      </div>
    );
  }

  if (selection?.kind === "sfx" && props.onSfxChange && props.onSfxDelete) {
    const sfx = (props.sfxClips ?? []).find((s) => s.id === selection.id) ?? null;
    if (sfx) {
      const len = sfxClipLength(sfx);
      const assetDur = Math.max(len, sfx.asset.duration || len);
      const isMuted = Boolean(sfx.muted || sfx.volume <= 0.001);
      const isVo = sfx.kind === "voiceover";
      return (
        <div className="flex flex-col gap-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p
                className={`flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] ${
                  isVo ? "text-emerald-500" : "text-sky-500"
                }`}
              >
                {isVo ? <MicIcon className="h-3 w-3" /> : <VolumeIcon className="h-3 w-3" />}
                {isVo ? "Voiceover" : "Sound Effect"}
              </p>
              <input
                type="text"
                value={sfx.label}
                maxLength={32}
                onChange={(e) => props.onSfxChange?.(sfx.id, { label: e.target.value })}
                className="input mt-1 text-[12px] font-semibold"
                aria-label="Audio clip label"
              />
            </div>
            <span className="shrink-0 pt-5 font-mono text-[11px] tabular-nums text-muted">
              {formatTime(len, true)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {props.onSfxDuplicate && (
              <button
                type="button"
                onClick={() => props.onSfxDuplicate?.(sfx.id)}
                className="focus-ring inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface text-[11px] font-semibold text-ink transition hover:border-accent cursor-pointer"
              >
                <CopyIcon className="h-3.5 w-3.5" /> {t("studio.duplicate")}
              </button>
            )}
            <button
              type="button"
              onClick={() => props.onSfxToggleMute?.(sfx.id)}
              className={`focus-ring inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                isMuted
                  ? "border-amber-500/50 bg-amber-500/15 text-amber-500"
                  : "border-line bg-surface text-ink hover:border-accent"
              }`}
            >
              {isMuted ? <VolumeMuteIcon className="h-3.5 w-3.5" /> : <VolumeIcon className="h-3.5 w-3.5" />}
              {isMuted ? t("studio.unmuteClip") : t("studio.muteClip")}
            </button>
          </div>

          <div className="space-y-1 border-t border-line pt-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-ink">{t("audio.volume")}</span>
              <span className="font-mono text-[10.5px] tabular-nums text-muted">
                {isMuted ? "0%" : `${Math.round(sfx.volume * 100)}%`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={isMuted ? 0 : sfx.volume}
              onChange={(e) =>
                props.onSfxChange?.(sfx.id, { volume: Number(e.target.value), muted: false })
              }
            />
            {(props.sfxMuted || Math.abs((props.sfxVolume ?? 1) - 1) > 0.02) && (
              <p className="pt-1 text-[10px] text-amber-500">
                {props.sfxMuted
                  ? "SFX / VO lane is currently muted."
                  : `Effective output: ${Math.round(sfx.volume * (props.sfxVolume ?? 1) * 100)}% (lane ${Math.round((props.sfxVolume ?? 1) * 100)}%)`}
              </p>
            )}
          </div>

          <div className="space-y-2 border-t border-line pt-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-muted">
                <span>Start at</span>
                <span className="font-mono tabular-nums text-ink">{formatTime(sfx.start, true)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0.1, totalDuration - 0.1)}
                step={0.05}
                value={sfx.start}
                onChange={(e) => props.onSfxChange?.(sfx.id, { start: Number(e.target.value) })}
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-muted">
                <span>Trim In</span>
                <span className="font-mono tabular-nums text-ink">{formatTime(sfx.trimStart, true)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0, sfx.trimEnd - 0.1)}
                step={0.05}
                value={sfx.trimStart}
                onChange={(e) => props.onSfxChange?.(sfx.id, { trimStart: Number(e.target.value) })}
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-muted">
                <span>Trim Out</span>
                <span className="font-mono tabular-nums text-ink">{formatTime(sfx.trimEnd, true)}</span>
              </div>
              <input
                type="range"
                min={Math.min(assetDur, sfx.trimStart + 0.1)}
                max={assetDur}
                step={0.05}
                value={sfx.trimEnd}
                onChange={(e) => props.onSfxChange?.(sfx.id, { trimEnd: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 border-t border-line pt-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-muted">
                <span>{t("studio.fadeIn")}</span>
                <span className="font-mono tabular-nums text-ink">{(sfx.fadeIn ?? 0).toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0.1, Math.min(3, len / 2))}
                step={0.1}
                value={sfx.fadeIn ?? 0}
                onChange={(e) => props.onSfxChange?.(sfx.id, { fadeIn: Number(e.target.value) })}
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-muted">
                <span>{t("studio.fadeOut")}</span>
                <span className="font-mono tabular-nums text-ink">{(sfx.fadeOut ?? 0).toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0.1, Math.min(3, len / 2))}
                step={0.1}
                value={sfx.fadeOut ?? 0}
                onChange={(e) => props.onSfxChange?.(sfx.id, { fadeOut: Number(e.target.value) })}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => props.onSfxDelete?.(sfx.id)}
            className="focus-ring mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-500/25 bg-red-500/5 py-2 text-[11.5px] font-semibold text-red-600 transition hover:bg-red-500/15 dark:text-red-300 cursor-pointer"
          >
            <TrashIcon className="h-3.5 w-3.5" /> {t("studio.delete")}
          </button>
        </div>
      );
    }
  }

  if (selection?.kind === "extraVideo" && props.onExtraVideoChange && props.onExtraVideoDelete) {
    const fclip = (props.extraVideoClips ?? []).find((c) => c.id === selection.id) ?? null;
    if (fclip) {
      const fLen = freeVideoClipLength(fclip);
      const maxAsset = Math.max(0.5, fclip.asset.duration || fLen);
      const localTime = clamp(props.time - fclip.start, 0, fLen);
      return (
        <div className="flex flex-col gap-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
                Video Track Layer
              </p>
              <p className="mt-0.5 truncate text-[12.5px] font-semibold text-ink">
                {fclip.asset.name}
              </p>
            </div>
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">
              {formatTime(fLen, true)}
            </span>
          </div>

          <div className="space-y-2 border-t border-line pt-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-muted">
                <span>Start at</span>
                <span className="font-mono tabular-nums text-ink">
                  {formatTime(fclip.start, true)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0.1, totalDuration)}
                step={0.05}
                value={fclip.start}
                onChange={(e) =>
                  props.onExtraVideoChange?.(fclip.id, { start: Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-muted">
                <span>Trim In</span>
                <span className="font-mono tabular-nums text-ink">
                  {formatTime(fclip.trimStart, true)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0, fclip.trimEnd - 0.15)}
                step={0.05}
                value={fclip.trimStart}
                onChange={(e) =>
                  props.onExtraVideoChange?.(fclip.id, { trimStart: Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-muted">
                <span>Trim Out</span>
                <span className="font-mono tabular-nums text-ink">
                  {formatTime(fclip.trimEnd, true)}
                </span>
              </div>
              <input
                type="range"
                min={Math.min(maxAsset, fclip.trimStart + 0.15)}
                max={maxAsset}
                step={0.05}
                value={fclip.trimEnd}
                onChange={(e) =>
                  props.onExtraVideoChange?.(fclip.id, { trimEnd: Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-muted">
                <span>Opacity</span>
                <span className="font-mono tabular-nums text-ink">
                  {Math.round((fclip.opacity ?? 1) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={fclip.opacity ?? 1}
                onChange={(e) =>
                  props.onExtraVideoChange?.(fclip.id, { opacity: Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-muted">
                <span>Zoom</span>
                <span className="font-mono tabular-nums text-ink">
                  {Math.round((fclip.zoom ?? 1) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.5}
                step={0.05}
                value={fclip.zoom ?? 1}
                onChange={(e) =>
                  props.onExtraVideoChange?.(fclip.id, { zoom: Number(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => props.onExtraVideoChange?.(fclip.id, { flipH: !fclip.flipH })}
              className={`focus-ring inline-flex h-8 items-center justify-center gap-1 rounded-lg border text-[10.5px] font-semibold transition cursor-pointer ${
                fclip.flipH
                  ? "border-accent bg-accent text-accent-ink"
                  : "border-line bg-surface text-ink hover:border-line-strong"
              }`}
            >
              <FlipHIcon className="h-3.5 w-3.5" /> H
            </button>
            <button
              type="button"
              onClick={() => props.onExtraVideoChange?.(fclip.id, { flipV: !fclip.flipV })}
              className={`focus-ring inline-flex h-8 items-center justify-center gap-1 rounded-lg border text-[10.5px] font-semibold transition cursor-pointer ${
                fclip.flipV
                  ? "border-accent bg-accent text-accent-ink"
                  : "border-line bg-surface text-ink hover:border-line-strong"
              }`}
            >
              <FlipVIcon className="h-3.5 w-3.5" /> V
            </button>
            <button
              type="button"
              onClick={() => {
                const next = (((fclip.rotate ?? 0) + 90) % 360) as 0 | 90 | 180 | 270;
                props.onExtraVideoChange?.(fclip.id, { rotate: next });
              }}
              className="focus-ring inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-line bg-surface text-[10.5px] font-semibold text-ink transition hover:border-accent cursor-pointer"
            >
              <RotateCwIcon className="h-3.5 w-3.5" /> {fclip.rotate ?? 0}°
            </button>
          </div>

          <div className="border-t border-line pt-3">
            <TransformKeyframeControl
              base={{
                x: 0.5,
                y: 0.5,
                scale: fclip.zoom ?? 1,
                rotation: 0,
                opacity: fclip.opacity ?? 1,
              }}
              keyframes={fclip.transformKeyframes}
              localTime={localTime}
              duration={fLen}
              onChange={(next) =>
                props.onExtraVideoChange?.(fclip.id, {
                  transformKeyframes: next.length ? next : undefined,
                })
              }
              onChangeBaseZoom={(zoom) => props.onExtraVideoChange?.(fclip.id, { zoom })}
              onSeekLocal={(lt) => props.onSeek?.(fclip.start + lt)}
            />
          </div>

          <div className="border-t border-line pt-3">
            <BlurKeyframeControl
              label="Video Blur"
              baseBlur={fclip.blur ?? 0}
              blurKeyframes={fclip.blurKeyframes}
              time={localTime}
              minTime={0}
              maxTime={Math.max(0.1, fLen)}
              onChangeBase={(blur) => props.onExtraVideoChange?.(fclip.id, { blur })}
              onChangeKeyframes={(blurKeyframes) =>
                props.onExtraVideoChange?.(fclip.id, { blurKeyframes })
              }
              onSeek={(lt) => props.onSeek?.(fclip.start + lt)}
            />
          </div>

          <div className="border-t border-line pt-3">
            <PosterizeFpsControl
              compact
              value={fclip.posterizeFps}
              onChange={(posterizeFps: PosterizeFps) =>
                props.onExtraVideoChange?.(fclip.id, { posterizeFps })
              }
            />
          </div>

          <button
            type="button"
            onClick={() => props.onExtraVideoDelete?.(fclip.id)}
            className="focus-ring inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-500/25 bg-red-500/5 py-2 text-[11.5px] font-semibold text-red-600 transition hover:bg-red-500/15 dark:text-red-300 cursor-pointer"
          >
            <TrashIcon className="h-3.5 w-3.5" /> {t("studio.delete")}
          </button>
        </div>
      );
    }
  }

  if (selection?.kind === "clip") {
    const clipIndex = clips.findIndex((c) => c.key === selection.key);
    const clip = clipIndex >= 0 ? clips[clipIndex] : null;
    if (clip) {
      const speed = clipSpeed(clip);
      const length = Math.max(0.05, (clip.trimEnd - clip.trimStart) / speed);
      const timelineItem = timeline.find((it) => it.clip.key === clip.key);
      const clipLocalTime = timelineItem
        ? clamp(props.time - timelineItem.offset, 0, length)
        : 0;
      const volume = clamp(clip.volume ?? 1, 0, 1);
      const isMuted = Boolean(clip.muted || volume <= 0.001);
      const nestedSeq = clip.nestedId ? props.nestedSequences?.[clip.nestedId] : undefined;
      const isNested = Boolean(clip.nestedId);
      const assetDuration = Math.max(0.5, effectiveClipSourceDuration(clip, props.nestedSequences));

      return (
        <div className="flex flex-col gap-4">
          {/* Clip Header & Quick Actions */}
          <section className="space-y-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p
                  className={`text-[10px] font-bold uppercase tracking-[0.14em] ${
                    isNested ? "text-teal-500" : "text-accent"
                  }`}
                >
                  {isNested
                    ? `NEST · ${nestedSeq?.clips.length ?? 0} CLIPS`
                    : t("studio.clipLabel", { num: clipIndex + 1 })}
                </p>
                <p className="mt-0.5 truncate text-[12.5px] font-semibold text-ink">
                  {isNested ? clip.nestedName ?? nestedSeq?.name ?? clip.asset.name : clip.asset.name}
                </p>
              </div>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">
                {formatTime(length, true)}
              </span>
            </div>

            {isNested && clip.nestedId && (
              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                {props.onEnterNest && (
                  <button
                    type="button"
                    onClick={() => props.onEnterNest?.(clip.nestedId!)}
                    className="focus-ring inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-teal-500/40 bg-teal-500/15 text-[11px] font-semibold text-teal-700 transition hover:bg-teal-500/25 dark:text-teal-200 cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5" /> Edit Nest
                  </button>
                )}
                {props.onUnnest && (
                  <button
                    type="button"
                    onClick={() => props.onUnnest?.(clip.key)}
                    className="focus-ring inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface text-[11px] font-semibold text-ink transition hover:border-teal-500 cursor-pointer"
                  >
                    <Ungroup className="h-3.5 w-3.5" /> Unnest
                  </button>
                )}
              </div>
            )}

            {!isNested && !props.isInsideNest && props.onNestSelected && (props.selectedClipKeys?.length ?? 0) >= 2 && (
              <button
                type="button"
                onClick={props.onNestSelected}
                className="focus-ring mt-2.5 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-teal-500/40 bg-teal-500/10 text-[11px] font-semibold text-teal-700 transition hover:bg-teal-500/20 dark:text-teal-200 cursor-pointer"
              >
                <FolderInput className="h-3.5 w-3.5" /> Nest Selected ({props.selectedClipKeys?.length})
              </button>
            )}

            <div className="mt-3 grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={props.onClipSplit}
                disabled={!props.canSplit}
                title={props.splitReason ?? t("studio.splitHint")}
                className="focus-ring flex min-h-[42px] flex-col items-center justify-center gap-1 rounded-lg border border-line bg-surface px-1 py-1.5 text-[10px] font-semibold text-ink transition hover:border-accent disabled:opacity-35 cursor-pointer"
              >
                <ScissorsIcon className="h-3.5 w-3.5" />
                <span className="truncate">{t("studio.split")}</span>
              </button>
              <button
                type="button"
                onClick={() => props.onClipDuplicate(clip.key)}
                disabled={clips.length >= MAX_CLIPS}
                title={t("studio.duplicate")}
                className="focus-ring flex min-h-[42px] flex-col items-center justify-center gap-1 rounded-lg border border-line bg-surface px-1 py-1.5 text-[10px] font-semibold text-ink transition hover:border-accent disabled:opacity-35 cursor-pointer"
              >
                <CopyIcon className="h-3.5 w-3.5" />
                <span className="truncate">{t("studio.duplicate")}</span>
              </button>
              <button
                type="button"
                onClick={() => props.onClipReorder(clipIndex, clipIndex - 1)}
                disabled={clipIndex <= 0}
                title={t("studio.moveLeft")}
                className="focus-ring flex min-h-[42px] flex-col items-center justify-center gap-1 rounded-lg border border-line bg-surface px-1 py-1.5 text-[10px] font-semibold text-ink transition hover:border-accent disabled:opacity-35 cursor-pointer"
              >
                <ChevronLeftIcon className="h-3.5 w-3.5" />
                <span className="truncate">{t("studio.dragToReorder")}</span>
              </button>
              <button
                type="button"
                onClick={() => props.onClipReorder(clipIndex, clipIndex + 1)}
                disabled={clipIndex >= clips.length - 1}
                title={t("studio.moveRight")}
                className="focus-ring flex min-h-[42px] flex-col items-center justify-center gap-1 rounded-lg border border-line bg-surface px-1 py-1.5 text-[10px] font-semibold text-ink transition hover:border-accent disabled:opacity-35 cursor-pointer"
              >
                <ChevronRightIcon className="h-3.5 w-3.5" />
                <span className="truncate">{t("studio.dragToReorder")}</span>
              </button>
            </div>

            {/* Collapsible Inspector Sections for a cleaner, compact panel */}
            <div className="mt-3 space-y-2">
              <InspectorSection
                title="Transform & Keyframes"
                badge={
                  clip.transformKeyframes?.length
                    ? `${clip.transformKeyframes.length} kf`
                    : `${Math.round((clip.zoom ?? 1) * 100)}%`
                }
                defaultOpen
              >
                {props.onClipTransform && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-medium text-muted">Flip / Rotate / Zoom</span>
                      <button
                        type="button"
                        onClick={() =>
                          props.onClipTransform?.(clip.key, {
                            flipH: false,
                            flipV: false,
                            rotate: 0,
                            zoom: 1,
                          })
                        }
                        className="text-[10px] font-medium text-muted hover:text-ink cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => props.onClipTransform?.(clip.key, { flipH: !clip.flipH })}
                        className={`focus-ring inline-flex h-7 items-center justify-center gap-1 rounded-md border text-[10px] font-semibold transition cursor-pointer ${
                          clip.flipH
                            ? "border-accent bg-accent text-accent-ink"
                            : "border-line bg-surface text-ink hover:border-line-strong"
                        }`}
                      >
                        <FlipHIcon className="h-3 w-3" /> H
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onClipTransform?.(clip.key, { flipV: !clip.flipV })}
                        className={`focus-ring inline-flex h-7 items-center justify-center gap-1 rounded-md border text-[10px] font-semibold transition cursor-pointer ${
                          clip.flipV
                            ? "border-accent bg-accent text-accent-ink"
                            : "border-line bg-surface text-ink hover:border-line-strong"
                        }`}
                      >
                        <FlipVIcon className="h-3 w-3" /> V
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = (((clip.rotate ?? 0) + 90) % 360) as 0 | 90 | 180 | 270;
                          props.onClipTransform?.(clip.key, { rotate: next });
                        }}
                        className="focus-ring inline-flex h-7 items-center justify-center gap-1 rounded-md border border-line bg-surface text-[10px] font-semibold text-ink transition hover:border-accent cursor-pointer"
                      >
                        <RotateCwIcon className="h-3 w-3" /> {clip.rotate ?? 0}°
                      </button>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10.5px] text-muted">
                        <span>Clip zoom</span>
                        <span className="font-mono tabular-nums text-ink">
                          {Math.round((clip.zoom ?? 1) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={2.5}
                        step={0.05}
                        value={clip.zoom ?? 1}
                        onChange={(e) =>
                          props.onClipTransform?.(clip.key, { zoom: Number(e.target.value) })
                        }
                      />
                    </div>
                    <div className="border-t border-line pt-2.5">
                      <TransformKeyframeControl
                        base={{
                          x: 0.5,
                          y: 0.5,
                          scale: clip.zoom ?? 1,
                          rotation: 0,
                          opacity: 1,
                        }}
                        keyframes={clip.transformKeyframes}
                        localTime={clipLocalTime}
                        duration={length}
                        onChange={(next) =>
                          props.onClipTransform?.(clip.key, {
                            transformKeyframes: next.length ? next : undefined,
                          })
                        }
                        onChangeBaseZoom={(zoom) => props.onClipTransform?.(clip.key, { zoom })}
                        onSeekLocal={(lt) => {
                          if (timelineItem) props.onSeek?.(timelineItem.offset + lt);
                        }}
                      />
                    </div>
                  </div>
                )}
              </InspectorSection>

              <InspectorSection
                title="Audio & Speed"
                badge={`${isMuted ? "Mute" : `${Math.round(volume * 100)}%`} · ${speed.toFixed(2).replace(/\.?0+$/, "")}×`}
              >
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-semibold text-ink">
                        {t("studio.clipVolume")}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] tabular-nums text-muted">
                          {isMuted ? "0%" : `${Math.round(volume * 100)}%`}
                        </span>
                        <button
                          type="button"
                          onClick={() => props.onClipToggleMute(clip.key)}
                          className={`focus-ring inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[10px] font-semibold transition cursor-pointer ${
                            isMuted
                              ? "border-amber-500/50 bg-amber-500/15 text-amber-600 dark:text-amber-300"
                              : "border-line bg-surface text-muted hover:text-ink"
                          }`}
                        >
                          {isMuted ? <VolumeMuteIcon className="h-3 w-3" /> : <VolumeIcon className="h-3 w-3" />}
                          {isMuted ? t("studio.unmuteClip") : t("studio.muteClip")}
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={isMuted ? 0 : volume}
                      onChange={(e) => props.onClipVolume(clip.key, Number(e.target.value))}
                      className="mt-1.5"
                    />
                  </div>
                  <div className="border-t border-line pt-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-semibold text-ink">{t("studio.clipSpeed")}</span>
                      <span className="font-mono text-[10px] tabular-nums text-muted">
                        {speed.toFixed(2).replace(/\.?0+$/, "")}×
                      </span>
                    </div>
                    <div className="mt-1.5 grid grid-cols-6 gap-1">
                      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((preset) => {
                        const active = Math.abs(speed - preset) < 0.02;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => props.onClipSpeed(clip.key, preset)}
                            className={`focus-ring rounded-md border py-1 font-mono text-[9.5px] font-semibold tabular-nums transition cursor-pointer ${
                              active
                                ? "border-accent bg-accent text-accent-ink"
                                : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
                            }`}
                          >
                            {preset}×
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2}
                      step={0.05}
                      value={speed}
                      onChange={(e) => props.onClipSpeed(clip.key, Number(e.target.value))}
                      className="mt-1.5"
                    />
                  </div>
                </div>
              </InspectorSection>

              {props.onClipTransform && (
                <InspectorSection
                  title="Blur & Posterize"
                  badge={clip.blur || clip.blurKeyframes?.length || clip.posterizeFps ? "Aktif" : undefined}
                >
                  <div className="space-y-3">
                    <BlurKeyframeControl
                      label="Video Blur"
                      baseBlur={clip.blur ?? 0}
                      blurKeyframes={clip.blurKeyframes}
                      time={clipLocalTime}
                      minTime={0}
                      maxTime={Math.max(0.1, length)}
                      onChangeBase={(blur) => props.onClipTransform?.(clip.key, { blur })}
                      onChangeKeyframes={(blurKeyframes) =>
                        props.onClipTransform?.(clip.key, { blurKeyframes })
                      }
                      onSeek={(lt) => {
                        if (timelineItem) props.onSeek?.(timelineItem.offset + lt);
                      }}
                    />
                    <div className="border-t border-line pt-2.5">
                      <PosterizeFpsControl
                        compact
                        value={clip.posterizeFps}
                        onChange={(posterizeFps: PosterizeFps) =>
                          props.onClipTransform?.(clip.key, { posterizeFps })
                        }
                      />
                    </div>
                  </div>
                </InspectorSection>
              )}

              <InspectorSection
                title="Trim In / Out"
                badge={`${formatTime(clip.trimStart, true)}–${formatTime(clip.trimEnd, true)}`}
              >
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-muted">
                      <span>In</span>
                      <span className="font-mono tabular-nums text-ink">{formatTime(clip.trimStart, true)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0.1, clip.trimEnd - 0.2)}
                      step={0.05}
                      value={clip.trimStart}
                      onChange={(e) => props.onClipTrim(clip.key, Number(e.target.value), clip.trimEnd)}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-muted">
                      <span>Out</span>
                      <span className="font-mono tabular-nums text-ink">{formatTime(clip.trimEnd, true)}</span>
                    </div>
                    <input
                      type="range"
                      min={Math.min(assetDuration, clip.trimStart + 0.2)}
                      max={assetDuration}
                      step={0.05}
                      value={clip.trimEnd}
                      onChange={(e) => props.onClipTrim(clip.key, clip.trimStart, Number(e.target.value))}
                    />
                  </div>
                </div>
              </InspectorSection>

              <InspectorSection title="Frame & Background">
                <VideoFramePanel
                  hasSource
                  frame={props.videoFrame}
                  onChange={props.onFrameChange}
                />
              </InspectorSection>

              {props.onOpenAiTool && !clip.nestedId && (
                <InspectorSection title="Smart AI Tools" defaultOpen>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => props.onOpenAiTool?.("bg")}
                      className="focus-ring flex flex-col items-center gap-1 rounded-lg border border-line bg-surface px-1 py-2 text-[10px] font-semibold text-ink transition hover:border-accent cursor-pointer"
                    >
                      <Eraser className="h-3.5 w-3.5 text-accent" />
                      <span className="truncate">BG Cut</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => props.onOpenAiTool?.("face")}
                      disabled={clip.asset.kind !== "video"}
                      className="focus-ring flex flex-col items-center gap-1 rounded-lg border border-line bg-surface px-1 py-2 text-[10px] font-semibold text-ink transition hover:border-accent disabled:opacity-40 cursor-pointer"
                    >
                      <ScanFace className="h-3.5 w-3.5 text-accent" />
                      <span className="truncate">Track Face</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => props.onOpenAiTool?.("clip")}
                      disabled={clip.asset.kind !== "video"}
                      className="focus-ring flex flex-col items-center gap-1 rounded-lg border border-line bg-surface px-1 py-2 text-[10px] font-semibold text-ink transition hover:border-accent disabled:opacity-40 cursor-pointer"
                    >
                      <Scissors className="h-3.5 w-3.5 text-accent" />
                      <span className="truncate">Auto Clip</span>
                    </button>
                  </div>
                </InspectorSection>
              )}
            </div>

            <button
              type="button"
              onClick={() => props.onClipDelete(clip.key)}
              className="focus-ring mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-500/25 bg-red-500/5 py-2 text-[11.5px] font-semibold text-red-600 transition hover:bg-red-500/15 dark:text-red-300 cursor-pointer"
            >
              <TrashIcon className="h-3.5 w-3.5" /> {t("studio.delete")}
            </button>
          </section>
        </div>
      );
    }
  }

  // Empty selection → clean flat project summary
  return (
    <div className="flex flex-col gap-4">
      <section>
        <p className="label">{t("studio.summaryTitle")}</p>
        <div className="mt-3 divide-y divide-line text-[12px]">
          <div className="flex items-center justify-between py-2">
            <span className="text-muted">{t("studio.summaryClips")}</span>
            <span className="font-mono font-semibold tabular-nums text-ink">
              {clips.length} / {MAX_CLIPS}
            </span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-muted">{t("studio.summaryText")}</span>
            <span className="font-mono font-semibold tabular-nums text-ink">
              {layers.length}
            </span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-muted">{t("studio.summaryDuration")}</span>
            <span className="font-mono font-semibold tabular-nums text-ink">
              {formatTime(totalDuration, true)}
            </span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-muted">{t("studio.summaryOutput")}</span>
            <span className="font-mono font-semibold tabular-nums text-ink">
              {props.exportWidth}×{props.exportHeight}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={props.onOpenExport}
          disabled={!clips.length}
          className="btn btn-primary mt-3 w-full"
        >
          <DownloadIcon className="h-3.5 w-3.5" /> Export
        </button>
      </section>

      <p className="px-1 text-[11.5px] leading-relaxed text-muted">
        {t("studio.inspectorEmpty")}
      </p>
    </div>
  );
}
