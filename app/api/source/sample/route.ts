import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { attachGuestCookie, getOrCreateGuestSession } from "@/lib/server/guest-session";
import { consumeRateLimit } from "@/lib/server/memory-rate-limit";
import { clientIp, tooManyRequests } from "@/lib/server/rate-limit";
import {
  TMP_ROOT,
  UPLOADS_DIR,
  assetDir,
  cleanupOld,
  ensureDir,
  writeJson,
  type AssetMeta,
} from "@/lib/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SAMPLE_CACHE_DIR = path.join(TMP_ROOT, "samples");

type SampleSpec = {
  file: string;
  name: string;
  videoFilter: string;
  freq: number;
};

const SAMPLES: SampleSpec[] = [
  {
    file: "sample-clip-1.mp4",
    name: "sample-studio-teal.mp4",
    videoFilter:
      "nullsrc=size=360x640:rate=30:duration=5,geq=r='24+30*sin(Y/120+T*0.9)+18*cos(X/90-T*0.5)':g='78+45*sin(Y/140-T*0.7)+25*cos(X/100+T*0.6)':b='102+52*cos(Y/130+T*0.8)+22*sin(X/110-T*0.4)',scale=720:1280,format=yuv420p",
    freq: 220,
  },
  {
    file: "sample-clip-2.mp4",
    name: "sample-sunset-amber.mp4",
    videoFilter:
      "nullsrc=size=360x640:rate=30:duration=5,geq=r='155+50*sin(Y/130+T*0.8)+22*cos(X/95-T*0.5)':g='84+38*cos(Y/125-T*0.6)+18*sin(X/105+T*0.5)':b='56+28*sin(Y/145+T*0.7)+18*cos(X/115-T*0.4)',scale=720:1280,format=yuv420p",
    freq: 277.18,
  },
];

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.slice(-400) || `ffmpeg exited ${code}`));
    });
  });
}

async function ensureSampleFile(spec: SampleSpec): Promise<string> {
  await ensureDir(SAMPLE_CACHE_DIR);
  const target = path.join(SAMPLE_CACHE_DIR, spec.file);
  const stat = await fs.stat(target).catch(() => null);
  if (stat?.isFile() && stat.size > 1024) return target;

  const tempTarget = `${target}.${process.pid}.${Date.now()}.tmp.mp4`;
  try {
    await runFfmpeg([
      "-y",
      "-f",
      "lavfi",
      "-i",
      spec.videoFilter,
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=${spec.freq}:duration=5,volume=0.05,afade=t=in:st=0:d=0.4,afade=t=out:st=4.4:d=0.6`,
      "-shortest",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "25",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      "-c:a",
      "aac",
      "-b:a",
      "96k",
      tempTarget,
    ]);
    await fs.rename(tempTarget, target);
    return target;
  } catch (err) {
    await fs.rm(tempTarget, { force: true }).catch(() => {});
    throw err;
  }
}

export async function POST(req: Request) {
  const { guestId, isNew } = getOrCreateGuestSession(req);
  const retryAfter = Math.max(
    await consumeRateLimit(`sample:guest:${guestId}`, 15, 60_000),
    await consumeRateLimit(`sample:ip:${clientIp(req)}`, 30, 60_000),
  );
  if (retryAfter) return tooManyRequests(retryAfter);

  try {
    await cleanupOld(UPLOADS_DIR);
    const assets: Array<{ id: string; url: string; name: string; kind: "video" }> = [];

    for (const spec of SAMPLES) {
      const sourceFile = await ensureSampleFile(spec);
      const stat = await fs.stat(sourceFile);
      const id = crypto.randomUUID();
      const dir = assetDir(id);
      await ensureDir(dir);
      await fs.copyFile(sourceFile, path.join(dir, "file.mp4"));

      const meta: AssetMeta = {
        id,
        kind: "video",
        name: spec.name,
        mime: "video/mp4",
        ext: "mp4",
        size: stat.size,
        createdAt: Date.now(),
        ownerId: guestId,
      };
      await writeJson(path.join(dir, "meta.json"), meta);
      assets.push({
        id,
        url: `/api/media/${id}`,
        name: meta.name,
        kind: "video",
      });
    }

    const response = NextResponse.json({ assets });
    return attachGuestCookie(response, req, guestId, isNew);
  } catch (error) {
    console.error("[sample]", error);
    return NextResponse.json(
      { error: "Gagal menyiapkan video contoh." },
      { status: 500 },
    );
  }
}
