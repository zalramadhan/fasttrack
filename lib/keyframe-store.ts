"use client";

import { useEffect, useState } from "react";
import { clampBezier, type BezierCurve, type KeyframeEasing, type PropertyEasingMap, type TransformPropKey } from "./types";

export type FavoriteEasingCurve = {
  id: string;
  name: string;
  bezier: BezierCurve;
  createdAt: number;
};

export type ClipboardKeyframeItem = {
  /** Offset in seconds relative to the earliest copied keyframe. */
  offset: number;
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  easing?: KeyframeEasing;
  bezier?: BezierCurve;
  props?: TransformPropKey[];
  propEasing?: PropertyEasingMap;
};

const FAV_STORAGE_KEY = "fasttrack.favoriteEasingCurves.v1";
const CLIPBOARD_STORAGE_KEY = "fasttrack.keyframeClipboard.v1";

type Listener = () => void;
const favListeners = new Set<Listener>();
const clipListeners = new Set<Listener>();

let memoryFavs: FavoriteEasingCurve[] | null = null;
let memoryClipboard: ClipboardKeyframeItem[] | null = null;

function notify(set: Set<Listener>) {
  set.forEach((fn) => fn());
}

function safeReadJson<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // quota or disabled storage
  }
}

export function getFavoriteCurves(): FavoriteEasingCurve[] {
  if (memoryFavs !== null) return memoryFavs;
  const loaded = safeReadJson<FavoriteEasingCurve[]>(FAV_STORAGE_KEY);
  memoryFavs = Array.isArray(loaded)
    ? loaded.filter(
        (item) =>
          item &&
          typeof item.id === "string" &&
          typeof item.name === "string" &&
          Array.isArray(item.bezier) &&
          item.bezier.length === 4,
      )
    : [];
  return memoryFavs;
}

export function saveFavoriteCurve(name: string, bezier: BezierCurve): FavoriteEasingCurve {
  const cleanName = name.trim().slice(0, 28) || "Custom Curve";
  const nextItem: FavoriteEasingCurve = {
    id: `fav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    bezier: clampBezier(bezier),
    createdAt: Date.now(),
  };
  const next = [nextItem, ...getFavoriteCurves()].slice(0, 24);
  memoryFavs = next;
  safeWriteJson(FAV_STORAGE_KEY, next);
  notify(favListeners);
  return nextItem;
}

export function deleteFavoriteCurve(id: string) {
  const next = getFavoriteCurves().filter((item) => item.id !== id);
  memoryFavs = next;
  safeWriteJson(FAV_STORAGE_KEY, next);
  notify(favListeners);
}

export function useFavoriteCurves() {
  const [curves, setCurves] = useState<FavoriteEasingCurve[]>(() => getFavoriteCurves());
  useEffect(() => {
    setCurves(getFavoriteCurves());
    const handler = () => setCurves(getFavoriteCurves());
    favListeners.add(handler);
    return () => {
      favListeners.delete(handler);
    };
  }, []);
  return {
    favorites: curves,
    saveFavorite: saveFavoriteCurve,
    deleteFavorite: deleteFavoriteCurve,
  };
}

export function getKeyframeClipboard(): ClipboardKeyframeItem[] {
  if (memoryClipboard !== null) return memoryClipboard;
  const loaded = safeReadJson<ClipboardKeyframeItem[]>(CLIPBOARD_STORAGE_KEY);
  memoryClipboard = Array.isArray(loaded)
    ? loaded.filter((item) => item && Number.isFinite(item.offset))
    : [];
  return memoryClipboard;
}

export function copyKeyframesToClipboard(
  items: Array<{
    time: number;
    x?: number;
    y?: number;
    scale?: number;
    rotation?: number;
    opacity?: number;
    easing?: KeyframeEasing;
    bezier?: BezierCurve;
    props?: TransformPropKey[];
    propEasing?: PropertyEasingMap;
  }>,
): number {
  if (!items.length) return 0;
  const sorted = [...items].sort((a, b) => a.time - b.time);
  const baseTime = sorted[0].time;
  const normalized: ClipboardKeyframeItem[] = sorted.map((item) => ({
    offset: Math.round((item.time - baseTime) * 1000) / 1000,
    x: item.x,
    y: item.y,
    scale: item.scale,
    rotation: item.rotation,
    opacity: item.opacity,
    easing: item.easing,
    bezier: item.bezier ? ([...item.bezier] as BezierCurve) : undefined,
    props: item.props ? [...item.props] : undefined,
    propEasing: item.propEasing ? { ...item.propEasing } : undefined,
  }));
  memoryClipboard = normalized;
  safeWriteJson(CLIPBOARD_STORAGE_KEY, normalized);
  notify(clipListeners);
  return normalized.length;
}

export function useKeyframeClipboard() {
  const [items, setItems] = useState<ClipboardKeyframeItem[]>(() => getKeyframeClipboard());
  useEffect(() => {
    setItems(getKeyframeClipboard());
    const handler = () => setItems(getKeyframeClipboard());
    clipListeners.add(handler);
    return () => {
      clipListeners.delete(handler);
    };
  }, []);
  return {
    clipboard: items,
    hasClipboard: items.length > 0,
    copyKeyframes: copyKeyframesToClipboard,
  };
}
