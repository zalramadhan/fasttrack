import { uid } from "./format";
import type { MediaAsset } from "./types";

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB local browser safeguard

export async function uploadMedia(
  file: File,
  kind: "video" | "audio" | "image",
): Promise<MediaAsset> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Ukuran file terlalu besar untuk diproses di browser.");
  }

  const url = URL.createObjectURL(file);
  const id = uid("local");
  const base: MediaAsset = {
    id,
    url,
    name: file.name || `${kind}-${id}`,
    kind,
    duration: 0,
    width: 0,
    height: 0,
  };

  if (kind === "video") {
    try {
      const meta = await probeVideo(url);
      return {
        ...base,
        duration: Number.isFinite(meta.duration) ? meta.duration : 0,
        width: meta.width || 1080,
        height: meta.height || 1080,
      };
    } catch {
      return { ...base, duration: 0, width: 1080, height: 1080 };
    }
  }

  if (kind === "audio") {
    const duration = await probeAudio(url);
    return { ...base, duration: Number.isFinite(duration) ? duration : 0 };
  }

  try {
    const img = await probeImage(url);
    return { ...base, width: img.width, height: img.height, duration: 3 };
  } catch {
    return { ...base, width: 1080, height: 1080, duration: 3 };
  }
}

export async function importFromLink(_url: string): Promise<MediaAsset> {
  throw new Error(
    "Import dari link dinonaktifkan di versi Vercel (membutuhkan server downloader eksternal). Silakan upload file video, gambar, atau audio langsung dari perangkat.",
  );
}

export function probeVideo(
  url: string,
): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.src = url;
    video.onloadedmetadata = () => {
      resolve({
        duration: video.duration,
        width: video.videoWidth,
        height: video.videoHeight,
      });
      video.removeAttribute("src");
    };
    video.onerror = () => reject(new Error("Video tidak bisa dibaca browser."));
  });
}

export function probeAudio(url: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = document.createElement("audio");
    audio.preload = "metadata";
    audio.src = url;
    audio.onloadedmetadata = () => {
      resolve(Number.isFinite(audio.duration) ? audio.duration : 0);
      audio.removeAttribute("src");
    };
    audio.onerror = () => resolve(0);
  });
}

export function probeImage(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      resolve({
        width: img.naturalWidth || 1080,
        height: img.naturalHeight || 1080,
      });
    };
    img.onerror = () => reject(new Error("Gambar tidak bisa dibaca browser."));
    img.src = url;
  });
}
