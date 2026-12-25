"use client";

import { useEffect, useRef, useState } from "react";
import { formatTime, uid } from "@/lib/format";
import { importFromLink, uploadMedia } from "@/lib/media";
import { getVideoFilmstrip, peekVideoFilmstrip } from "@/lib/timeline-media";
import { DEFAULT_TRANSITION, MAX_CLIPS, type Clip, type MediaAsset } from "@/lib/types";
import {
  AlertIcon,
  FilmIcon,
  LinkIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  SpinnerIcon,
  TrashIcon,
  UploadIcon,
  XIcon,
} from "./icons";
import { useI18n } from "@/lib/i18n";

type Props = {
  clips: Clip[];
  busy: boolean;
  sampleBusy?: boolean;
  expiredIds?: Set<string>;
  selectedKey?: string | null;
  onSelect?: (key: string) => void;
  onAdd: (asset: MediaAsset) => Promise<void>;
  onRemove: (key: string) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onReplace: (key: string, asset: MediaAsset) => Promise<void>;
  onLoadSample: () => Promise<void>;
};

function resolutionLabel(asset: MediaAsset): string | null {
  if (!asset.width || !asset.height) return null;
  const shortSide = Math.min(asset.width, asset.height);
  if (shortSide >= 2160) return "4K";
  if (shortSide >= 1080) return "1080p";
  if (shortSide >= 720) return "720p";
  if (shortSide >= 480) return "480p";
  return `${asset.width}×${asset.height}`;
}

export default function SourceCard({
  clips,
  busy,
  sampleBusy = false,
  expiredIds,
  selectedKey = null,
  onSelect,
  onAdd,
  onRemove,
  onReorder,
  onReplace,
  onLoadSample,
}: Props) {
  const { t, errorText } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<string | null>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<null | "upload" | "link" | "replace">(null);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [replacingKey, setReplacingKey] = useState<string | null>(null);
  const [fileDragging, setFileDragging] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  // Reuse the timeline's cached client-side frame extractor for crisp media thumbnails.
  useEffect(() => {
    let cancelled = false;
    const seen = new Set<string>();
    for (const clip of clips) {
      const id = clip.asset.id;
      if (seen.has(id) || expiredIds?.has(id)) continue;
      seen.add(id);
      const cached = peekVideoFilmstrip(id);
      if (cached && cached.length > 0) {
        const pick = cached[Math.min(1, cached.length - 1)] ?? cached[0];
        setThumbs((prev) => (prev[id] === pick ? prev : { ...prev, [id]: pick }));
        continue;
      }
      void getVideoFilmstrip(id, clip.asset.url, clip.asset.duration).then((frames) => {
        if (cancelled || !frames.length) return;
        const pick = frames[Math.min(1, frames.length - 1)] ?? frames[0];
        setThumbs((prev) => (prev[id] === pick ? prev : { ...prev, [id]: pick }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [clips, expiredIds]);

  useEffect(() => {
    if (linkOpen) {
      window.setTimeout(() => linkInputRef.current?.focus(), 20);
    }
  }, [linkOpen]);

  const full = clips.length >= MAX_CLIPS;
  const remainingSlots = Math.max(0, MAX_CLIPS - clips.length);
  const disabled = busy || sampleBusy || working !== null || full;

  async function handleFiles(fileList: FileList | File[] | undefined | null) {
    if (!fileList || !fileList.length) return;
    const files = Array.from(fileList).slice(0, remainingSlots);
    if (!files.length) return;
    setError(null);
    setWorking("upload");
    setUploadProgress({ done: 0, total: files.length });
    const errors: string[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        setUploadProgress({ done: i + 1, total: files.length });
        try {
          const isImg = files[i].type.startsWith("image/");
          const asset = await uploadMedia(files[i], isImg ? "image" : "video");
          await onAdd(asset);
        } catch (err) {
          errors.push(
            err instanceof Error ? errorText(err.message) : t("common.uploadFailed"),
          );
        }
      }
      if (errors.length) {
        setError(errors[0]);
      }
    } finally {
      setWorking(null);
      setUploadProgress(null);
    }
  }

  async function handleReplaceFile(file: File | undefined | null) {
    const targetKey = replaceTargetRef.current;
    replaceTargetRef.current = null;
    if (!file || !targetKey) return;
    setError(null);
    setWorking("replace");
    setReplacingKey(targetKey);
    try {
      const isImg = file.type.startsWith("image/");
      const asset = await uploadMedia(file, isImg ? "image" : "video");
      await onReplace(targetKey, asset);
    } catch (err) {
      setError(err instanceof Error ? errorText(err.message) : t("common.uploadFailed"));
    } finally {
      setWorking(null);
      setReplacingKey(null);
    }
  }

  function triggerReplace(key: string) {
    replaceTargetRef.current = key;
    replaceInputRef.current?.click();
  }

  async function handleLink() {
    if (!link.trim()) {
      setError(t("common.pasteLinkFirst"));
      return;
    }
    setError(null);
    setWorking("link");
    try {
      const asset = await importFromLink(link.trim());
      await onAdd(asset);
      setLink("");
      setLinkOpen(false);
    } catch (err) {
      setError(err instanceof Error ? errorText(err.message) : t("common.linkFailed"));
    } finally {
      setWorking(null);
    }
  }

  async function handleSample() {
    setError(null);
    try {
      await onLoadSample();
    } catch (err) {
      setError(err instanceof Error ? errorText(err.message) : t("common.genericError"));
    }
  }

  const handleContainerDragOver = (event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    if (!fileDragging) setFileDragging(true);
  };

  const handleContainerDragLeave = (event: React.DragEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setFileDragging(false);
    }
  };

  const handleContainerDrop = (event: React.DragEvent) => {
    if (!event.dataTransfer.files?.length) return;
    event.preventDefault();
    setFileDragging(false);
    if (!disabled) void handleFiles(event.dataTransfer.files);
  };

  return (
    <div
      id="source-card"
      onDragOver={handleContainerDragOver}
      onDragLeave={handleContainerDragLeave}
      onDrop={handleContainerDrop}
      className={`scroll-mt-20 space-y-3 rounded-xl transition ${
        fileDragging ? "ring-2 ring-accent/70 ring-offset-2 ring-offset-surface" : ""
      }`}
    >
      {/* Top CapCut-style Import Bar */}
      <div className="relative flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled}
          className="btn btn-primary h-9 flex-1 justify-center px-3 py-0 text-[12px] whitespace-nowrap"
        >
          {working === "upload" ? (
            <SpinnerIcon className="h-3.5 w-3.5" />
          ) : (
            <UploadIcon className="h-3.5 w-3.5" />
          )}
          <span>
            {working === "upload"
              ? uploadProgress && uploadProgress.total > 1
                ? t("source.uploadingCount", {
                    done: uploadProgress.done,
                    total: uploadProgress.total,
                  })
                : t("common.uploading")
              : full
                ? t("source.limitReached")
                : "Import"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setError(null);
            setLinkOpen((prev) => !prev);
          }}
          disabled={disabled}
          aria-expanded={linkOpen}
          aria-label={t("source.linkPlaceholder")}
          title={t("source.linkPlaceholder")}
          className={`focus-ring grid h-9 w-9 shrink-0 place-items-center rounded-[10px] border transition cursor-pointer disabled:opacity-40 ${
            linkOpen
              ? "border-accent bg-accent/15 text-accent"
              : "border-line bg-paper text-ink hover:border-line-strong"
          }`}
        >
          <LinkIcon className="h-4 w-4" />
        </button>

        {/* Compact Import Link Popover */}
        {linkOpen && (
          <>
            <button
              type="button"
              className="fixed inset-0 z-20 cursor-default"
              aria-label={t("studio.close")}
              onClick={() => setLinkOpen(false)}
            />
            <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 space-y-2 rounded-xl border border-line bg-surface p-2.5 shadow-[0_18px_40px_-16px_rgba(0,0,0,0.55)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-ink">
                  {t("source.linkPlaceholder")}
                </span>
                <button
                  type="button"
                  onClick={() => setLinkOpen(false)}
                  aria-label={t("studio.close")}
                  className="text-muted hover:text-ink cursor-pointer"
                >
                  <XIcon className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex gap-1.5">
                <input
                  ref={linkInputRef}
                  value={link}
                  onChange={(event) => setLink(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void handleLink();
                    if (event.key === "Escape") setLinkOpen(false);
                  }}
                  placeholder="https://…"
                  className="input h-8 flex-1 text-[11.5px]"
                  disabled={working === "link"}
                  spellCheck={false}
                />
                <button
                  type="button"
                  className="btn btn-primary h-8 shrink-0 px-2.5 py-0 text-[11px]"
                  onClick={() => void handleLink()}
                  disabled={working === "link" || !link.trim()}
                >
                  {working === "link" ? <SpinnerIcon className="h-3 w-3" /> : t("source.add")}
                </button>
              </div>
              <p className="text-[10px] leading-snug text-muted">{t("source.hint")}</p>
            </div>
          </>
        )}
      </div>

      {error && <p className="alert">{error}</p>}

      {/* Media Content */}
      {clips.length === 0 ? (
        <div className="space-y-3 pt-1">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={disabled}
            className={`focus-ring flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center transition cursor-pointer disabled:opacity-50 ${
              fileDragging
                ? "border-accent bg-accent/10"
                : "border-line-strong/80 hover:border-accent/60 hover:bg-ink/[0.02]"
            }`}
          >
            <span className="grid h-10 w-10 place-items-center rounded-full bg-accent/12 text-accent">
              <FilmIcon className="h-5 w-5" />
            </span>
            <div className="space-y-0.5">
              <span className="block text-[12.5px] font-semibold text-ink">
                {t("source.drop")}
              </span>
              <span className="block text-[10.5px] leading-snug text-muted">
                {t("source.maxNote")}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleSample()}
            disabled={busy || sampleBusy || working !== null}
            className="btn w-full border-accent/40 bg-accent/10 text-accent hover:bg-accent/15"
          >
            {sampleBusy ? (
              <SpinnerIcon className="h-3.5 w-3.5" />
            ) : (
              <SparklesIcon className="h-3.5 w-3.5" />
            )}
            {sampleBusy ? t("source.loadingSample") : t("source.trySample")}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-[10.5px] text-muted">
            <span className="font-mono tabular-nums">
              {clips.length}/{MAX_CLIPS} {t("source.count")}
            </span>
            <span>{t("source.maxNote")}</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {clips.map((clip, index) => {
              const isExpired = Boolean(expiredIds?.has(clip.asset.id));
              const isReplacing = replacingKey === clip.key;
              const isSelected = selectedKey === clip.key;
              const isDragged = dragIndex === index;
              const isDropTarget = dragOverIndex === index && dragIndex !== index;
              const thumb = thumbs[clip.asset.id];
              const resLabel = resolutionLabel(clip.asset);

              return (
                <div
                  key={clip.key}
                  draggable={clips.length > 1 && working === null}
                  onDragStart={(event) => {
                    setDragIndex(index);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", String(index));
                  }}
                  onDragOver={(event) => {
                    if (dragIndex === null) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    if (dragOverIndex !== index) setDragOverIndex(index);
                  }}
                  onDrop={(event) => {
                    if (dragIndex === null) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const from = dragIndex;
                    setDragIndex(null);
                    setDragOverIndex(null);
                    if (from !== index) onReorder(from, index);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={`group flex min-w-0 flex-col gap-1 transition ${
                    isDragged ? "opacity-45 scale-[0.98]" : ""
                  }`}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect?.(clip.key)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelect?.(clip.key);
                      }
                    }}
                    className={`focus-ring relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-stage transition cursor-pointer ${
                      isDropTarget
                        ? "ring-2 ring-accent ring-offset-2 ring-offset-surface"
                        : isSelected
                          ? "ring-2 ring-accent"
                          : isExpired
                            ? "ring-2 ring-amber-500/75"
                            : "ring-1 ring-line/80 hover:ring-line-strong"
                    }`}
                  >
                    {thumb && !isExpired ? (
                      <img
                        src={thumb}
                        alt={clip.asset.name}
                        draggable={false}
                        className="block h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-white/[0.06] to-white/[0.01] text-white/35">
                        <FilmIcon className="h-5 w-5" />
                      </div>
                    )}

                    {/* Top-left order index */}
                    <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[9.5px] font-bold tabular-nums text-white backdrop-blur-[2px]">
                      {index + 1}
                    </span>

                    {/* Top-right hover actions */}
                    <div className="absolute right-1 top-1 flex items-center gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                      {isExpired && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            triggerReplace(clip.key);
                          }}
                          disabled={working !== null}
                          aria-label={t("source.replace", { name: clip.asset.name })}
                          title={t("editor.replace")}
                          className="focus-ring grid h-6 w-6 place-items-center rounded bg-amber-500 text-black transition hover:bg-amber-400 cursor-pointer"
                        >
                          {isReplacing ? (
                            <SpinnerIcon className="h-3 w-3" />
                          ) : (
                            <RefreshIcon className="h-3 w-3" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onRemove(clip.key);
                        }}
                        aria-label={t("source.remove", { name: clip.asset.name })}
                        title={t("studio.delete")}
                        className="focus-ring grid h-6 w-6 place-items-center rounded bg-black/70 text-white transition hover:bg-red-500 cursor-pointer"
                      >
                        <TrashIcon className="h-3 w-3" />
                      </button>
                    </div>

                    {/* Expired inline notice */}
                    {isExpired && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          triggerReplace(clip.key);
                        }}
                        disabled={working !== null}
                        className="absolute inset-x-1.5 top-1/2 flex -translate-y-1/2 items-center justify-center gap-1 rounded bg-amber-500/90 px-1.5 py-1 text-[9.5px] font-bold text-black cursor-pointer"
                      >
                        <AlertIcon className="h-3 w-3 shrink-0" />
                        <span className="truncate">{t("editor.replace")}</span>
                      </button>
                    )}

                    {/* Bottom contrast scrim with duration & resolution */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-1.5 pb-1 pt-4">
                      <span className="block truncate font-mono text-[9.5px] font-medium tabular-nums text-white/95">
                        {formatTime(clip.asset.duration, true)}
                        {resLabel ? ` · ${resLabel}` : ""}
                      </span>
                    </div>
                  </div>

                  <p className="truncate px-0.5 text-[11px] font-medium text-ink">
                    {clip.asset.name}
                  </p>
                </div>
              );
            })}

            {!full && (
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={disabled}
                className="focus-ring flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line-strong/80 text-muted transition hover:border-accent/60 hover:bg-ink/[0.02] hover:text-ink cursor-pointer disabled:opacity-40"
              >
                <PlusIcon className="h-4 w-4" />
                <span className="text-[10.5px] font-semibold">{t("source.add")}</span>
              </button>
            )}
          </div>

          {clips.length > 1 && (
            <p className="text-[10px] text-muted">{t("source.dragHint")}</p>
          )}
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/x-matroska,image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        multiple
        hidden
        onChange={(event) => {
          void handleFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/x-matroska,image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        hidden
        onChange={(event) => {
          void handleReplaceFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </div>
  );
}

export function makeClip(asset: MediaAsset, trimEnd: number): Clip {
  return {
    key: uid("clip"),
    asset,
    trimStart: 0,
    trimEnd,
    transition: { ...DEFAULT_TRANSITION },
  };
}
