import { NextResponse } from "next/server";
import { verifyFirebaseCaller } from "@/lib/server/firebase-rest";
import { storageUsage } from "@/lib/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const caller = await verifyFirebaseCaller(req);
  if (!caller || caller.role !== "admin") {
    return NextResponse.json({ error: "Akses admin diperlukan." }, { status: 403 });
  }
  const storage = await storageUsage();
  return NextResponse.json({ storage }, { headers: { "Cache-Control": "no-store" } });
}
