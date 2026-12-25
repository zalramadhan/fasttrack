type Entry = {
  count: number;
  resetAt: number;
};

const globalStore = globalThis as typeof globalThis & {
  __fasttrackRateLimits?: Map<string, Entry>;
};

function store() {
  if (!globalStore.__fasttrackRateLimits) {
    globalStore.__fasttrackRateLimits = new Map<string, Entry>();
  }
  return globalStore.__fasttrackRateLimits;
}

export async function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<number> {
  const map = store();
  const now = Date.now();
  if (map.size > 2000) {
    for (const [k, entry] of map.entries()) {
      if (entry.resetAt <= now) map.delete(k);
    }
  }
  const existing = map.get(key);
  if (!existing || existing.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return 0;
  }
  existing.count += 1;
  if (existing.count <= limit) return 0;
  return Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
}
