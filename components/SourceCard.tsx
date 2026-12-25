"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatTime } from "@/lib/format";
import { importFromLink, uploadMedia } from "@/lib/media";
import { getVideoFilmstrip, peekVideoFilmstrip } from "@/lib/timeline-media";
import { MAX_CLIPS, type Clip, type MediaAsset } from "@/lib/types";
import {
  AlertIcon,
  FilmIcon,
  ImageIcon,
  LinkIcon,
  PlusIcon,
  SparklesIcon,
  SpinnerIcon,
  TrashIcon,
  UploadIcon,
  XIcon,
} from "./icons";
import { useI18n } from "@/lib/i18n";

export const MEDIA_LIBRARY_DRAG_TYPE = "application/x-fasttrack-media";

type Props = {
  mediaBin: MediaAsset[];
  clips: Clip[];
  busy: boolean;
  sampleBusy?: boolean;
  expiredIds?: Set<string>;
  onImportAsset: (asset: MediaAsset) => Promise<void>;
  onAddToTimeline: (asset: MediaAsset) => Promise<void>;
  onDeleteFromLibrary: (assetId: string, removeUsages: boolean) => void;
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
  mediaBin,
  clips,
  busy,
  sampleBusy = false,
  expiredIds,
  onImportAsset,
  onAddToTimeline,
  onDeleteFromLibrary,
  onLoadSample,
}: Props) {
  const { t, errorText } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<null | "upload" | "link">(null);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [addingAssetId, setAddingAssetId] = useState<string | null>(null);
  const [fileDragging, setFileDragging] = useState(false);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [pendingDelete, setPendingDelete] = useState<MediaAsset | null>(null);

  // Count how many main timeline clips currently reference each library asset.
  const usageCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const clip of clips) {
      map.set(clip.asset.id, (map.get(clip.asset.id) ?? 0) + 1);
    }
    return map;
  }, [clips]);

  // Extract thumbnails for video assets; images render directly.
  useEffect(() => {
    let cancelled = false;
    const seen = new Set<string>();
    for (const asset of mediaBin) {
      const id = asset.id;
      if (seen.has(id) || expiredIds?.has(id)) continue;
      seen.add(id);
      if (asset.kind === "image") {
        setThumbs((prev) => (prev[id] === asset.url ? prev : { ...prev, [id]: asset.url }));
        continue;
      }
      const cached = peekVideoFilmstrip(id);
      if (cached && cached.length > 0) {
        const pick = cached[Math.min(1, cached.length - 1)] ?? cached[0];
        setThumbs((prev) => (prev[id] === pick ? prev : { ...prev, [id]: pick }));
        continue;
      }
      void getVideoFilmstrip(id, asset.url, asset.duration).then((frames) => {
        if (cancelled || !frames.length) return;
        const pick = frames[Math.min(1, frames.length - 1)] ?? frames[0];
        setThumbs((prev) => (prev[id] === pick ? prev : { ...prev, [id]: pick }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [mediaBin, expiredIds]);

  useEffect(() => {
    if (linkOpen) {
      window.setTimeout(() => linkInputRef.current?.focus(), 20);
    }
  }, [linkOpen]);

  const timelineFull = clips.length >= MAX_CLIPS;
  const disabled = busy || sampleBusy || working !== null;

  async function handleFiles(fileList: FileList | File[] | undefined | null) {
    if (!fileList || !fileList.length) return;
    const files = Array.from(fileList);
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
          await onImportAsset(asset);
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

  async function handleLink() {
    if (!link.trim()) {
      setError(t("common.pasteLinkFirst"));
      return;
    }
    setError(null);
    setWorking("link");
    try {
      const asset = await importFromLink(link.trim());
      await onImportAsset(asset);
      setLink("");
      setLinkOpen(false);
    } catch (err) {
      setError(err instanceof Error ? errorText(err.message) : t("common.linkFailed"));
    } finally {
      setWorking(null);
    }
  }

  async function handleAddClick(asset: MediaAsset) {
    setError(null);
    setAddingAssetId(asset.id);
    try {
      await onAddToTimeline(asset);
    } catch (err) {
      setError(err instanceof Error ? errorText(err.message) : t("common.genericError"));
    } finally {
      setAddingAssetId(null);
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

  const pendingUsageCount = pendingDelete ? usageCounts.get(pendingDelete.id) ?? 0 : 0;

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
      {/* Top Import Bar */}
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
              : "Import Media"}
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

      {/* Media Library Grid */}
      {mediaBin.length === 0 ? (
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
                Impor Video atau Gambar
              </span>
              <span className="block text-[10.5px] leading-snug text-muted">
                File masuk ke library dulu — pilih sendiri mana yang ditaruh ke timeline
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
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[10.5px] text-muted">
            <span className="font-mono tabular-nums">
              {mediaBin.length} media di library
            </span>
            <span className="font-mono tabular-nums">
              Timeline {clips.length}/{MAX_CLIPS}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {mediaBin.map((asset) => {
              const isExpired = Boolean(expiredIds?.has(asset.id));
              const thumb = thumbs[asset.id];
              const resLabel = resolutionLabel(asset);
              const usage = usageCounts.get(asset.id) ?? 0;
              const isAdding = addingAssetId === asset.id;
              const isImg = asset.kind === "image";

              return (
                <div
                  key={asset.id}
                  draggable={!isExpired}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "copy";
                    event.dataTransfer.setData(MEDIA_LIBRARY_DRAG_TYPE, JSON.stringify(asset));
                    event.dataTransfer.setData("text/plain", asset.name);
                  }}
                  className="group flex min-w-0 flex-col gap-1"
                >
                  <div
                    className={`relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-stage transition ${
                      isExpired
                        ? "ring-2 ring-amber-500/75"
                        : "ring-1 ring-line/80 hover:ring-accent/70 cursor-grab active:cursor-grabbing"
                    }`}
                  >
                    {thumb && !isExpired ? (
                      <img
                        src={thumb}
                        alt={asset.name}
                        draggable={false}
                        referrerPolicy="no-referrer"
                        className="block h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-white/[0.06] to-white/[0.01] text-white/35">
                        {isImg ? <ImageIcon className="h-5 w-5" /> : <FilmIcon className="h-5 w-5" />}
                      </div>
                    )}

                    {/* Top-left quiet type text */}
                    <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[8.5px] font-bold text-white/95 backdrop-blur-[2px]">
                      {isImg ? "IMG" : "VID"}
                    </span>

                    {/* Top-right separate Delete from Library action */}
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setPendingDelete(asset);
                      }}
                      aria-label={`Hapus ${asset.name} dari library`}
                      title="Hapus permanen dari library"
                      className="focus-ring absolute right-1 top-1 grid h-6 w-6 place-items-center rounded bg-black/70 text-white/90 opacity-0 transition hover:bg-red-500 hover:text-white group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
                    >
                      <TrashIcon className="h-3 w-3" />
                    </button>

                    {/* Expired notice */}
                    {isExpired && (
                      <div className="pointer-events-none absolute inset-x-1.5 top-1/2 flex -translate-y-1/2 items-center justify-center gap-1 rounded bg-amber-500/90 px-1.5 py-1 text-[9.5px] font-bold text-black">
                        <AlertIcon className="h-3 w-3 shrink-0" />
                        <span className="truncate">Expired</span>
                      </div>
                    )}

                    {/* Bottom contrast scrim with duration, resolution, and (+) Add to Timeline */}
                    <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-1 bg-gradient-to-t from-black/88 via-black/45 to-transparent px-1.5 pb-1 pt-5">
                      <span className="truncate font-mono text-[9px] font-medium tabular-nums text-white/95">
                        {formatTime(asset.duration, true)}
                        {resLabel ? ` · ${resLabel}` : ""}
                      </span>
                      <button
                        type="button"
                        disabled={timelineFull || isExpired || isAdding || busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleAddClick(asset);
                        }}
                        title={
                          timelineFull
                            ? t("source.limitReached")
                            : "Tambahkan ke timeline"
                        }
                        aria-label={`Tambahkan ${asset.name} ke timeline`}
                        className="focus-ring grid h-6 w-6 shrink-0 place-items-center rounded-md bg-accent text-accent-ink shadow-sm transition hover:brightness-110 disabled:opacity-40 cursor-pointer"
                      >
                        {isAdding ? (
                          <SpinnerIcon className="h-3 w-3" />
                        ) : (
                          <PlusIcon className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="min-w-0 px-0.5">
                    <p className="truncate text-[11px] font-medium text-ink">{asset.name}</p>
                    {usage > 0 && (
                      <p className="font-mono text-[9px] tabular-nums text-muted">
                        {usage} klip di timeline
                      </p>
                    )}
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={disabled}
              className="focus-ring flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line-strong/80 text-muted transition hover:border-accent/60 hover:bg-ink/[0.02] hover:text-ink cursor-pointer disabled:opacity-40"
            >
              <PlusIcon className="h-4 w-4" />
              <span className="text-[10.5px] font-semibold">Import</span>
            </button>
          </div>

          <p className="text-[10px] leading-snug text-muted">
            Klik tombol + atau seret media ke timeline. Menghapus klip di timeline tidak menghapus file di library.
          </p>
        </div>
      )}

      {/* Confirmation Dialog for Permanent Library Deletion */}
      {pendingDelete &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[160] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={() => setPendingDelete(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-media-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[380px] space-y-4 rounded-xl border border-line-strong bg-surface p-5 shadow-2xl"
            >
              <div className="space-y-1.5">
                <h3 id="delete-media-title" className="text-[14px] font-semibold text-ink">
                  Hapus media dari library?
                </h3>
                <p className="text-[12px] leading-relaxed text-muted">
                  <span className="font-semibold text-ink">{pendingDelete.name}</span> akan dihapus dari daftar Import Media.
                </p>
                {pendingUsageCount > 0 && (
                  <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-snug text-amber-200">
                    Media ini sedang dipakai oleh <strong className="font-mono">{pendingUsageCount}</strong> klip di timeline.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setPendingDelete(null)}
                  className="focus-ring h-9 rounded-lg border border-line bg-paper px-3 text-[12px] font-medium text-ink transition hover:border-line-strong cursor-pointer whitespace-nowrap"
                >
                  Batal
                </button>
                {pendingUsageCount > 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteFromLibrary(pendingDelete.id, false);
                        setPendingDelete(null);
                      }}
                      className="focus-ring h-9 rounded-lg border border-line bg-surface px-3 text-[12px] font-semibold text-ink transition hover:border-red-500/60 hover:text-red-400 cursor-pointer whitespace-nowrap"
                    >
                      Hapus dari Library Saja
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteFromLibrary(pendingDelete.id, true);
                        setPendingDelete(null);
                      }}
                      className="focus-ring h-9 rounded-lg bg-red-600 px-3 text-[12px] font-semibold text-white transition hover:bg-red-500 cursor-pointer whitespace-nowrap"
                    >
                      Hapus &amp; Lepas Klip
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteFromLibrary(pendingDelete.id, false);
                      setPendingDelete(null);
                    }}
                    className="focus-ring h-9 rounded-lg bg-red-600 px-3 text-[12px] font-semibold text-white transition hover:bg-red-500 cursor-pointer whitespace-nowrap"
                  >
                    Hapus Permanen
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body,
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
    </div>
  );
}
