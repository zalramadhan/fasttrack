import { promises as fs } from "node:fs";
import path from "node:path";

export const TMP_ROOT = path.join(process.cwd(), ".tmp");
export const UPLOADS_DIR = path.join(TMP_ROOT, "uploads");
export const EXPORTS_DIR = path.join(TMP_ROOT, "exports");

const GB = 1024 * 1024 * 1024;
export const UPLOAD_QUOTA_FREE = 2 * GB;
export const UPLOAD_QUOTA_LIFETIME = 10 * GB;

export function userUploadQuota(plan: "free" | "lifetime") {
  return plan === "lifetime" ? UPLOAD_QUOTA_LIFETIME : UPLOAD_QUOTA_FREE;
}

export type AssetMeta = {
  id: string;
  kind: "video" | "audio" | "image";
  name: string;
  mime: string;
  ext: string;
  size: number;
  createdAt: number;
  ownerId?: string;
};

export const VIDEO_TYPES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "video/x-m4v": "m4v",
  "video/x-matroska": "mkv",
};

export const AUDIO_TYPES: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
};

export const IMAGE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};

const MIME_BY_EXT: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  flac: "audio/flac",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
};

export function isSafeId(id: string) {
  return /^[A-Za-z0-9_-]{6,80}$/.test(id);
}

export function mimeForExt(ext: string) {
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

export async function ensureDir(dir: string) {
  await fs.mkdir(dir, { recursive: true });
}

export function assetDir(id: string) {
  return path.join(UPLOADS_DIR, id);
}

export async function readAsset(id: string): Promise<AssetMeta | null> {
  if (!isSafeId(id)) return null;
  try {
    const raw = await fs.readFile(path.join(assetDir(id), "meta.json"), "utf8");
    return JSON.parse(raw) as AssetMeta;
  } catch {
    return null;
  }
}

export async function assetFilePath(meta: AssetMeta) {
  return path.join(assetDir(meta.id), `file.${meta.ext}`);
}

export async function writeJson(file: string, value: unknown) {
  await fs.writeFile(file, JSON.stringify(value, null, 2));
}

export async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

async function directorySize(dir: string): Promise<{ bytes: number; files: number }> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    let bytes = 0;
    let files = 0;
    await Promise.all(
      entries.map(async (entry) => {
        const target = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          const nested = await directorySize(target);
          bytes += nested.bytes;
          files += nested.files;
        } else if (entry.isFile()) {
          const stat = await fs.stat(target).catch(() => null);
          if (stat) {
            bytes += stat.size;
            files += 1;
          }
        }
      }),
    );
    return { bytes, files };
  } catch {
    return { bytes: 0, files: 0 };
  }
}

export async function userUploadBytes(ownerId: string) {
  try {
    const entries = await fs.readdir(UPLOADS_DIR, { withFileTypes: true });
    let bytes = 0;
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const target = path.join(UPLOADS_DIR, entry.name);
      const meta = await readJson<AssetMeta>(path.join(target, "meta.json"));
      if (meta?.ownerId !== ownerId) continue;
      bytes += (await directorySize(target)).bytes;
    }
    return bytes;
  } catch {
    return 0;
  }
}

export async function storageUsage() {
  const [uploads, exports] = await Promise.all([
    directorySize(UPLOADS_DIR),
    directorySize(EXPORTS_DIR),
  ]);
  return {
    uploadsBytes: uploads.bytes,
    uploadsFiles: uploads.files,
    exportsBytes: exports.bytes,
    exportsFiles: exports.files,
    totalBytes: uploads.bytes + exports.bytes,
  };
}

/** Opportunistic cleanup so local .tmp does not grow unbounded. */
export async function cleanupOld(dir: string, maxAgeMs = 6 * 60 * 60 * 1000) {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const now = Date.now();
    await Promise.all(
      entries.map(async (entry) => {
        if (!entry.isDirectory()) return;
        const target = path.join(dir, entry.name);
        const stat = await fs.stat(target).catch(() => null);
        if (stat && now - stat.mtimeMs > maxAgeMs) {
          await fs.rm(target, { recursive: true, force: true }).catch(() => {});
        }
      }),
    );
  } catch {
    // ignore
  }
}
