import type {
  AdjustmentKeyframe,
  AdjustmentLayer,
  KeyframeEasing,
  TextKeyframe,
  TransformKeyframe,
} from "./types";
import {
  sampleAdjustmentKeyframes,
  sortAdjustmentKeyframes,
} from "./types";

export type MotionPresetCategory = "all" | "essential" | "cinematic" | "impact";
export type MotionPresetSpan = "full" | "in" | "out";

export type MotionPresetStop = {
  /** Normalized progress 0..1 across the chosen span. */
  ratio: number;
  /** Normalized X offset relative to layer base center (-0.5..0.5). */
  dx?: number;
  /** Normalized Y offset relative to layer base center (-0.5..0.5). */
  dy?: number;
  /** Multiplier on base scale (e.g. 1.0 = original size, 1.25 = +25%). */
  scaleMul?: number;
  /** Degrees added to base rotation. */
  dRot?: number;
  /** Multiplier on base opacity (0..1). */
  opacityMul?: number;
  easing?: KeyframeEasing;
};

export type MotionPreset = {
  id: string;
  label: string;
  category: Exclude<MotionPresetCategory, "all">;
  description: string;
  defaultSpan: MotionPresetSpan;
  stops: MotionPresetStop[];
};

export const MOTION_PRESETS: MotionPreset[] = [
  // Essential
  {
    id: "zoom-in",
    label: "Zoom In",
    category: "essential",
    description: "Slow push toward center frame",
    defaultSpan: "full",
    stops: [
      { ratio: 0, scaleMul: 1, easing: "linear" },
      { ratio: 1, scaleMul: 1.22, easing: "cubic" },
    ],
  },
  {
    id: "zoom-out",
    label: "Zoom Out",
    category: "essential",
    description: "Pull back from close-up",
    defaultSpan: "full",
    stops: [
      { ratio: 0, scaleMul: 1.24, easing: "linear" },
      { ratio: 1, scaleMul: 1, easing: "cubic" },
    ],
  },
  {
    id: "pan-left",
    label: "Pan Left",
    category: "essential",
    description: "Steady lateral glide left",
    defaultSpan: "full",
    stops: [
      { ratio: 0, dx: 0.08, scaleMul: 1.16, easing: "linear" },
      { ratio: 1, dx: -0.08, scaleMul: 1.16, easing: "sine" },
    ],
  },
  {
    id: "pan-right",
    label: "Pan Right",
    category: "essential",
    description: "Steady lateral glide right",
    defaultSpan: "full",
    stops: [
      { ratio: 0, dx: -0.08, scaleMul: 1.16, easing: "linear" },
      { ratio: 1, dx: 0.08, scaleMul: 1.16, easing: "sine" },
    ],
  },
  {
    id: "pan-up",
    label: "Tilt Up",
    category: "essential",
    description: "Smooth vertical rise",
    defaultSpan: "full",
    stops: [
      { ratio: 0, dy: 0.08, scaleMul: 1.16, easing: "linear" },
      { ratio: 1, dy: -0.08, scaleMul: 1.16, easing: "sine" },
    ],
  },
  {
    id: "pan-down",
    label: "Tilt Down",
    category: "essential",
    description: "Smooth vertical drop",
    defaultSpan: "full",
    stops: [
      { ratio: 0, dy: -0.08, scaleMul: 1.16, easing: "linear" },
      { ratio: 1, dy: 0.08, scaleMul: 1.16, easing: "sine" },
    ],
  },
  {
    id: "slide-in-left",
    label: "Slide Left",
    category: "essential",
    description: "Crisp slide in from right",
    defaultSpan: "in",
    stops: [
      { ratio: 0, dx: 0.28, opacityMul: 0, easing: "linear" },
      { ratio: 1, dx: 0, opacityMul: 1, easing: "expo-out" },
    ],
  },
  {
    id: "slide-in-right",
    label: "Slide Right",
    category: "essential",
    description: "Crisp slide in from left",
    defaultSpan: "in",
    stops: [
      { ratio: 0, dx: -0.28, opacityMul: 0, easing: "linear" },
      { ratio: 1, dx: 0, opacityMul: 1, easing: "expo-out" },
    ],
  },
  {
    id: "slide-up",
    label: "Rise In",
    category: "essential",
    description: "Lift smoothly into place",
    defaultSpan: "in",
    stops: [
      { ratio: 0, dy: 0.16, opacityMul: 0, easing: "linear" },
      { ratio: 1, dy: 0, opacityMul: 1, easing: "expo-out" },
    ],
  },
  {
    id: "pop-in",
    label: "Pop In",
    category: "impact",
    description: "Snappy overshoot scale entrance",
    defaultSpan: "in",
    stops: [
      { ratio: 0, scaleMul: 0.65, opacityMul: 0, easing: "linear" },
      { ratio: 0.72, scaleMul: 1.08, opacityMul: 1, easing: "back-out" },
      { ratio: 1, scaleMul: 1, opacityMul: 1, easing: "ease-out" },
    ],
  },
  {
    id: "spin-in",
    label: "Spin In",
    category: "impact",
    description: "Energetic rotating zoom reveal",
    defaultSpan: "in",
    stops: [
      { ratio: 0, scaleMul: 0.5, dRot: -28, opacityMul: 0, easing: "linear" },
      { ratio: 1, scaleMul: 1, dRot: 0, opacityMul: 1, easing: "expo-out" },
    ],
  },
  {
    id: "bounce-in",
    label: "Bounce In",
    category: "impact",
    description: "Playful springy drop bounce",
    defaultSpan: "in",
    stops: [
      { ratio: 0, dy: -0.18, scaleMul: 0.9, opacityMul: 0, easing: "linear" },
      { ratio: 1, dy: 0, scaleMul: 1, opacityMul: 1, easing: "bounce" },
    ],
  },

  // Full Cinematic Pack
  {
    id: "dolly-push",
    label: "Dolly Push",
    category: "cinematic",
    description: "Accelerated dramatic camera push",
    defaultSpan: "full",
    stops: [
      { ratio: 0, scaleMul: 1, dy: 0.02, easing: "linear" },
      { ratio: 0.65, scaleMul: 1.12, dy: 0, easing: "cubic" },
      { ratio: 1, scaleMul: 1.38, dy: -0.02, easing: "expo-out" },
    ],
  },
  {
    id: "gentle-drift",
    label: "Gentle Drift",
    category: "cinematic",
    description: "Subtle floating handheld drift",
    defaultSpan: "full",
    stops: [
      { ratio: 0, dx: -0.02, dy: 0.015, scaleMul: 1.08, dRot: -0.8, easing: "linear" },
      { ratio: 0.5, dx: 0.025, dy: -0.015, scaleMul: 1.12, dRot: 0.9, easing: "sine" },
      { ratio: 1, dx: -0.01, dy: 0.01, scaleMul: 1.09, dRot: -0.4, easing: "sine" },
    ],
  },
  {
    id: "whip-pan",
    label: "Whip Pan",
    category: "impact",
    description: "Fast snap pan with slight tilt",
    defaultSpan: "in",
    stops: [
      { ratio: 0, dx: -0.34, scaleMul: 1.24, dRot: -6, easing: "linear" },
      { ratio: 0.65, dx: 0.03, scaleMul: 1.1, dRot: 1.5, easing: "expo-out" },
      { ratio: 1, dx: 0, scaleMul: 1, dRot: 0, easing: "spring" },
    ],
  },
  {
    id: "ken-burns-diag",
    label: "Ken Burns",
    category: "cinematic",
    description: "Diagonal documentary zoom & pan",
    defaultSpan: "full",
    stops: [
      { ratio: 0, dx: -0.05, dy: 0.04, scaleMul: 1.08, easing: "linear" },
      { ratio: 1, dx: 0.05, dy: -0.04, scaleMul: 1.26, easing: "sine" },
    ],
  },
  {
    id: "dramatic-focus",
    label: "Dramatic Punch",
    category: "cinematic",
    description: "Hold then snap-zoom emphasis",
    defaultSpan: "full",
    stops: [
      { ratio: 0, scaleMul: 1, easing: "linear" },
      { ratio: 0.35, scaleMul: 1.03, easing: "sine" },
      { ratio: 0.55, scaleMul: 1.24, easing: "back-out" },
      { ratio: 1, scaleMul: 1.28, easing: "ease-out" },
    ],
  },
  {
    id: "pulse",
    label: "Pulse",
    category: "impact",
    description: "Rhythmic breathing beat zoom",
    defaultSpan: "full",
    stops: [
      { ratio: 0, scaleMul: 1, easing: "linear" },
      { ratio: 0.25, scaleMul: 1.1, easing: "ease-out" },
      { ratio: 0.5, scaleMul: 1.0, easing: "ease-in-out" },
      { ratio: 0.75, scaleMul: 1.1, easing: "ease-out" },
      { ratio: 1, scaleMul: 1, easing: "ease-in-out" },
    ],
  },
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function computeSpanBounds(
  start: number,
  end: number,
  span: MotionPresetSpan,
): { from: number; to: number } {
  const dur = Math.max(0.15, end - start);
  if (span === "in") {
    const seg = Math.min(dur, Math.max(0.35, Math.min(1.1, dur * 0.45)));
    return { from: start, to: start + seg };
  }
  if (span === "out") {
    const seg = Math.min(dur, Math.max(0.35, Math.min(1.1, dur * 0.45)));
    return { from: Math.max(start, end - seg), to: end };
  }
  return { from: start, to: end };
}

/** Generate Text/Image/Clip keyframes from a MotionPreset scaled to [start, end]. */
export function buildMotionKeyframes(
  preset: MotionPreset,
  base: { x: number; y: number; scale: number; rotation: number; opacity: number },
  start: number,
  end: number,
  span: MotionPresetSpan,
  makeId: () => string,
): (TextKeyframe & TransformKeyframe)[] {
  const safeStart = Number.isFinite(start) ? start : 0;
  const safeEnd = Number.isFinite(end) ? Math.max(safeStart + 0.15, end) : safeStart + 1;
  const { from, to } = computeSpanBounds(safeStart, safeEnd, span);
  const length = Math.max(0.1, to - from);
  const safeBase = {
    x: Number.isFinite(base.x) ? base.x : 0.5,
    y: Number.isFinite(base.y) ? base.y : 0.5,
    scale: Number.isFinite(base.scale) && base.scale > 0 ? base.scale : 1,
    rotation: Number.isFinite(base.rotation) ? base.rotation : 0,
    opacity: Number.isFinite(base.opacity) ? Math.max(0, Math.min(1, base.opacity)) : 1,
  };
  const orderedStops = span === "out" ? [...preset.stops].reverse() : preset.stops;

  return orderedStops
    .map((stop, idx) => {
      const ratio = span === "out" ? 1 - stop.ratio : stop.ratio;
      const t = round2(from + Math.max(0, Math.min(1, ratio)) * length);
      const nextEasing =
        span === "out"
          ? orderedStops[idx]?.easing ?? "ease-in-out"
          : stop.easing ?? "ease-in-out";
      return {
        id: makeId(),
        time: t,
        x: round3(safeBase.x + (stop.dx ?? 0)),
        y: round3(safeBase.y + (stop.dy ?? 0)),
        scale: round3(Math.max(0.15, Math.min(4, safeBase.scale * (stop.scaleMul ?? 1)))),
        rotation: round2(safeBase.rotation + (stop.dRot ?? 0)),
        opacity: round3(Math.max(0, Math.min(1, safeBase.opacity * (stop.opacityMul ?? 1)))),
        easing: nextEasing,
      };
    })
    .sort((a, b) => a.time - b.time);
}

/** Apply a MotionPreset onto an AdjustmentLayer while preserving its color/blur/radialBlur settings. */
export function buildAdjustmentMotionKeyframes(
  preset: MotionPreset,
  layer: AdjustmentLayer,
  span: MotionPresetSpan,
  makeId: () => string,
): AdjustmentKeyframe[] {
  const { from, to } = computeSpanBounds(layer.start, layer.end, span);
  const length = Math.max(0.1, to - from);
  const orderedStops = span === "out" ? [...preset.stops].reverse() : preset.stops;

  const kfs: AdjustmentKeyframe[] = orderedStops.map((stop) => {
    const ratio = span === "out" ? 1 - stop.ratio : stop.ratio;
    const t = round2(from + Math.max(0, Math.min(1, ratio)) * length);
    const cur = sampleAdjustmentKeyframes(layer, t);
    return {
      id: makeId(),
      time: t,
      opacity: round3(Math.max(0, Math.min(1, layer.opacity * (stop.opacityMul ?? 1)))),
      blur: cur.blur,
      scale: round3(Math.max(0.3, Math.min(3, (layer.scale || 1) * (stop.scaleMul ?? 1)))),
      offsetX: round3(layer.offsetX + (stop.dx ?? 0)),
      offsetY: round3(layer.offsetY + (stop.dy ?? 0)),
      rotation: round2(layer.rotation + (stop.dRot ?? 0)),
      brightness: cur.color.brightness,
      contrast: cur.color.contrast,
      saturation: cur.color.saturation,
      temperature: cur.color.temperature,
      fade: cur.color.fade,
      vignette: cur.color.vignette,
      grain: cur.color.grain,
      radialBlurAmount: cur.radialBlurAmount,
      radialBlurCenterX: cur.radialBlurCenterX,
      radialBlurCenterY: cur.radialBlurCenterY,
      easing: stop.easing ?? "ease-in-out",
    };
  });
  return sortAdjustmentKeyframes(kfs);
}
