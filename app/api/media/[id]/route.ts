import { promises as fs } from "node:fs";
import { NextResponse } from "next/server";
import { fileResponse } from "@/lib/server/file-response";
import { readGuestId } from "@/lib/server/guest-session";
import { assetFilePath, mimeForExt, readAsset } from "@/lib/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function HEAD(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guestId = readGuestId(req);
  if (!guestId) {
    return new NextResponse(null, { status: 404 });
  }
  const { id } = await ctx.params;
  const meta = await readAsset(id);
  if (!meta || meta.ownerId !== guestId) {
    return new NextResponse(null, { status: 404 });
  }
  const filePath = await assetFilePath(meta);
  const stat = await fs.stat(filePath).catch(() => null);
  if (!stat?.isFile()) {
    return new NextResponse(null, { status: 404 });
  }
  return new NextResponse(null, {
    status: 200,
    headers: {
      "Content-Type": mimeForExt(meta.ext),
      "Content-Length": String(stat.size),
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guestId = readGuestId(req);
  if (!guestId) {
    return NextResponse.json({ error: "Media tidak ditemukan." }, { status: 404 });
  }
  const { id } = await ctx.params;
  const meta = await readAsset(id);
  if (!meta || meta.ownerId !== guestId) {
    return NextResponse.json({ error: "Media tidak ditemukan." }, { status: 404 });
  }

  return fileResponse(req, await assetFilePath(meta), mimeForExt(meta.ext));
}
