import { NextResponse } from "next/server";
import { getExportOwner, startEncoding } from "@/lib/server/export-job";
import { readGuestId } from "@/lib/server/guest-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guestId = readGuestId(req);
  if (!guestId || (await getExportOwner(id)) !== guestId) {
    return NextResponse.json({ error: "Export tidak ditemukan." }, { status: 404 });
  }
  try {
    await startEncoding(id);
    return NextResponse.json({ ok: true }, { status: 202 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memulai encoding.";
    return NextResponse.json({ error: message }, { status: 409 });
  }
}
