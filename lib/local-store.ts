import type { SavedPreset, SavedProject, SfxBookmark } from "./types";

const PROJECT_KEY = "fasttrack.localProject.v1";
const PRESETS_KEY = "fasttrack.localSavedPresets.v1";
const SFX_BOOKMARKS_KEY = "fasttrack.localSfxBookmarks.v1";

export const VALIDATION_LIMITS = {
  maxPresetNameLength: 60,
  maxSfxLabelLength: 48,
  maxPresets: 100,
  maxBookmarks: 100,
  MAX_TRACKS: 16,
  MAX_EXTRA_VIDEO_CLIPS: 24,
};

function canUseStorage() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function readLocalProject(): { project: SavedProject; updatedAt: number } | null {
  if (!canUseStorage()) return null;
  try {
    const raw = window.localStorage.getItem(PROJECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { project?: SavedProject; updatedAt?: number };
    if (!parsed?.project) return null;
    return {
      project: parsed.project,
      updatedAt: Number.isFinite(parsed.updatedAt) ? Number(parsed.updatedAt) : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveLocalProject(project: SavedProject): number {
  const updatedAt = Date.now();
  if (!canUseStorage()) return updatedAt;
  try {
    // Strip transient blob: URLs only if needed? Keep them so in-tab reload won't crash;
    // Editor already skips missing/broken URLs cleanly.
    window.localStorage.setItem(PROJECT_KEY, JSON.stringify({ project, updatedAt }));
  } catch {
    // localStorage quota exceeded or unavailable; ignore gracefully.
  }
  return updatedAt;
}

export function readLocalSavedPresets(): SavedPreset[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedPreset[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeLocalSavedPresets(presets: SavedPreset[]): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(
      PRESETS_KEY,
      JSON.stringify(presets.slice(0, VALIDATION_LIMITS.maxPresets)),
    );
  } catch {
    // ignore storage errors
  }
}

export function readLocalSfxBookmarks(): SfxBookmark[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(SFX_BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SfxBookmark[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeLocalSfxBookmarks(bookmarks: SfxBookmark[]): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(
      SFX_BOOKMARKS_KEY,
      JSON.stringify(bookmarks.slice(0, VALIDATION_LIMITS.maxBookmarks)),
    );
  } catch {
    // ignore storage errors
  }
}
