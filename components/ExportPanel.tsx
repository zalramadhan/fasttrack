"use client";

import { useMemo } from "react";
import {
  downloadSubtitleFile,
  formatSegmentsToSRT,
  formatSegmentsToVTT,
} from "@/lib/captions";
import {
  getExportFormatSupport,
  type ExportCodec,
  type ExportFormat,
  type GifExportOptions,
} from "@/lib/export-client";
import { formatTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { TextLayer } from "@/lib/types";
import { CameraIcon, DownloadIcon, PlusIcon, SpinnerIcon } from "./icons";
import { Divider, EmptyHint, FieldGroup, Panel, Segmented } from "./ui";

export type ExportQuality = "standard" | "high" | "ultra";

export type ExportUIState = {
  running: boolean;
  stage: "idle" | "preparing" | "frames" | "encoding" | "done" | "error";
  frame: number;
  totalFrames: number;
  encode: number;
  error: string | null;
  downloadUrl: string | null;
  fileName: string | null;
  startedAt: number | null;
};

type Props = {
  ready: boolean;
  duration: number;
  width: number;
  height: number;
  layerCount: number;
  clipCount: number;
  textLayers?: TextLayer[];
  resolution: 360 | 720 | 1080;
  fps?: 30 | 60;
  onFps?: (value: 30 | 60) => void;
  format?: ExportFormat;
  onFormat?: (value: ExportFormat) => void;
  codec?: ExportCodec;
  onCodec?: (value: ExportCodec) => void;
  gifOptions?: GifExportOptions;
  onGifOptions?: (value: GifExportOptions) => void;
  fileName?: string;
  onFileName?: (value: string) => void;
  onCaptureCover?: () => void;
  onResolution: (value: 360 | 720 | 1080) => void;
  quality: ExportQuality;
  onQuality: (value: ExportQuality) => void;
  state: ExportUIState;
  onExport: () => void;
  onCancel: () => void;
  onAddVideo: () => void;
};

export function bitrateForQuality(quality: ExportQuality): number {
  return quality === "ultra" ? 18 : quality === "high" ? 12 : 7;
}

export default function ExportPanel({
  ready,
  duration,
  width,
  height,
  layerCount,
  clipCount,
  textLayers = [],
  resolution,
  fps = 30,
  onFps,
  format = "auto",
  onFormat,
  codec = "auto",
  onCodec,
  gifOptions = { width: 480, fps: 12 },
  onGifOptions,
  fileName = "",
  onFileName,
  onCaptureCover,
  onResolution,
  quality,
  onQuality,
  state,
  onExport,
  onCancel,
  onAddVideo,
}: Props) {
  const { t, lang } = useI18n();
  const isId = lang === "id";
  const support = useMemo(
    () =>
      typeof window !== "undefined"
        ? getExportFormatSupport()
        : { mp4: true, webm: true, wav: true, gif: true, codecs: { h264: true, vp9: true, vp8: true } },
    [],
  );

  const isAudioOnly = format === "wav";
  const isGif = format === "gif";
  const isVideo = !isAudioOnly && !isGif;

  const bitrate = bitrateForQuality(quality);
  const gifOutHeight = Math.max(
    2,
    Math.round(((gifOptions.width * Math.max(1, height)) / Math.max(1, width)) / 2) * 2,
  );
  const estimatedMb = isAudioOnly
    ? Math.max(0.1, Math.round(((44100 * 4 * duration) / (1024 * 1024)) * 10) / 10)
    : isGif
      ? Math.max(
          0.2,
          Math.round(((gifOptions.width * gifOutHeight * 0.22 * gifOptions.fps * duration) / (1024 * 1024)) * 10) / 10,
        )
      : Math.round((bitrate * duration) / 8);

  const frameProgress = state.totalFrames ? state.frame / state.totalFrames : 0;
  const overall =
    state.stage === "encoding"
      ? 0.45 + state.encode * 0.55
      : state.stage === "done"
        ? 1
        : frameProgress * (isGif ? 0.85 : 0.45);

  const busy = state.running;
  const canExport = ready;
  const stageLabel =
    state.stage === "preparing"
      ? t("export.stagePreparing")
      : state.stage === "frames"
        ? t("export.stageFrames")
        : state.stage === "encoding"
          ? t("export.stageEncoding")
          : state.stage === "done"
            ? t("export.stageDone")
            : t("export.stageWorking");

  const extLabel =
    format === "wav"
      ? ".wav"
      : format === "gif"
        ? ".gif"
        : codec === "h264"
          ? support.codecs.h264
            ? ".mp4"
            : ".webm"
          : codec === "vp9" || codec === "vp8"
            ? ".webm"
            : format === "webm"
              ? ".webm"
              : support.mp4
                ? ".mp4"
                : ".webm";

  const captionSegments = useMemo(
    () =>
      textLayers
        .filter((l) => l.text.trim().length > 0)
        .sort((a, b) => a.start - b.start)
        .map((l) => ({ id: l.id, start: l.start, end: l.end, text: l.text.trim() })),
    [textLayers],
  );

  const handleSubtitleExport = (subFmt: "srt" | "vtt") => {
    if (!captionSegments.length) return;
    const base = (fileName || "fasttrack-captions").replace(/\.(mp4|webm|wav|gif|srt|vtt)$/i, "");
    const content =
      subFmt === "vtt" ? formatSegmentsToVTT(captionSegments) : formatSegmentsToSRT(captionSegments);
    downloadSubtitleFile(content, subFmt, base || "fasttrack-captions");
  };

  return (
    <Panel flat title={t("export.title")}>
      <div className="space-y-3">
        {onFormat && (
          <FieldGroup label={isId ? "Format export" : "Export format"}>
            <Segmented<ExportFormat>
              value={format}
              onChange={(val) => !busy && onFormat(val)}
              options={[
                { value: "auto", label: "Auto", title: isId ? "Otomatis MP4 (fallback WebM)" : "Auto MP4 (WebM fallback)" },
                { value: "mp4", label: "MP4", title: support.mp4 ? "H.264 / AAC MP4" : "Fallback to WebM" },
                { value: "webm", label: "WebM", title: "VP9 / VP8 WebM" },
                { value: "gif", label: "GIF", title: isId ? "Animasi GIF berulang" : "Looping animated GIF" },
                { value: "wav", label: "WAV", title: isId ? "Audio saja (PCM WAV)" : "Audio only (PCM WAV)" },
              ]}
            />
            {format === "mp4" && !support.mp4 && (
              <p className="mt-1 text-[10.5px] leading-snug text-amber-600 dark:text-amber-400">
                {isId
                  ? "Browser ini belum mendukung rekaman MP4 native — otomatis disimpan sebagai WebM."
                  : "This browser doesn't support native MP4 recording — export will fall back to WebM."}
              </p>
            )}
          </FieldGroup>
        )}

        {isVideo && (
          <>
            <FieldGroup label={t("export.resolution")}>
              <Segmented<"720" | "1080">
                value={(resolution === 360 ? "720" : String(resolution)) as "720" | "1080"}
                onChange={(value) => onResolution(Number(value) as 720 | 1080)}
                options={[
                  { value: "1080", label: "1080p", title: t("export.fullQuality") },
                  { value: "720", label: "720p", title: t("export.faster") },
                ]}
              />
            </FieldGroup>

            <FieldGroup label={t("export.quality")}>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    {
                      value: "standard",
                      title: t("export.defaultQuality"),
                      bitrate: "7 Mbps",
                    },
                    {
                      value: "high",
                      title: t("export.high"),
                      bitrate: "12 Mbps",
                    },
                    {
                      value: "ultra",
                      title: "Ultra",
                      bitrate: "18 Mbps",
                    },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => onQuality(option.value)}
                    disabled={busy}
                    className={`focus-ring rounded-[10px] border px-2 py-2 text-left transition cursor-pointer ${
                      quality === option.value
                        ? "border-accent bg-accent/[0.08]"
                        : "border-line bg-paper/45 hover:border-line-strong"
                    }`}
                  >
                    <span className="block truncate text-[11.5px] font-semibold text-ink">
                      {option.title}
                    </span>
                    <span className="mt-0.5 block font-mono text-[10px] tabular-nums text-muted">
                      {option.bitrate}
                    </span>
                  </button>
                ))}
              </div>
            </FieldGroup>

            {onCodec && (
              <FieldGroup label={isId ? "Preset codec" : "Codec preset"}>
                <div className="grid grid-cols-4 gap-1 rounded-[10px] border border-line bg-paper/60 p-1">
                  {(
                    [
                      { id: "auto", label: "Auto", supported: true },
                      { id: "h264", label: "H.264", supported: support.codecs.h264 },
                      { id: "vp9", label: "VP9", supported: support.codecs.vp9 },
                      { id: "vp8", label: "VP8", supported: support.codecs.vp8 },
                    ] as const
                  ).map((item) => {
                    const active = codec === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={busy || !item.supported}
                        onClick={() => onCodec(item.id)}
                        title={
                          item.supported
                            ? item.label
                            : isId
                              ? `${item.label} tidak didukung browser ini`
                              : `${item.label} is not supported by this browser`
                        }
                        className={`focus-ring h-7 rounded-[7px] text-[11px] font-semibold whitespace-nowrap transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                          active
                            ? "bg-surface text-ink shadow-sm"
                            : "text-muted hover:text-ink"
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </FieldGroup>
            )}
          </>
        )}

        {isGif && onGifOptions && (
          <div className="space-y-3">
            <FieldGroup label={isId ? "Ukuran GIF" : "GIF size"}>
              <Segmented<"320" | "480" | "640">
                value={String(gifOptions.width) as "320" | "480" | "640"}
                onChange={(val) =>
                  !busy &&
                  onGifOptions({
                    ...gifOptions,
                    width: Number(val) as 320 | 480 | 640,
                  })
                }
                options={[
                  { value: "320", label: "320 px" },
                  { value: "480", label: "480 px" },
                  { value: "640", label: "640 px" },
                ]}
              />
            </FieldGroup>
            <FieldGroup label={isId ? "Frame rate GIF" : "GIF frame rate"}>
              <Segmented<"8" | "12" | "15">
                value={String(gifOptions.fps) as "8" | "12" | "15"}
                onChange={(val) =>
                  !busy &&
                  onGifOptions({
                    ...gifOptions,
                    fps: Number(val) as 8 | 12 | 15,
                  })
                }
                options={[
                  { value: "8", label: "8 fps" },
                  { value: "12", label: "12 fps" },
                  { value: "15", label: "15 fps" },
                ]}
              />
            </FieldGroup>
          </div>
        )}

        {onFileName && (
          <FieldGroup label={isId ? "Nama file" : "File name"}>
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={fileName}
                onChange={(e) => onFileName(e.target.value)}
                disabled={busy}
                maxLength={64}
                placeholder="fasttrack-video"
                className="input flex-1 text-[12px]"
              />
              <span className="font-mono text-[11px] text-muted">{extLabel}</span>
            </div>
          </FieldGroup>
        )}

        {isVideo && onFps && (
          <FieldGroup label="Frame rate">
            <Segmented<"30" | "60">
              value={String(fps) as "30" | "60"}
              onChange={(v) => onFps(Number(v) as 30 | 60)}
              options={[
                { value: "30", label: "30 fps" },
                { value: "60", label: "60 fps" },
              ]}
            />
          </FieldGroup>
        )}

        <div className="rounded-[10px] border border-line bg-paper/60 px-3 py-2.5">
          <dl className="space-y-1.5 text-[11.5px]">
            <SummaryRow label={isId ? "Format" : "Format"} value={extLabel.replace(".", "").toUpperCase()} />
            {isVideo && <SummaryRow label={t("export.ratioRes")} value={`${width}×${height}`} />}
            {isGif && (
              <SummaryRow
                label={isId ? "Dimensi GIF" : "GIF dimensions"}
                value={`${gifOptions.width}×${gifOutHeight}`}
              />
            )}
            <SummaryRow label={t("export.duration")} value={formatTime(duration, true)} />
            {isVideo && <SummaryRow label={t("export.fps")} value={`${fps} fps`} />}
            {isGif && <SummaryRow label={t("export.fps")} value={`${gifOptions.fps} fps`} />}
            <SummaryRow
              label={t("export.video")}
              value={t("export.clips", { count: clipCount })}
            />
            {!isAudioOnly && (
              <SummaryRow
                label={t("export.text")}
                value={t("export.layers", { count: layerCount })}
              />
            )}
            <SummaryRow label={t("export.estimate")} value={`± ${estimatedMb} MB`} />
          </dl>
        </div>

        {/* Dedicated SRT / VTT captions export row */}
        <div className="space-y-1.5 border-t border-line pt-3">
          <div className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="font-medium text-ink">
              {isId ? "Export subtitle / caption" : "Export captions"}
            </span>
            <span className="font-mono text-[10.5px] tabular-nums text-muted">
              {captionSegments.length} {isId ? "baris" : "lines"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={!captionSegments.length || busy}
              onClick={() => handleSubtitleExport("srt")}
              className="btn h-8 justify-center py-0 text-[11.5px]"
            >
              <DownloadIcon className="h-3.5 w-3.5" /> SRT
            </button>
            <button
              type="button"
              disabled={!captionSegments.length || busy}
              onClick={() => handleSubtitleExport("vtt")}
              className="btn h-8 justify-center py-0 text-[11.5px]"
            >
              <DownloadIcon className="h-3.5 w-3.5" /> VTT
            </button>
          </div>
          {!captionSegments.length && (
            <p className="text-[10.5px] text-muted">
              {isId
                ? "Tambahkan teks atau generate caption untuk mengunduh file .SRT / .VTT."
                : "Add text layers or generate captions to download .SRT / .VTT files."}
            </p>
          )}
        </div>

        {!ready && <EmptyHint>{t("export.empty")}</EmptyHint>}

        {state.stage === "error" && (
          <p className="alert">{state.error}</p>
        )}

        {busy && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-ink">{stageLabel}</span>
              <span className="font-mono tabular-nums text-accent">
                {Math.round(overall * 100)}%
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-300"
                style={{ width: `${Math.max(2, overall * 100)}%` }}
              />
            </div>
            {state.stage === "frames" && (
              <p className="font-mono text-[10px] tabular-nums text-muted">
                {t("export.frame", { frame: state.frame, total: state.totalFrames })}
              </p>
            )}
            <button type="button" onClick={onCancel} className="btn w-full">
              {t("export.cancel")}
            </button>
          </div>
        )}

        {!busy && state.stage === "done" && state.downloadUrl && (
          <div className="space-y-2">
            <a href={state.downloadUrl} download={state.fileName ?? "fasttrack.webm"} className="btn btn-primary w-full">
              <DownloadIcon className="h-4 w-4" /> {t("export.download")}
            </a>
            <button type="button" onClick={onExport} className="btn w-full">
              {t("export.again")}
            </button>
          </div>
        )}

        {!busy && state.stage !== "done" && (
          <button
            type="button"
            onClick={onExport}
            disabled={!canExport}
            className="btn btn-primary w-full"
          >
            {state.stage === "preparing" ? (
              <SpinnerIcon className="h-4 w-4" />
            ) : (
              <DownloadIcon className="h-4 w-4" />
            )}
            {isAudioOnly
              ? "Export Audio WAV"
              : isGif
                ? isId
                  ? "Export Animasi GIF"
                  : "Export Animated GIF"
                : t("export.button", { rate: String(bitrate) })}
          </button>
        )}

        {!isAudioOnly && onCaptureCover && (
          <button
            type="button"
            onClick={onCaptureCover}
            disabled={!ready || busy}
            className="btn w-full"
          >
            <CameraIcon className="h-3.5 w-3.5" />{" "}
            {isId ? "Simpan frame saat ini sebagai PNG" : "Save current frame as PNG cover"}
          </button>
        )}

        <button type="button" onClick={onAddVideo} className="btn w-full">
          <PlusIcon className="h-3.5 w-3.5" /> {t("export.addVideo")}
        </button>

        <Divider />
        <p className="text-[10.5px] leading-relaxed text-muted">{t("export.note")}</p>
      </div>
    </Panel>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className="font-mono tabular-nums text-ink">{value}</dd>
    </div>
  );
}
