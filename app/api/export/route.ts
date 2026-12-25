import { NextResponse } from "next/server";
import { FREE_BITRATE_MBPS, FREE_MAX_SIDE } from "@/lib/server/config";
import { createExportJob } from "@/lib/server/export-job";
import { verifyFirebaseCaller } from "@/lib/server/firebase-rest";
import { attachGuestCookie, getOrCreateGuestSession } from "@/lib/server/guest-session";
import type { ExportClip, SfxExportClip } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function clampFreeSize(width: number, height: number) {
  const safeWidth = Math.max(2, Math.round(width));
  const safeHeight = Math.max(2, Math.round(height));
  const scale = Math.min(1, FREE_MAX_SIDE / Math.min(safeWidth, safeHeight));
  return {
    width: Math.max(2, Math.round((safeWidth * scale) / 2) * 2),
    height: Math.max(2, Math.round((safeHeight * scale) / 2) * 2),
  };
}

export async function POST(req: Request) {
  const { guestId, isNew } = getOrCreateGuestSession(req);
  const caller = await verifyFirebaseCaller(req);
  const plan = caller?.plan === "lifetime" ? "lifetime" : "free";
  const isPaid = plan === "lifetime";

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const rawClips = Array.isArray(body.clips) ? body.clips : [];
    const clips: ExportClip[] = rawClips.map((item) => {
      const clip = item as Record<string, unknown>;
      const rawVol = clip.volume === undefined ? 1 : Number(clip.volume);
      const rawSpeed = clip.speed === undefined ? 1 : Number(clip.speed);
      return {
        sourceId: String(clip.sourceId ?? ""),
        trimStart: Number(clip.trimStart ?? 0),
        duration: Number(clip.duration ?? 0),
        volume: Number.isFinite(rawVol) ? Math.max(0, Math.min(1, rawVol)) : 1,
        speed: Number.isFinite(rawSpeed) ? Math.max(0.5, Math.min(2, rawSpeed)) : 1,
      };
    });

    const transitions = Array.isArray(body.transitions)
      ? body.transitions.map((value) => Number(value ?? 0))
      : [];

    const requestedWidth = Number(body.width ?? 0);
    const requestedHeight = Number(body.height ?? 0);
    const size = isPaid
      ? { width: requestedWidth, height: requestedHeight }
      : clampFreeSize(requestedWidth, requestedHeight);

    const rawSfx = Array.isArray(body.sfxClips) ? body.sfxClips : [];
    const sfxClips: SfxExportClip[] = rawSfx.slice(0, 24).map((item) => {
      const s = item as Record<string, unknown>;
      const rawVol = s.volume === undefined ? 1 : Number(s.volume);
      return {
        sourceId: String(s.sourceId ?? ""),
        start: Math.max(0, Number(s.start) || 0),
        trimStart: Math.max(0, Number(s.trimStart) || 0),
        duration: Math.max(0.05, Number(s.duration) || 0.05),
        volume: Number.isFinite(rawVol) ? Math.max(0, Math.min(1.5, rawVol)) : 1,
        fadeIn: Math.max(0, Math.min(10, Number(s.fadeIn) || 0)),
        fadeOut: Math.max(0, Math.min(10, Number(s.fadeOut) || 0)),
      };
    });

    const job = await createExportJob({
      clips,
      transitions,
      musicId: body.musicId ? String(body.musicId) : null,
      sfxClips,
      fps: Number(body.fps ?? 30),
      width: size.width,
      height: size.height,
      watermark: !isPaid,
      ownerId: guestId,
      sourceVolume: Number(body.sourceVolume ?? 1),
      musicVolume: Number(body.musicVolume ?? 0),
      musicOffset: Number(body.musicOffset ?? 0),
      musicFadeIn: Number(body.musicFadeIn ?? 0),
      musicFadeOut: Number(body.musicFadeOut ?? 0),
      bitrateMbps: isPaid ? Number(body.bitrateMbps ?? 7) : FREE_BITRATE_MBPS,
      fileName: typeof body.fileName === "string" ? body.fileName : undefined,
    });
    const response = NextResponse.json({
      ...job,
      plan,
      width: size.width,
      height: size.height,
      watermark: !isPaid,
    });
    return attachGuestCookie(response, req, guestId, isNew);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memulai export.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
