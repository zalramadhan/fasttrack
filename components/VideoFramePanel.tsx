"use client";

import { useRef, useState } from "react";
import {
  COLOR_FILTER_PRESETS,
  DEFAULT_COLOR_GRADE,
  DEFAULT_VIDEO_FRAME,
  type ColorGrade,
  type VideoBackground,
  type VideoFrame,
} from "@/lib/types";
import { ensureOverlayImage } from "@/lib/render";
import { ColorField, Divider, EmptyHint, FieldGroup, Panel, Segmented, SliderField } from "./ui";
import { ImageIcon, ResetIcon, TrashIcon } from "./icons";
import { useI18n } from "@/lib/i18n";

async function fileToBackgroundDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gambar tidak bisa dibaca."));
      el.src = objectUrl;
    });
    const maxSide = 1080;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 720) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 720) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas tidak tersedia.");
    ctx.drawImage(img, 0, 0, w, h);
    // Compress JPEG at 0.78 to keep cloud-synced project payload crisp and well under 1MB.
    return canvas.toDataURL("image/jpeg", 0.78);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

type Props = {
  hasSource: boolean;
  frame: VideoFrame;
  onChange: (frame: VideoFrame) => void;
};

export default function VideoFramePanel({ hasSource, frame, onChange }: Props) {
  const { t } = useI18n();
  const color = frame.color ?? DEFAULT_COLOR_GRADE;
  const imgInputRef = useRef<HTMLInputElement>(null);
  const [imgBusy, setImgBusy] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);

  async function handleBgImageFile(file: File | undefined | null) {
    if (!file) return;
    setImgError(null);
    setImgBusy(true);
    try {
      const src = await fileToBackgroundDataUrl(file);
      await ensureOverlayImage(src);
      patch({ background: "image", backgroundImage: src, backgroundFit: frame.backgroundFit ?? "cover" });
    } catch (err) {
      setImgError(err instanceof Error ? err.message : "Gagal memuat gambar.");
    } finally {
      setImgBusy(false);
    }
  }

  function patch(next: Partial<VideoFrame>) {
    onChange({ ...frame, ...next });
  }

  function patchColor(next: Partial<ColorGrade>) {
    patch({ color: { ...color, ...next } });
  }

  return (
    <Panel
      flat
      title={t("frame.background")}
      action={
        <button
          type="button"
          onClick={() => onChange(DEFAULT_VIDEO_FRAME)}
          disabled={!hasSource}
          className="focus-ring inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[10.5px] font-medium text-muted transition hover:text-ink disabled:opacity-40 cursor-pointer"
        >
          <ResetIcon className="h-3 w-3" /> {t("common.reset")}
        </button>
      }
    >
      {!hasSource ? (
        <EmptyHint>{t("frame.empty")}</EmptyHint>
      ) : (
        <fieldset className="space-y-3">
          <FieldGroup label={t("frame.background")}>
            <Segmented<VideoBackground>
              value={frame.background}
              onChange={(background) => patch({ background })}
              options={[
                { value: "crop", label: t("frame.fill") },
                { value: "blur", label: t("frame.blur") },
                { value: "solid", label: t("frame.color") },
                { value: "image", label: "Image" },
              ]}
            />
          </FieldGroup>

          {frame.background === "blur" && (
            <>
              <SliderField
                label={t("frame.blurStrength")}
                value={frame.blur}
                min={0}
                max={60}
                step={1}
                onChange={(blur) => patch({ blur })}
                suffix="px"
              />
              <SliderField
                label={t("frame.dim")}
                value={Math.round(frame.backgroundDim * 100)}
                min={0}
                max={85}
                step={1}
                onChange={(value) => patch({ backgroundDim: value / 100 })}
                suffix="%"
              />
            </>
          )}

          {frame.background === "solid" && (
            <ColorField
              label={t("frame.bgColor")}
              value={frame.backgroundColor}
              onChange={(backgroundColor) => patch({ backgroundColor })}
            />
          )}

          {frame.background === "image" && (
            <div className="space-y-2.5 rounded-lg border border-line bg-paper/45 p-2.5">
              <input
                ref={imgInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => {
                  void handleBgImageFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {frame.backgroundImage ? (
                <div className="flex items-center gap-2.5">
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md border border-line bg-surface">
                    <img
                      src={frame.backgroundImage}
                      alt="Background preview"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={imgBusy}
                      onClick={() => imgInputRef.current?.click()}
                      className="focus-ring inline-flex h-7 items-center gap-1 rounded-md border border-line bg-surface px-2.5 text-[10.5px] font-semibold text-ink transition hover:border-accent cursor-pointer"
                    >
                      <ImageIcon className="h-3 w-3" /> {imgBusy ? "…" : "Ganti"}
                    </button>
                    <button
                      type="button"
                      onClick={() => patch({ backgroundImage: undefined, background: "crop" })}
                      className="focus-ring inline-flex h-7 items-center gap-1 rounded-md border border-red-500/25 bg-red-500/5 px-2 text-[10.5px] font-semibold text-red-500 transition hover:bg-red-500/15 cursor-pointer"
                    >
                      <TrashIcon className="h-3 w-3" /> Hapus
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={imgBusy}
                  onClick={() => imgInputRef.current?.click()}
                  className="focus-ring flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface/60 py-3 text-[11px] font-semibold text-ink transition hover:border-accent hover:text-accent cursor-pointer disabled:opacity-45"
                >
                  <ImageIcon className="h-4 w-4 text-accent" />
                  {imgBusy ? "Memproses…" : "Import Gambar Background"}
                </button>
              )}

              {imgError && <p className="alert">{imgError}</p>}

              <div className="grid grid-cols-2 gap-1 rounded-md border border-line bg-surface p-0.5">
                {(["cover", "contain"] as const).map((fit) => (
                  <button
                    key={fit}
                    type="button"
                    onClick={() => patch({ backgroundFit: fit })}
                    className={`focus-ring h-6 rounded text-[10px] font-semibold capitalize transition cursor-pointer ${
                      (frame.backgroundFit ?? "cover") === fit
                        ? "bg-accent text-accent-ink"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    {fit === "cover" ? "Cover" : "Contain"}
                  </button>
                ))}
              </div>

              <SliderField
                label="Blur latar"
                value={frame.blur}
                min={0}
                max={60}
                step={1}
                onChange={(blur) => patch({ blur })}
                suffix="px"
              />
              <SliderField
                label={t("frame.dim")}
                value={Math.round(frame.backgroundDim * 100)}
                min={0}
                max={85}
                step={1}
                onChange={(value) => patch({ backgroundDim: value / 100 })}
                suffix="%"
              />
            </div>
          )}

          <SliderField
            label={t("frame.zoom")}
            value={Math.round(frame.zoom * 100)}
            min={100}
            max={250}
            step={1}
            onChange={(value) => patch({ zoom: value / 100 })}
            suffix="%"
          />

          <div className="grid grid-cols-2 gap-2">
            <SliderField
              label={t("frame.shiftX")}
              value={Math.round(frame.offsetX * 100)}
              min={-100}
              max={100}
              step={1}
              onChange={(value) => patch({ offsetX: value / 100 })}
              suffix="%"
            />
            <SliderField
              label={t("frame.shiftY")}
              value={Math.round(frame.offsetY * 100)}
              min={-100}
              max={100}
              step={1}
              onChange={(value) => patch({ offsetY: value / 100 })}
              suffix="%"
            />
          </div>

          <Divider />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-ink">Color filters & tone</span>
            <button
              type="button"
              onClick={() => patch({ color: DEFAULT_COLOR_GRADE })}
              className="text-[10px] font-medium text-muted transition hover:text-ink cursor-pointer"
            >
              Reset
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1">
            {COLOR_FILTER_PRESETS.map((preset) => {
              const active = color.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    patch({
                      color: {
                        ...color,
                        preset: preset.id,
                        ...preset.grade,
                      },
                    })
                  }
                  className={`focus-ring rounded-lg border px-1.5 py-1.5 text-[10.5px] font-semibold transition cursor-pointer ${
                    active
                      ? "border-accent bg-accent text-accent-ink"
                      : "border-line bg-paper/55 text-ink hover:border-line-strong"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-2.5 pt-0.5">
            <SliderField
              label="Brightness"
              value={color.brightness}
              min={-60}
              max={60}
              step={1}
              onChange={(brightness) => patchColor({ brightness, preset: "none" })}
            />
            <SliderField
              label="Contrast"
              value={color.contrast}
              min={-60}
              max={80}
              step={1}
              onChange={(contrast) => patchColor({ contrast, preset: "none" })}
            />
            <SliderField
              label="Saturation"
              value={color.saturation}
              min={-100}
              max={100}
              step={1}
              onChange={(saturation) => patchColor({ saturation, preset: "none" })}
            />
            <SliderField
              label="Warmth"
              value={color.temperature}
              min={-100}
              max={100}
              step={1}
              onChange={(temperature) => patchColor({ temperature, preset: "none" })}
            />
            <SliderField
              label="Fade"
              value={color.fade}
              min={0}
              max={100}
              step={1}
              onChange={(fade) => patchColor({ fade, preset: "none" })}
              suffix="%"
            />
          </div>

          <Divider />

          <div className="space-y-2.5">
            <span className="block text-[11px] font-semibold text-ink">Finishing effects</span>
            <SliderField
              label="Vignette"
              value={color.vignette}
              min={0}
              max={100}
              step={1}
              onChange={(vignette) => patchColor({ vignette })}
              suffix="%"
            />
            <SliderField
              label="Film grain"
              value={color.grain}
              min={0}
              max={100}
              step={1}
              onChange={(grain) => patchColor({ grain })}
              suffix="%"
            />
          </div>

          <p className="text-[10.5px] leading-relaxed text-muted">{t("frame.note")}</p>
        </fieldset>
      )}
    </Panel>
  );
}

