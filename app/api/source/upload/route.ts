import { createWriteStream, promises as fs } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { NextResponse } from "next/server";
import { verifyFirebaseCaller } from "@/lib/server/firebase-rest";
import { attachGuestCookie, getOrCreateGuestSession } from "@/lib/server/guest-session";
import { consumeRateLimit } from "@/lib/server/memory-rate-limit";
import { startPreview } from "@/lib/server/preview";
import {
  UPLOAD_IP_LIMIT,
  UPLOAD_USER_LIMIT,
  UPLOAD_WINDOW_MS,
  clientIp,
  tooManyRequests,
} from "@/lib/server/rate-limit";
import {
  AUDIO_TYPES,
  IMAGE_TYPES,
  UPLOADS_DIR,
  VIDEO_TYPES,
  assetDir,
  cleanupOld,
  ensureDir,
  userUploadBytes,
  userUploadQuota,
  writeJson,
  type AssetMeta,
} from "@/lib/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_VIDEO = 400 * 1024 * 1024;
const MAX_AUDIO = 40 * 1024 * 1024;
const MAX_IMAGE = 25 * 1024 * 1024;

export async function POST(req: Request) {
  const { guestId, isNew } = getOrCreateGuestSession(req);
  const caller = await verifyFirebaseCaller(req);
  const plan = caller?.plan === "lifetime" ? "lifetime" : "free";

  const retryAfter = Math.max(
    await consumeRateLimit(`upload:guest:${guestId}`, UPLOAD_USER_LIMIT, UPLOAD_WINDOW_MS),
    await consumeRateLimit(`upload:ip:${clientIp(req)}`, UPLOAD_IP_LIMIT, UPLOAD_WINDOW_MS),
  );
  if (retryAfter) return tooManyRequests(retryAfter);

  try {
    const form = await req.formData();
    const file = form.get("file");
    const kind = form.get("kind");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "File tidak ditemukan." }, { status: 400 });
    }
    if (kind !== "video" && kind !== "audio" && kind !== "image") {
      return NextResponse.json({ error: "Jenis file tidak valid." }, { status: 400 });
    }

    const typeMap = kind === "video" ? VIDEO_TYPES : kind === "image" ? IMAGE_TYPES : AUDIO_TYPES;
    let ext = typeMap[file.type];
    if (!ext) {
      const fromName = path.extname(file.name).slice(1).toLowerCase();
      if (fromName === "jpeg" && kind === "image") {
        ext = "jpg";
      } else if (typeMap[Object.keys(typeMap).find((key) => key.endsWith(`/${fromName}`)) ?? ""]) {
        ext = fromName;
      }
    }
    if (!ext) {
      return NextResponse.json(
        {
          error:
            kind === "video"
              ? "Format video tidak didukung. Pakai MP4, MOV, WEBM, M4V, atau MKV."
              : kind === "image"
                ? "Format gambar tidak didukung. Pakai PNG, JPG, WEBP, GIF, atau SVG."
                : "Format audio tidak didukung. Pakai MP3, WAV, M4A, AAC, OGG, atau FLAC.",
        },
        { status: 415 },
      );
    }

    const limit = kind === "video" ? MAX_VIDEO : kind === "image" ? MAX_IMAGE : MAX_AUDIO;
    if (file.size > limit) {
      return NextResponse.json(
        { error: `Ukuran file maksimal ${Math.round(limit / 1024 / 1024)} MB.` },
        { status: 413 },
      );
    }

    await cleanupOld(UPLOADS_DIR);
    const used = await userUploadBytes(guestId);
    if (used + file.size > userUploadQuota(plan)) {
      return NextResponse.json(
        { error: "Kuota media sementara tidak cukup. Hapus klip lama dulu." },
        { status: 413 },
      );
    }

    const id = crypto.randomUUID();
    const dir = assetDir(id);
    await ensureDir(dir);

    const target = path.join(dir, `file.${ext}`);
    try {
      const stream = Readable.fromWeb(file.stream() as Parameters<typeof Readable.fromWeb>[0]);
      await pipeline(stream, createWriteStream(target));
    } catch (writeErr) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      throw writeErr;
    }

    const meta: AssetMeta = {
      id,
      kind,
      name: file.name || `file.${ext}`,
      mime:
        file.type ||
        (kind === "video" ? "video/mp4" : kind === "image" ? "image/png" : "audio/mpeg"),
      ext,
      size: file.size,
      createdAt: Date.now(),
      ownerId: guestId,
    };
    await writeJson(path.join(dir, "meta.json"), meta);

    void cleanupOld(UPLOADS_DIR);
    if (kind === "video" && file.size > 20 * 1024 * 1024) {
      startPreview(meta, "half");
    }

    const response = NextResponse.json({
      asset: {
        id,
        url: `/api/media/${id}`,
        name: meta.name,
        kind: meta.kind,
      },
    });
    return attachGuestCookie(response, req, guestId, isNew);
  } catch (error) {
    console.error("[upload]", error);
    return NextResponse.json({ error: "Gagal menyimpan file." }, { status: 500 });
  }
}
