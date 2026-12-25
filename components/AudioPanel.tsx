"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  sfxClipLength,
  type MediaAsset,
  type SfxBookmark,
  type SfxCategory,
  type SfxClip,
} from "@/lib/types";
import { probeAudio, uploadMedia } from "@/lib/media";
import {
  BUILTIN_SFX_LIBRARY,
  createBuiltinSfxFile,
  SFX_CATEGORY_LABELS,
  stopBuiltinSfxPreview,
  toggleBuiltinSfxPreview,
  type BuiltinSfxItem,
} from "@/lib/sfx-library";
import { formatTime, uid } from "@/lib/format";
import {
  Bookmark,
  Cloud,
  HardDrive,
  Play,
  Plus,
  Search,
  Square,
  Volume2,
} from "lucide-react";
import {
  MicIcon,
  MusicIcon,
  SpinnerIcon,
  StopSquareIcon,
  TrashIcon,
  UploadIcon,
  VolumeIcon,
  VolumeMuteIcon,
} from "./icons";
import { Divider, EmptyHint, Panel, SliderField, Switch } from "./ui";
import { useI18n } from "@/lib/i18n";

type Props = {
  music: MediaAsset | null;
  onMusic: (asset: MediaAsset | null) => void;
  musicVolume: number;
  onMusicVolume: (value: number) => void;
  musicOffset: number;
  onMusicOffset: (value: number) => void;
  musicFadeIn?: number;
  onMusicFadeIn?: (value: number) => void;
  musicFadeOut?: number;
  onMusicFadeOut?: (value: number) => void;
  sourceVolume: number;
  onSourceVolume: (value: number) => void;
  muted: boolean;
  onMuted: (value: boolean) => void;
  sfxClips?: SfxClip[];
  sfxVolume?: number;
  onSfxVolume?: (value: number) => void;
  sfxMuted?: boolean;
  onSfxMuted?: (value: boolean) => void;
  time?: number;
  duration?: number;
  onAddSfx?: (clip: SfxClip) => void;
  onSelectSfx?: (id: string) => void;
  onDeleteSfx?: (id: string) => void;
  sfxBookmarks?: SfxBookmark[];
  isCloudSignedIn?: boolean;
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
};

type AudioTab = "mixer" | "library" | "bookmarks";

export default function AudioPanel({
  music,
  onMusic,
  musicVolume,
  onMusicVolume,
  musicOffset,
  onMusicOffset,
  musicFadeIn = 0,
  onMusicFadeIn,
  musicFadeOut = 0,
  onMusicFadeOut,
  sourceVolume,
  onSourceVolume,
  muted,
  onMuted,
  sfxClips = [],
  sfxVolume = 1,
  onSfxVolume,
  sfxMuted = false,
  onSfxMuted,
  time = 0,
  duration = 0,
  onAddSfx,
  onSelectSfx,
  onDeleteSfx,
  sfxBookmarks = [],
  isCloudSignedIn = false,
  onToggleSfxBookmark,
  onDeleteSfxBookmark,
}: Props) {
  const { t, lang, errorText } = useI18n();
  const isId = lang === "id";
  const inputRef = useRef<HTMLInputElement>(null);
  const sfxInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recStartPlayheadRef = useRef(0);
  const recTimerRef = useRef<number | null>(null);
  const uploadAudioPreviewRef = useRef<HTMLAudioElement | null>(null);

  const [audioTab, setAudioTab] = useState<AudioTab>("mixer");
  const [sfxQuery, setSfxQuery] = useState("");
  const [sfxCategory, setSfxCategory] = useState<"all" | SfxCategory>("all");
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sfxLoading, setSfxLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recElapsed, setRecElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      stopBuiltinSfxPreview();
      if (uploadAudioPreviewRef.current) {
        uploadAudioPreviewRef.current.pause();
        uploadAudioPreviewRef.current = null;
      }
      if (recTimerRef.current !== null) window.clearInterval(recTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
    };
  }, []);

  const filteredBuiltin = useMemo(() => {
    const q = sfxQuery.trim().toLowerCase();
    return BUILTIN_SFX_LIBRARY.filter((item) => {
      if (sfxCategory !== "all" && item.category !== sfxCategory) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [sfxQuery, sfxCategory]);

  function isBuiltinBookmarked(builtinId: string) {
    return sfxBookmarks.some((b) => b.source === "builtin" && b.builtinId === builtinId);
  }

  function isUploadBookmarked(assetId: string) {
    return sfxBookmarks.some((b) => b.source === "upload" && b.assetId === assetId);
  }

  async function handleFile(file: File | undefined | null) {
    if (!file) return;
    setError(null);
    setLoading(true);
    try {
      const asset = await uploadMedia(file, "audio");
      const dur = await probeAudio(asset.url);
      onMusic({ ...asset, duration: dur });
      onMusicOffset(0);
    } catch (err) {
      setError(err instanceof Error ? errorText(err.message) : t("audio.uploadFailed"));
    } finally {
      setLoading(false);
    }
  }

  async function handleSfxFile(
    file: File | undefined | null,
    kind: "sfx" | "voiceover" = "sfx",
    startAt?: number,
    overrideLabel?: string,
  ) {
    if (!file || !onAddSfx) return;
    setError(null);
    setSfxLoading(true);
    try {
      const asset = await uploadMedia(file, "audio");
      const dur = Math.max(0.15, await probeAudio(asset.url));
      const maxStart = Math.max(0, duration > 0 ? duration - 0.1 : time);
      const placement = Math.min(Math.max(0, startAt ?? time), maxStart);
      onAddSfx({
        id: uid("sfx"),
        asset: { ...asset, duration: dur },
        label:
          overrideLabel ??
          (kind === "voiceover"
            ? `VO ${sfxClips.filter((c) => c.kind === "voiceover").length + 1}`
            : file.name.replace(/\.[^.]+$/, "").slice(0, 22) || "SFX"),
        kind,
        start: Number(placement.toFixed(2)),
        trimStart: 0,
        trimEnd: Number(dur.toFixed(2)),
        volume: 1,
        fadeIn: 0,
        fadeOut: 0,
      });
    } catch (err) {
      setError(err instanceof Error ? errorText(err.message) : t("audio.uploadFailed"));
    } finally {
      setSfxLoading(false);
    }
  }

  async function handleAddBuiltin(item: BuiltinSfxItem) {
    if (!onAddSfx) return;
    setError(null);
    setAddingId(item.id);
    try {
      const { file, meta } = await createBuiltinSfxFile(item.id);
      await handleSfxFile(file, "sfx", time, meta.label);
    } catch (err) {
      setError(err instanceof Error ? errorText(err.message) : t("audio.uploadFailed"));
    } finally {
      setAddingId(null);
    }
  }

  async function handlePreviewBuiltin(item: BuiltinSfxItem) {
    if (uploadAudioPreviewRef.current) {
      uploadAudioPreviewRef.current.pause();
      uploadAudioPreviewRef.current = null;
    }
    const key = `builtin:${item.id}`;
    const playing = await toggleBuiltinSfxPreview(item.id, () => {
      setPreviewingId((cur) => (cur === key ? null : cur));
    });
    setPreviewingId(playing ? key : null);
  }

  function handlePreviewUrl(id: string, url: string) {
    stopBuiltinSfxPreview();
    const key = `url:${id}`;
    if (previewingId === key) {
      uploadAudioPreviewRef.current?.pause();
      uploadAudioPreviewRef.current = null;
      setPreviewingId(null);
      return;
    }
    if (uploadAudioPreviewRef.current) {
      uploadAudioPreviewRef.current.pause();
    }
    const audio = new Audio(url);
    audio.volume = 0.85;
    uploadAudioPreviewRef.current = audio;
    setPreviewingId(key);
    audio.onended = () => setPreviewingId((cur) => (cur === key ? null : cur));
    void audio.play().catch(() => setPreviewingId(null));
  }

  function handleAddBookmarkedUpload(bm: SfxBookmark) {
    if (!onAddSfx || !bm.assetId || !bm.url) return;
    const dur = Math.max(0.15, bm.duration || 1);
    const maxStart = Math.max(0, duration > 0 ? duration - 0.1 : time);
    const placement = Math.min(Math.max(0, time), maxStart);
    onAddSfx({
      id: uid("sfx"),
      asset: {
        id: bm.assetId,
        url: bm.url,
        name: bm.label,
        kind: "audio",
        duration: dur,
      },
      label: bm.label,
      kind: "sfx",
      start: Number(placement.toFixed(2)),
      trimStart: 0,
      trimEnd: Number(dur.toFixed(2)),
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
    });
  }

  async function toggleRecord() {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    if (!onAddSfx) return;
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError(
        isId
          ? "Rekam suara tidak didukung di browser ini."
          : "Voice recording is not supported in this browser.",
      );
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recChunksRef.current = [];
      recStartPlayheadRef.current = time;
      const startedAt = Date.now();
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (recTimerRef.current !== null) {
          window.clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        setRecording(false);
        setRecElapsed(0);
        const blobType = recorder.mimeType || "audio/webm";
        const ext = blobType.includes("ogg") ? "ogg" : blobType.includes("mp4") ? "m4a" : "webm";
        const blob = new Blob(recChunksRef.current, { type: blobType });
        if (blob.size > 100) {
          const file = new File([blob], `voiceover-${Date.now()}.${ext}`, { type: blobType });
          void handleSfxFile(file, "voiceover", recStartPlayheadRef.current);
        }
      };

      recorder.start();
      setRecording(true);
      setRecElapsed(0);
      recTimerRef.current = window.setInterval(() => {
        setRecElapsed((Date.now() - startedAt) / 1000);
      }, 150);
    } catch {
      setError(
        isId
          ? "Izin mikrofon ditolak atau tidak tersedia."
          : "Microphone access was denied or is unavailable.",
      );
    }
  }

  return (
    <Panel flat title={t("audio.title")}>
      <div className="space-y-3">
        {/* Clean 3-tab switcher: Mixer / SFX Library / Favorit */}
        {onAddSfx && (
          <div
            role="tablist"
            className="grid grid-cols-3 gap-0.5 rounded-[10px] border border-line bg-paper p-0.5"
          >
            {(
              [
                { id: "mixer", label: "Mixer" },
                { id: "library", label: "SFX Library" },
                { id: "bookmarks", label: isId ? "Favorit" : "Saved" },
              ] as { id: AudioTab; label: string }[]
            ).map((item) => {
              const active = audioTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setAudioTab(item.id)}
                  className={`focus-ring flex h-7 items-center justify-center gap-1 rounded-[7px] px-1 text-[10.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-accent font-bold text-accent-ink shadow-sm"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  <span>{item.label}</span>
                  {item.id === "bookmarks" && sfxBookmarks.length > 0 && (
                    <span className="font-mono text-[9.5px] tabular-nums opacity-80">
                      {sfxBookmarks.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* TAB 1: MIXER (Music + Original + SFX lane) */}
        {audioTab === "mixer" && (
          <div className="space-y-3">
            {music ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2.5 rounded-[10px] border border-line bg-paper/60 px-2.5 py-2">
                  <MusicIcon className="h-4 w-4 shrink-0 text-accent" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-medium text-ink">{music.name}</p>
                    <p className="font-mono text-[10.5px] tabular-nums text-muted">
                      {formatTime(music.duration, true)} · {t("audio.looped")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onMusic(null)}
                    className="focus-ring rounded-md p-1 text-muted transition hover:text-ink cursor-pointer"
                    aria-label={t("audio.remove")}
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                  </button>
                </div>

                <SliderField
                  label={t("audio.volume")}
                  value={musicVolume}
                  min={0}
                  max={1}
                  step={0.01}
                  onChange={onMusicVolume}
                  format={(value) => `${Math.round(value * 100)}%`}
                />
                {music.duration > 0 && (
                  <SliderField
                    label={t("audio.startAt")}
                    value={musicOffset}
                    min={0}
                    max={Math.max(0, Math.floor(music.duration))}
                    step={0.5}
                    onChange={onMusicOffset}
                    format={(value) => formatTime(value, true)}
                  />
                )}
                {(onMusicFadeIn || onMusicFadeOut) && (
                  <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                    {onMusicFadeIn && (
                      <SliderField
                        label={t("studio.fadeIn")}
                        value={musicFadeIn}
                        min={0}
                        max={6}
                        step={0.2}
                        onChange={onMusicFadeIn}
                        format={(value) => `${value.toFixed(1)}s`}
                      />
                    )}
                    {onMusicFadeOut && (
                      <SliderField
                        label={t("studio.fadeOut")}
                        value={musicFadeOut}
                        min={0}
                        max={6}
                        step={0.2}
                        onChange={onMusicFadeOut}
                        format={(value) => `${value.toFixed(1)}s`}
                      />
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="btn w-full"
                  disabled={loading}
                >
                  {loading ? <SpinnerIcon className="h-3.5 w-3.5" /> : t("audio.replace")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="focus-ring flex w-full items-center gap-2.5 rounded-xl border border-dashed border-line-strong bg-paper/60 px-3 py-3 text-left transition hover:border-accent/55 hover:bg-paper cursor-pointer"
                disabled={loading}
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-surface text-accent">
                  {loading ? <SpinnerIcon className="h-3.5 w-3.5" /> : <MusicIcon className="h-4 w-4" />}
                </span>
                <span>
                  <span className="block text-[12px] font-semibold text-ink">
                    {loading ? t("common.uploading") : t("audio.add")}
                  </span>
                  <span className="block text-[10.5px] text-muted">{t("audio.formats")}</span>
                </span>
              </button>
            )}

            <Divider />

            <div className="space-y-3">
              <Switch
                checked={!muted}
                onChange={(value) => onMuted(!value)}
                label={t("audio.original")}
                description={muted ? t("audio.mutedDesc") : t("audio.unmutedDesc")}
              />
              <SliderField
                label={t("audio.sourceVolume")}
                value={sourceVolume}
                min={0}
                max={1}
                step={0.01}
                onChange={onSourceVolume}
                format={(value) => `${Math.round(value * 100)}%`}
              />
            </div>

            {!music && !muted && <EmptyHint>{t("audio.noMusic")}</EmptyHint>}

            {onAddSfx && (
              <>
                <Divider />
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="label">SFX & Voiceover</span>
                    <span className="font-mono text-[10px] tabular-nums text-muted">
                      {sfxClips.length}
                    </span>
                  </div>

                  {(onSfxVolume || onSfxMuted) && (
                    <div className="space-y-2 rounded-lg border border-line bg-paper/45 p-2.5">
                      {onSfxMuted && (
                        <Switch
                          checked={!sfxMuted}
                          onChange={(enabled) => onSfxMuted(!enabled)}
                          label={isId ? "Aktifkan track SFX/VO" : "SFX / VO lane active"}
                          description={
                            sfxMuted
                              ? isId
                                ? "Seluruh SFX & voiceover dibisukan"
                                : "All SFX & voiceover clips muted"
                              : isId
                                ? "Volume terpisah dari musik & video"
                                : "Independent from music & video audio"
                          }
                        />
                      )}
                      {onSfxVolume && (
                        <SliderField
                          label={isId ? "Volume lane SFX/VO" : "SFX / VO lane volume"}
                          value={sfxMuted ? 0 : sfxVolume}
                          min={0}
                          max={1.5}
                          step={0.05}
                          onChange={(v) => {
                            if (sfxMuted && onSfxMuted) onSfxMuted(false);
                            onSfxVolume(v);
                          }}
                          format={(value) => `${Math.round(value * 100)}%`}
                        />
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => sfxInputRef.current?.click()}
                      disabled={sfxLoading || recording}
                      className="focus-ring inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-2 text-[11px] font-semibold text-ink transition hover:border-accent disabled:opacity-40 cursor-pointer"
                    >
                      {sfxLoading ? (
                        <SpinnerIcon className="h-3.5 w-3.5" />
                      ) : (
                        <UploadIcon className="h-3.5 w-3.5 text-sky-500" />
                      )}
                      <span>Upload SFX</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleRecord()}
                      disabled={sfxLoading}
                      className={`focus-ring inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2 text-[11px] font-semibold transition disabled:opacity-40 cursor-pointer ${
                        recording
                          ? "border-red-500 bg-red-500/15 text-red-500 animate-pulse"
                          : "border-line bg-surface text-ink hover:border-emerald-500"
                      }`}
                    >
                      {recording ? (
                        <>
                          <StopSquareIcon className="h-3 w-3" />
                          <span className="font-mono tabular-nums">{formatTime(recElapsed, true)}</span>
                        </>
                      ) : (
                        <>
                          <MicIcon className="h-3.5 w-3.5 text-emerald-500" />
                          <span>{isId ? "Rekam VO" : "Record VO"}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {sfxClips.length > 0 ? (
                    <div className="space-y-1">
                      {sfxClips.map((sfx) => {
                        const isMuted = Boolean(sfx.muted || sfx.volume <= 0.001);
                        const bookmarked = isUploadBookmarked(sfx.asset.id);
                        return (
                          <div
                            key={sfx.id}
                            className="flex items-center gap-1 rounded-lg border border-line bg-paper/50 px-2 py-1.5 hover:border-line-strong"
                          >
                            <button
                              type="button"
                              onClick={() => onSelectSfx?.(sfx.id)}
                              className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                            >
                              {sfx.kind === "voiceover" ? (
                                <MicIcon className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                              ) : (
                                <VolumeIcon className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                              )}
                              <span className="min-w-0">
                                <span className="block truncate text-[11px] font-medium text-ink">
                                  {sfx.label}
                                </span>
                                <span className="block font-mono text-[9.5px] tabular-nums text-muted">
                                  {formatTime(sfx.start, true)} · {formatTime(sfxClipLength(sfx), true)} ·{" "}
                                  {isMuted ? "muted" : `${Math.round(sfx.volume * 100)}%`}
                                </span>
                              </span>
                            </button>
                            {isMuted && <VolumeMuteIcon className="h-3 w-3 shrink-0 text-amber-500" />}
                            {onToggleSfxBookmark && sfx.kind === "sfx" && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onToggleSfxBookmark({
                                    source: "upload",
                                    label: sfx.label,
                                    category: "custom",
                                    duration: sfx.asset.duration || sfxClipLength(sfx),
                                    assetId: sfx.asset.id,
                                    url: sfx.asset.url,
                                  })
                                }
                                title={bookmarked ? "Hapus bookmark" : "Simpan ke Favorit"}
                                className={`focus-ring rounded p-1 transition cursor-pointer ${
                                  bookmarked
                                    ? "text-amber-400"
                                    : "text-muted hover:text-amber-400"
                                }`}
                              >
                                <Bookmark
                                  className="h-3 w-3"
                                  fill={bookmarked ? "currentColor" : "none"}
                                />
                              </button>
                            )}
                            {onDeleteSfx && (
                              <button
                                type="button"
                                onClick={() => onDeleteSfx(sfx.id)}
                                aria-label={t("studio.delete")}
                                className="focus-ring rounded p-1 text-muted hover:text-red-400 cursor-pointer"
                              >
                                <TrashIcon className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[10.5px] leading-relaxed text-muted">
                      {isId
                        ? "Buka tab SFX Library untuk pakai 16 efek suara instan, atau upload SFX sendiri."
                        : "Open SFX Library for 16 instant sound effects, or upload your own."}
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: INSTANT SFX LIBRARY */}
        {audioTab === "library" && onAddSfx && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => sfxInputRef.current?.click()}
                disabled={sfxLoading}
                className="focus-ring inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-2 text-[10.5px] font-semibold text-accent transition hover:bg-accent/20 disabled:opacity-40 cursor-pointer"
              >
                {sfxLoading ? <SpinnerIcon className="h-3 w-3" /> : <UploadIcon className="h-3 w-3" />}
                <span>Upload SFX</span>
              </button>
              <button
                type="button"
                onClick={() => void toggleRecord()}
                disabled={sfxLoading}
                className={`focus-ring inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2 text-[10.5px] font-semibold transition cursor-pointer ${
                  recording
                    ? "border-red-500 bg-red-500/15 text-red-500 animate-pulse"
                    : "border-line bg-surface text-ink hover:border-emerald-500"
                }`}
              >
                {recording ? (
                  <>
                    <StopSquareIcon className="h-3 w-3" />
                    <span className="font-mono tabular-nums">{formatTime(recElapsed, true)}</span>
                  </>
                ) : (
                  <>
                    <MicIcon className="h-3 w-3 text-emerald-500" />
                    <span>{isId ? "Rekam VO" : "Record VO"}</span>
                  </>
                )}
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={sfxQuery}
                onChange={(e) => setSfxQuery(e.target.value)}
                placeholder={isId ? "Cari SFX (whoosh, pop, glitch…)" : "Search SFX…"}
                className="input h-8 w-full pl-8 text-[11.5px]"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {SFX_CATEGORY_LABELS.map((cat) => {
                const active = sfxCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSfxCategory(cat.id)}
                    className={`focus-ring rounded-md border px-2 py-1 text-[10px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? "border-accent bg-accent text-accent-ink"
                        : "border-line bg-paper text-muted hover:text-ink"
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              {filteredBuiltin.map((item) => {
                const isPlaying = previewingId === `builtin:${item.id}`;
                const isAdding = addingId === item.id;
                const bookmarked = isBuiltinBookmarked(item.id);
                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-2 rounded-lg border border-line bg-paper/55 px-2 py-2 transition hover:border-line-strong"
                  >
                    <button
                      type="button"
                      onClick={() => void handlePreviewBuiltin(item)}
                      aria-label={isPlaying ? "Stop preview" : `Preview ${item.label}`}
                      className={`focus-ring grid h-7 w-7 shrink-0 place-items-center rounded-md border transition cursor-pointer ${
                        isPlaying
                          ? "border-accent bg-accent text-accent-ink"
                          : "border-line bg-surface text-ink hover:border-accent"
                      }`}
                    >
                      {isPlaying ? (
                        <Square className="h-3 w-3" fill="currentColor" />
                      ) : (
                        <Play className="h-3 w-3 translate-x-[0.5px]" fill="currentColor" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[11.5px] font-semibold text-ink">
                          {item.label}
                        </span>
                        <span className="shrink-0 font-mono text-[9.5px] tabular-nums text-muted">
                          {item.duration.toFixed(2)}s
                        </span>
                      </div>
                      <p className="truncate text-[9.5px] text-muted">{item.description}</p>
                    </div>

                    {onToggleSfxBookmark && (
                      <button
                        type="button"
                        onClick={() =>
                          void onToggleSfxBookmark({
                            source: "builtin",
                            label: item.label,
                            category: item.category,
                            duration: item.duration,
                            builtinId: item.id,
                          })
                        }
                        title={bookmarked ? "Hapus bookmark" : "Simpan ke Favorit"}
                        className={`focus-ring grid h-7 w-7 shrink-0 place-items-center rounded-md transition cursor-pointer ${
                          bookmarked ? "text-amber-400" : "text-muted hover:text-amber-400"
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5" fill={bookmarked ? "currentColor" : "none"} />
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isAdding || sfxLoading}
                      onClick={() => void handleAddBuiltin(item)}
                      title="Tambahkan di posisi playhead"
                      className="focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-2 text-[10px] font-semibold text-accent transition hover:bg-accent/20 disabled:opacity-40 cursor-pointer"
                    >
                      {isAdding ? <SpinnerIcon className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: BOOKMARKED / SAVED SFX COLLECTION */}
        {audioTab === "bookmarks" && onAddSfx && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-paper/45 px-2.5 py-2 text-[10.5px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                {isCloudSignedIn ? (
                  <Cloud className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <HardDrive className="h-3.5 w-3.5 text-amber-400" />
                )}
                <span>
                  {isCloudSignedIn
                    ? isId
                      ? "Koleksi tersinkron ke cloud"
                      : "Synced to cloud account"
                    : isId
                      ? "Tersimpan lokal di browser ini"
                      : "Saved locally in this browser"}
                </span>
              </span>
              <span className="font-mono text-[10px] tabular-nums text-ink">
                {sfxBookmarks.length}
              </span>
            </div>

            {sfxBookmarks.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line bg-paper/40 px-3 py-5 text-center">
                <Volume2 className="mx-auto mb-1.5 h-5 w-5 text-muted/60" />
                <p className="text-[11px] font-medium text-ink">
                  {isId ? "Belum ada SFX favorit" : "No saved SFX yet"}
                </p>
                <p className="mt-1 text-[10.5px] leading-snug text-muted">
                  {isId
                    ? "Klik ikon bookmark di tab SFX Library atau pada klip SFX yang sudah kamu upload."
                    : "Click the bookmark icon in SFX Library or on an uploaded SFX clip."}
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {sfxBookmarks.map((bm) => {
                  const builtinMeta =
                    bm.source === "builtin"
                      ? BUILTIN_SFX_LIBRARY.find((b) => b.id === bm.builtinId)
                      : null;
                  const isPlaying =
                    bm.source === "builtin"
                      ? previewingId === `builtin:${bm.builtinId}`
                      : previewingId === `url:${bm.id}`;
                  const isAdding = bm.source === "builtin" && addingId === bm.builtinId;

                  return (
                    <div
                      key={bm.id}
                      className="flex items-center gap-2 rounded-lg border border-line bg-paper/55 px-2 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (builtinMeta) {
                            void handlePreviewBuiltin(builtinMeta);
                          } else if (bm.url) {
                            handlePreviewUrl(bm.id, bm.url);
                          }
                        }}
                        className={`focus-ring grid h-7 w-7 shrink-0 place-items-center rounded-md border transition cursor-pointer ${
                          isPlaying
                            ? "border-accent bg-accent text-accent-ink"
                            : "border-line bg-surface text-ink hover:border-accent"
                        }`}
                      >
                        {isPlaying ? (
                          <Square className="h-3 w-3" fill="currentColor" />
                        ) : (
                          <Play className="h-3 w-3 translate-x-[0.5px]" fill="currentColor" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11.5px] font-semibold text-ink">
                          {bm.label}
                        </div>
                        <div className="flex items-center gap-1.5 font-mono text-[9.5px] tabular-nums text-muted">
                          <span>{bm.source === "builtin" ? "Built-in" : "Upload"}</span>
                          <span>·</span>
                          <span>{bm.duration.toFixed(2)}s</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isAdding || sfxLoading}
                        onClick={() => {
                          if (builtinMeta) void handleAddBuiltin(builtinMeta);
                          else handleAddBookmarkedUpload(bm);
                        }}
                        title="Tambahkan di posisi playhead"
                        className="focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-2 text-[10px] font-semibold text-accent transition hover:bg-accent/20 disabled:opacity-40 cursor-pointer"
                      >
                        {isAdding ? <SpinnerIcon className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      </button>

                      {onDeleteSfxBookmark && (
                        <button
                          type="button"
                          onClick={() => void onDeleteSfxBookmark(bm.id)}
                          aria-label="Hapus bookmark"
                          className="focus-ring rounded p-1 text-muted hover:text-red-400 cursor-pointer"
                        >
                          <TrashIcon className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {error && <p className="alert mt-2.5">{error}</p>}

      <input
        ref={inputRef}
        type="file"
        accept="audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/flac"
        hidden
        onChange={(event) => {
          void handleFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <input
        ref={sfxInputRef}
        type="file"
        accept="audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/flac,audio/webm"
        hidden
        onChange={(event) => {
          void handleSfxFile(event.target.files?.[0], "sfx");
          event.target.value = "";
        }}
      />
    </Panel>
  );
}
