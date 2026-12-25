import { NextResponse } from "next/server";
import { getExportOwner, getExportStatus, removeExport } from "@/lib/server/export-job";
import { readGuestId } from "@/lib/server/guest-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guestId = readGuestId(req);
  if (!guestId || (await getExportOwner(id)) !== guestId) {
    return NextResponse.json({ error: "Export tidak ditemukan." }, { status: 404 });
  }
  const status = await getExportStatus(id);
  if (!status) {
    return NextResponse.json({ error: "Export tidak ditemukan." }, { status: 404 });
  }
  return NextResponse.json(status, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guestId = readGuestId(req);
  if (!guestId || (await getExportOwner(id)) !== guestId) {
    return NextResponse.json({ error: "Export tidak ditemukan." }, { status: 404 });
  }
  await removeExport(id);
  return NextResponse.json({ ok: true });
}
