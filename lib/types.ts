import {
  ANALYTIC_EASINGS,
  buildHandlePresetMap,
  EASING_FAMILIES,
  evaluateNamedEasing,
  formatEasingLabel,
  normalizeEasingName,
  shortEasingVariant,
  type CurveEasing,
} from "./easings";

export {
  ANALYTIC_EASINGS,
  EASING_FAMILIES,
  formatEasingLabel,
  normalizeEasingName,
  shortEasingVariant,
};

export type AspectRatio = "1:1" | "4:5" | "9:16" | "16:9";

export type UserPlan = "free" | "lifetime";
export type UserRole = "user" | "admin";

export type PublicUser = {
  id: string;
  email: string;
  name: string;
  whatsapp: string;
  role: UserRole;
  plan: UserPlan;
  status: "active" | "suspended";
  createdAt: number;
  activatedAt: number | null;
  emailVerifiedAt: number | null;
};

export type OrderStatus = "pending" | "paid" | "cancelled";

export type EditorStep = "trim" | "text" | "export";

export type PreviewQuality = "full" | "half" | "quarter";

export type SavedProject = {
  version: 1;
  clips: Clip[];
  music: MediaAsset | null;
  videoFrame: VideoFrame;
  ratio: AspectRatio;
  layers: TextLayer[];
  selectedId: string | null;
  time: number;
  resolution: 360 | 720 | 1080;
  quality: "standard" | "high" | "ultra";
  step: EditorStep;
  sourceVolume: number;
  muted: boolean;
  musicVolume: number;
  musicOffset: number;
  musicFadeIn?: number;
  musicFadeOut?: number;
  previewQuality?: PreviewQuality;
  overlays?: ImageOverlay[];
  sfxClips?: SfxClip[];
  sfxVolume?: number;
  sfxMuted?: boolean;
  adjustmentLayers?: AdjustmentLayer[];
  nestedSequences?: Record<string, NestedSequence>;
  /** Ordered bottom-to-top stack of video, overlay, and text tracks for free layering. */
  tracks?: TrackDescriptor[];
  /** Additional video clips placed freely on stacked video tracks (V2, V3, ...). */
  extraVideoClips?: FreeVideoClip[];
  /** Imported media library assets decoupled from timeline clips. */
  mediaBin?: MediaAsset[];
  fps?: 30 | 60;
  exportName?: string;
};

export type UserOrder = {
  id: string;
  code: string;
  amount: number;
  status: OrderStatus;
  note: string;
  createdAt: number;
  confirmedAt: number | null;
  whatsappUrl: string | null;
};

export type VideoBackground = "crop" | "blur" | "solid" | "image";

export type ColorFilterId =
  | "none"
  | "vivid"
  | "warm"
  | "cool"
  | "cinematic"
  | "bw"
  | "vintage"
  | "matte"
  | "crisp";

export type ColorGrade = {
  preset: ColorFilterId;
  brightness: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
  temperature: number; // -100..100 (cool..warm)
  fade: number; // 0..100
  vignette: number; // 0..100
  grain: number; // 0..100
};

export const DEFAULT_COLOR_GRADE: ColorGrade = {
  preset: "none",
  brightness: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  fade: 0,
  vignette: 0,
  grain: 0,
};

export const COLOR_FILTER_PRESETS: {
  id: ColorFilterId;
  label: string;
  grade: Omit<ColorGrade, "preset" | "vignette" | "grain">;
}[] = [
  { id: "none", label: "Original", grade: { brightness: 0, contrast: 0, saturation: 0, temperature: 0, fade: 0 } },
  { id: "vivid", label: "Vivid", grade: { brightness: 6, contrast: 18, saturation: 36, temperature: 6, fade: 0 } },
  { id: "warm", label: "Warm", grade: { brightness: 5, contrast: 8, saturation: 18, temperature: 42, fade: 4 } },
  { id: "cool", label: "Cool", grade: { brightness: 2, contrast: 12, saturation: -4, temperature: -42, fade: 0 } },
  { id: "cinematic", label: "Cinema", grade: { brightness: -6, contrast: 24, saturation: -14, temperature: 16, fade: 18 } },
  { id: "bw", label: "B&W", grade: { brightness: 2, contrast: 26, saturation: -100, temperature: 0, fade: 8 } },
  { id: "vintage", label: "Vintage", grade: { brightness: 4, contrast: -8, saturation: -26, temperature: 34, fade: 34 } },
  { id: "matte", label: "Matte", grade: { brightness: 6, contrast: -14, saturation: -12, temperature: 8, fade: 42 } },
  { id: "crisp", label: "Crisp", grade: { brightness: 4, contrast: 28, saturation: 14, temperature: -6, fade: 0 } },
];

/** How the source video is framed inside the canvas. */
export type VideoFrame = {
  zoom: number; // 1 = normal
  offsetX: number; // -1..1 of available pan
  offsetY: number;
  background: VideoBackground;
  blur: number; // blur radius at 1080 base, 0..60
  backgroundDim: number; // 0..0.85, darkens the blurred/image background
  backgroundColor: string; // solid background fill
  /** Custom imported background image (data URL or asset URL) when background === "image". */
  backgroundImage?: string;
  /** Fit mode for custom background image (defaults to "cover"). */
  backgroundFit?: "cover" | "contain";
  color?: ColorGrade;
};

export const DEFAULT_VIDEO_FRAME: VideoFrame = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  background: "crop",
  blur: 28,
  backgroundDim: 0.35,
  backgroundColor: "#101012",
  backgroundFit: "cover",
  color: DEFAULT_COLOR_GRADE,
};

export type TextTransform = "none" | "uppercase" | "lowercase";

export type TextAlign = "left" | "center" | "right";

export type TextAnimation =
  | "none"
  | "fade"
  | "pop"
  | "slide"
  // Motion entrances/exits
  | "bounce-in"
  | "elastic-pop"
  | "zoom-in"
  | "zoom-out"
  | "blur-in"
  | "spin-in"
  | "swing-in"
  | "drop-in"
  | "slide-left"
  | "slide-right"
  | "slide-down"
  // Reveal & karaoke
  | "line-mask"
  | "word-mask"
  | "word-pop"
  | "char-stagger"
  | "letter-wave"
  | "flip"
  | "typewriter"
  | "caret-sweep"
  | "wipe-left"
  | "wipe-right"
  | "split-open"
  | "karaoke-highlight"
  | "highlight-box"
  | "echo"
  | "gradient-sheen"
  // Glitch & energy
  | "neon"
  | "glow-pulse"
  | "rgb-split"
  | "vhs"
  | "shatter"
  | "slice-shift"
  | "scramble"
  // Continuous loops: active for the whole layer duration.
  | "pulse"
  | "float"
  | "shake"
  | "swing"
  | "blink"
  | "heartbeat"
  | "jiggle"
  | "vertical-ticker"
  | "marquee"
  | "diagonal-ticker";

/** All measurements are in pixels relative to a 1080px short side, then scaled. */
export type TextLayer = {
  id: string;
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  letterSpacing: number;
  lineHeight: number;
  color: string;
  outlineWidth: number;
  outlineColor: string;
  transform: TextTransform;
  align: TextAlign;
  x: number; // 0..1 of canvas width
  y: number; // 0..1 of canvas height
  maxWidth: number; // 0..1 of canvas width
  start: number; // seconds, relative to the full timeline
  end: number;
  enter: TextAnimation;
  exit: TextAnimation;
  animDuration: number;
  /** Optional easing curve for the entrance animation. */
  enterEasing?: KeyframeEasing;
  /** Optional custom cubic-bezier handles for the entrance animation. */
  enterBezier?: BezierCurve;
  /** Optional easing curve for the exit animation. */
  exitEasing?: KeyframeEasing;
  /** Optional custom cubic-bezier handles for the exit animation. */
  exitBezier?: BezierCurve;
  /** Speed multiplier for loop tickers, 1 = normal. */
  loopSpeed: number;
  /** Optional rounded background box behind the text block. */
  bgColor?: string;
  bgOpacity?: number; // 0..1
  bgPadding?: number; // px at 1080 base
  bgRadius?: number; // px at 1080 base
  /** Optional drop shadow behind text glyphs. */
  shadowColor?: string;
  shadowBlur?: number; // px at 1080 base (0 = off)
  shadowOpacity?: number; // 0..1
  /** Optional static rotation in degrees (-180..180). */
  rotation?: number;
  /** When true, hides this layer from preview and export without deleting it. */
  hidden?: boolean;
  /** Optional time-based animation keyframes for position, scale, opacity, and rotation. */
  keyframes?: TextKeyframe[];
  /** Per-layer video effects applied to this text layer. */
  effects?: LayerEffect[];
  /** Per-layer posterize time / stop-motion frame rate (0/undefined = smooth). */
  posterizeFps?: PosterizeFps;
  /** Optional assigned track ID (defaults to "text:0"). */
  trackId?: string;
  /** Base Gaussian blur radius in px at 1080 base (0..60). */
  blur?: number;
  /** Optional keyframed Gaussian blur curve for this text layer. */
  blurKeyframes?: BlurKeyframe[];
  /** Optional batch ID marking layers generated by Auto Caption for one-click replace. */
  captionBatchId?: string;
};

export const MAX_KEYFRAMES_PER_TRACK = 60;

export type BezierCurve = [number, number, number, number];

export type KeyframeEasing = CurveEasing;

export const EASING_BEZIER_PRESETS: Partial<Record<KeyframeEasing, BezierCurve>> =
  buildHandlePresetMap();

export const EASING_OPTIONS: { id: KeyframeEasing; label: string; shortLabel: string; bezier?: BezierCurve }[] = [
  { id: "linear", label: "Linear", shortLabel: "Lin", bezier: [0, 0, 1, 1] },
  ...EASING_FAMILIES.flatMap((row) =>
    row.items.map((id) => ({
      id,
      label: id,
      shortLabel: shortEasingVariant(id),
      bezier: EASING_BEZIER_PRESETS[id],
    })),
  ),
  { id: "hold", label: "Hold (Step)", shortLabel: "Hold" },
  { id: "custom", label: "Custom Bézier", shortLabel: "Custom" },
];

export function clampBezier(bezier?: BezierCurve | null): BezierCurve {
  if (!Array.isArray(bezier) || bezier.length !== 4) return [0.42, 0, 0.58, 1];
  return [
    Math.max(0, Math.min(1, finiteNum(bezier[0], 0.42))),
    Math.max(-0.6, Math.min(1.6, finiteNum(bezier[1], 0))),
    Math.max(0, Math.min(1, finiteNum(bezier[2], 0.58))),
    Math.max(-0.6, Math.min(1.6, finiteNum(bezier[3], 1))),
  ];
}

export function getBezierForEasing(
  easing: KeyframeEasing = "easeInOutCubic",
  bezier?: BezierCurve,
): BezierCurve | null {
  const canon = normalizeEasingName(easing);
  if (canon === "hold" || ANALYTIC_EASINGS.has(canon)) return null;
  if (canon === "custom") return clampBezier(bezier);
  if (Array.isArray(bezier) && bezier.length === 4) {
    return clampBezier(bezier);
  }
  return EASING_BEZIER_PRESETS[canon] ?? EASING_BEZIER_PRESETS[easing] ?? null;
}

export type TransformPropKey = "x" | "y" | "scale" | "rotation" | "opacity";

export type PropertyEasingEntry = {
  easing?: KeyframeEasing;
  bezier?: BezierCurve;
};

export type PropertyEasingMap = Partial<Record<TransformPropKey, PropertyEasingEntry>>;

export type TextKeyframe = {
  id: string;
  /** Time in seconds relative to the full timeline. */
  time: number;
  x: number; // 0..1
  y: number; // 0..1
  scale: number; // 0.2..3
  opacity: number; // 0..1
  /** Optional rotation in degrees (-180..180). */
  rotation?: number;
  /** Easing curve leading into this keyframe. */
  easing?: KeyframeEasing;
  /** Optional custom cubic-bezier control points [x1, y1, x2, y2]. */
  bezier?: BezierCurve;
  /** Optional property scope (if omitted, keyframe affects all transform properties). */
  props?: TransformPropKey[];
  /** Optional per-property easing overrides when editing individual property lanes. */
  propEasing?: PropertyEasingMap;
};

export type OverlayAnimation =
  | "none"
  | "fade"
  | "pop"
  | "bounce-in"
  | "zoom-in"
  | "zoom-out"
  | "slide-up"
  | "slide-down"
  | "slide-left"
  | "slide-right"
  | "spin-in"
  | "drop-in"
  | "pulse"
  | "float"
  | "shake"
  | "swing"
  | "blink"
  | "heartbeat"
  | "jiggle";

export const OVERLAY_ENTER_ANIMATIONS: { id: OverlayAnimation; label: string }[] = [
  { id: "none", label: "None" },
  { id: "fade", label: "Fade" },
  { id: "pop", label: "Pop" },
  { id: "bounce-in", label: "Bounce" },
  { id: "zoom-in", label: "Zoom In" },
  { id: "zoom-out", label: "Zoom Out" },
  { id: "slide-up", label: "Slide Up" },
  { id: "slide-down", label: "Slide Down" },
  { id: "slide-left", label: "Slide Left" },
  { id: "slide-right", label: "Slide Right" },
  { id: "spin-in", label: "Spin" },
  { id: "drop-in", label: "Drop" },
];

export const OVERLAY_LOOP_ANIMATIONS: { id: OverlayAnimation; label: string }[] = [
  { id: "pulse", label: "Pulse" },
  { id: "float", label: "Float" },
  { id: "shake", label: "Shake" },
  { id: "swing", label: "Swing" },
  { id: "blink", label: "Blink" },
  { id: "heartbeat", label: "Heartbeat" },
  { id: "jiggle", label: "Jiggle" },
];

export const OVERLAY_EXIT_ANIMATIONS: { id: OverlayAnimation; label: string }[] = [
  { id: "none", label: "None" },
  { id: "fade", label: "Fade" },
  { id: "pop", label: "Pop" },
  { id: "zoom-in", label: "Zoom In" },
  { id: "zoom-out", label: "Zoom Out" },
  { id: "slide-up", label: "Slide Up" },
  { id: "slide-down", label: "Slide Down" },
  { id: "slide-left", label: "Slide Left" },
  { id: "slide-right", label: "Slide Right" },
  { id: "spin-in", label: "Spin" },
  { id: "drop-in", label: "Drop" },
];

export function isOverlayLoopEffect(anim?: OverlayAnimation): boolean {
  return (
    anim === "pulse" ||
    anim === "float" ||
    anim === "shake" ||
    anim === "swing" ||
    anim === "blink" ||
    anim === "heartbeat" ||
    anim === "jiggle"
  );
}

export type ImageOverlay = {
  id: string;
  name: string;
  src: string; // data URL or relative asset URL
  kind: "image" | "sticker";
  x: number; // 0..1
  y: number; // 0..1
  scale: number; // 0.1..4
  rotation: number; // degrees
  opacity: number; // 0..1
  /** Base width as fraction of min(canvasW, canvasH). Defaults to 0.28. */
  baseSize?: number;
  aspect?: number; // width / height
  start: number;
  end: number;
  hidden?: boolean;
  keyframes?: TextKeyframe[];
  /** Entrance or continuous loop animation. */
  enter?: OverlayAnimation;
  /** Exit animation (reversed). */
  exit?: OverlayAnimation;
  /** In/Out animation duration in seconds (defaults to 0.4). */
  animDuration?: number;
  /** Optional easing curve for the entrance animation. */
  enterEasing?: KeyframeEasing;
  /** Optional custom cubic-bezier handles for the entrance animation. */
  enterBezier?: BezierCurve;
  /** Optional easing curve for the exit animation. */
  exitEasing?: KeyframeEasing;
  /** Optional custom cubic-bezier handles for the exit animation. */
  exitBezier?: BezierCurve;
  /** Loop speed multiplier (0.5..3, defaults to 1). */
  loopSpeed?: number;
  /** Per-layer video effects applied to this image or sticker overlay. */
  effects?: LayerEffect[];
  /** Per-layer posterize time / stop-motion frame rate (0/undefined = smooth). */
  posterizeFps?: PosterizeFps;
  /** Optional assigned track ID (defaults to "overlay:0"). */
  trackId?: string;
  /** Base Gaussian blur radius in px at 1080 base (0..60). */
  blur?: number;
  /** Optional keyframed Gaussian blur curve for this overlay. */
  blurKeyframes?: BlurKeyframe[];
  /** Original un-cutout image src so users can revert background removal cleanly. */
  originalSrc?: string;
};

/** One clip placed on the secondary SFX / Voiceover timeline lane. */
export type SfxClip = {
  id: string;
  asset: MediaAsset;
  label: string;
  kind: "sfx" | "voiceover";
  /** Start time on the global timeline in seconds. */
  start: number;
  /** Source trim start in seconds. */
  trimStart: number;
  /** Source trim end in seconds. */
  trimEnd: number;
  /** Per-clip volume (0..1.5, defaults to 1). */
  volume: number;
  muted?: boolean;
  fadeIn?: number;
  fadeOut?: number;
};

export function sfxClipLength(clip: SfxClip): number {
  return Math.max(0.05, clip.trimEnd - clip.trimStart);
}

export function sfxClipEffectiveVolume(clip: SfxClip): number {
  if (clip.muted) return 0;
  const raw = clip.volume ?? 1;
  return Number.isFinite(raw) ? Math.max(0, Math.min(1.5, raw)) : 1;
}

export type SfxExportClip = {
  sourceId: string;
  start: number;
  trimStart: number;
  duration: number;
  volume: number;
  fadeIn?: number;
  fadeOut?: number;
};

function finiteNum(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Accurate cubic-bezier(x1, y1, x2, y2) evaluator using Newton-Raphson with bisection fallback. */
export function solveCubicBezier(t: number, x1: number, y1: number, x2: number, y2: number): number {
  const c = Math.max(0, Math.min(1, finiteNum(t, 0)));
  if (c === 0 || c === 1) return c;
  if (x1 === y1 && x2 === y2) return c;

  const sampleX = (u: number) => 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
  const sampleY = (u: number) => 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
  const sampleDX = (u: number) =>
    3 * (1 - u) * (1 - u) * x1 + 6 * (1 - u) * u * (x2 - x1) + 3 * u * u * (1 - x2);

  let u = c;
  for (let i = 0; i < 6; i++) {
    const err = sampleX(u) - c;
    if (Math.abs(err) < 1e-5) return sampleY(u);
    const dx = sampleDX(u);
    if (Math.abs(dx) < 1e-6) break;
    u -= err / dx;
  }

  let lo = 0;
  let hi = 1;
  u = c;
  for (let i = 0; i < 12; i++) {
    const x = sampleX(u);
    if (Math.abs(x - c) < 1e-5) break;
    if (x < c) lo = u;
    else hi = u;
    u = 0.5 * (lo + hi);
  }
  return sampleY(u);
}

/** Unified easing curve evaluator shared across keyframes and In/Out animations. */
export function applyEasing(
  t: number,
  easing: KeyframeEasing = "easeInOutCubic",
  bezier?: BezierCurve,
): number {
  const safeT = finiteNum(t, 0);
  const c = Math.max(0, Math.min(1, safeT));
  if (c === 0 || c === 1) return c;

  const canon = normalizeEasingName(easing);
  if (canon === "hold") return 0;
  if (canon === "linear" && !bezier) return c;

  if (canon === "custom" && bezier) {
    const [x1, y1, x2, y2] = clampBezier(bezier);
    return solveCubicBezier(c, x1, y1, x2, y2);
  }

  if (bezier && !ANALYTIC_EASINGS.has(canon)) {
    const [x1, y1, x2, y2] = clampBezier(bezier);
    return solveCubicBezier(c, x1, y1, x2, y2);
  }

  return evaluateNamedEasing(canon, c);
}

export type TransformKeyframe = {
  id: string;
  /** Local clip time in seconds (0..clipLength). */
  time: number;
  /** Normalized center X (0.5 = centered in frame). */
  x: number;
  /** Normalized center Y (0.5 = centered in frame). */
  y: number;
  /** Scale multiplier (0.2..4). */
  scale: number;
  /** Rotation in degrees (-360..360). */
  rotation: number;
  /** Opacity (0..1). */
  opacity: number;
  /** Easing curve leading into this keyframe. */
  easing?: KeyframeEasing;
  /** Optional custom cubic-bezier control points [x1, y1, x2, y2]. */
  bezier?: BezierCurve;
  /** Optional property scope (if omitted, keyframe affects all transform properties). */
  props?: TransformPropKey[];
  /** Optional per-property easing overrides when editing individual property lanes. */
  propEasing?: PropertyEasingMap;
};

/** Helper: true when a keyframe contains a given property (unscoped legacy keyframes contain all). */
export function keyframeHasProp(
  kf: { props?: TransformPropKey[] },
  prop: TransformPropKey,
): boolean {
  return !kf.props || kf.props.length === 0 || kf.props.includes(prop);
}

/** Helper: resolve the easing + bezier active for a specific property on a keyframe. */
export function getKeyframePropEasing(
  kf: { easing?: KeyframeEasing; bezier?: BezierCurve; propEasing?: PropertyEasingMap },
  prop: TransformPropKey,
): { easing: KeyframeEasing; bezier?: BezierCurve } {
  const override = kf.propEasing?.[prop];
  if (override?.easing) {
    return { easing: override.easing, bezier: override.bezier };
  }
  return { easing: kf.easing ?? "ease-in-out", bezier: kf.bezier };
}

type SampleableKf = {
  time: number;
  x: number;
  y: number;
  scale: number;
  rotation?: number;
  opacity: number;
  easing?: KeyframeEasing;
  bezier?: BezierCurve;
  props?: TransformPropKey[];
  propEasing?: PropertyEasingMap;
};

function sampleSingleTransformProp(
  sorted: SampleableKf[],
  prop: TransformPropKey,
  fallback: number,
  t: number,
): number {
  const filtered = sorted.filter((k) => keyframeHasProp(k, prop));
  if (!filtered.length) return fallback;
  const readVal = (k: SampleableKf) => {
    const raw =
      prop === "x"
        ? k.x
        : prop === "y"
          ? k.y
          : prop === "scale"
            ? k.scale
            : prop === "rotation"
              ? k.rotation
              : k.opacity;
    return finiteNum(raw, fallback);
  };
  if (t <= filtered[0].time || filtered.length === 1) return readVal(filtered[0]);
  const last = filtered[filtered.length - 1];
  if (t >= last.time) return readVal(last);
  for (let i = 0; i < filtered.length - 1; i++) {
    const a = filtered[i];
    const b = filtered[i + 1];
    if (t >= a.time && t <= b.time) {
      const span = b.time - a.time;
      if (span <= 0.0001) return readVal(b);
      const { easing, bezier } = getKeyframePropEasing(b, prop);
      const p = applyEasing((t - a.time) / span, easing, bezier);
      const va = readVal(a);
      const vb = readVal(b);
      return va + (vb - va) * p;
    }
  }
  return fallback;
}

export function sortTransformKeyframes(keyframes?: TransformKeyframe[]): TransformKeyframe[] {
  if (!Array.isArray(keyframes) || !keyframes.length) return [];
  return [...keyframes]
    .filter((kf) => kf && Number.isFinite(kf.time))
    .sort((a, b) => a.time - b.time);
}

/** Sample interpolated clip transform (position, scale, rotation, opacity) in clip-local time. */
export function sampleClipTransform(
  base: { x?: number; y?: number; scale?: number; rotation?: number; opacity?: number },
  keyframes: TransformKeyframe[] | undefined,
  localTime: number,
): { x: number; y: number; scale: number; rotation: number; opacity: number } {
  const fallback = {
    x: finiteNum(base.x, 0.5),
    y: finiteNum(base.y, 0.5),
    scale: finiteNum(base.scale, 1),
    rotation: finiteNum(base.rotation, 0),
    opacity: finiteNum(base.opacity, 1),
  };
  const sorted = sortTransformKeyframes(keyframes);
  if (!sorted.length) return fallback;
  const t = finiteNum(localTime, 0);
  return {
    x: sampleSingleTransformProp(sorted, "x", fallback.x, t),
    y: sampleSingleTransformProp(sorted, "y", fallback.y, t),
    scale: Math.max(0.15, sampleSingleTransformProp(sorted, "scale", fallback.scale, t)),
    rotation: sampleSingleTransformProp(sorted, "rotation", fallback.rotation, t),
    opacity: Math.max(0, Math.min(1, sampleSingleTransformProp(sorted, "opacity", fallback.opacity, t))),
  };
}

export function sortKeyframes(keyframes?: TextKeyframe[]): TextKeyframe[] {
  if (!Array.isArray(keyframes) || !keyframes.length) return [];
  return [...keyframes]
    .filter((kf) => kf && Number.isFinite(kf.time))
    .sort((a, b) => a.time - b.time);
}

/** Sample interpolated position, scale, opacity, and rotation for a TextLayer at a timeline timestamp. */
export function sampleTextKeyframes(
  layer: TextLayer,
  time: number,
): { x: number; y: number; scale: number; opacity: number; rotation: number } {
  const baseX = finiteNum(layer.x, 0.5);
  const baseY = finiteNum(layer.y, 0.5);
  const baseRot = finiteNum(layer.rotation, 0);
  const sorted = sortKeyframes(layer.keyframes);
  if (!sorted.length) {
    return { x: baseX, y: baseY, scale: 1, opacity: 1, rotation: baseRot };
  }
  const t = finiteNum(time, 0);
  return {
    x: sampleSingleTransformProp(sorted, "x", baseX, t),
    y: sampleSingleTransformProp(sorted, "y", baseY, t),
    scale: Math.max(0.1, sampleSingleTransformProp(sorted, "scale", 1, t)),
    opacity: Math.max(0, Math.min(1, sampleSingleTransformProp(sorted, "opacity", 1, t))),
    rotation: sampleSingleTransformProp(sorted, "rotation", baseRot, t),
  };
}

/** Sample interpolated position, scale, opacity, and rotation for an ImageOverlay. */
export function sampleOverlayKeyframes(
  overlay: ImageOverlay,
  time: number,
): { x: number; y: number; scale: number; opacity: number; rotation: number } {
  const baseX = finiteNum(overlay.x, 0.5);
  const baseY = finiteNum(overlay.y, 0.5);
  const baseScale = Math.max(0.05, finiteNum(overlay.scale, 1));
  const baseOpacity = Math.max(0, Math.min(1, finiteNum(overlay.opacity, 1)));
  const baseRot = finiteNum(overlay.rotation, 0);
  const sorted = sortKeyframes(overlay.keyframes);
  if (!sorted.length) {
    return { x: baseX, y: baseY, scale: baseScale, opacity: baseOpacity, rotation: baseRot };
  }
  const t = finiteNum(time, 0);
  return {
    x: sampleSingleTransformProp(sorted, "x", baseX, t),
    y: sampleSingleTransformProp(sorted, "y", baseY, t),
    scale: Math.max(0.05, sampleSingleTransformProp(sorted, "scale", baseScale, t)),
    opacity: Math.max(0, Math.min(1, sampleSingleTransformProp(sorted, "opacity", baseOpacity, t))),
    rotation: sampleSingleTransformProp(sorted, "rotation", baseRot, t),
  };
}

export type TransitionId = string;

export const TRANSITION_DRAG_TYPE = "application/x-fasttrack-transition";

/** Incoming transition for a clip, drawn against the previous clip. */
export type ClipTransition = {
  type: TransitionId | "none";
  duration: number; // seconds of overlap
  easing?: KeyframeEasing;
  bezier?: BezierCurve;
};

export const DEFAULT_TRANSITION: ClipTransition = {
  type: "none",
  duration: 0.6,
  easing: "easeInOutCubic",
};
export const MAX_TRANSITION = 2.5;

export const DEFAULT_IMAGE_CLIP_DURATION = 3;
export const MAX_IMAGE_CLIP_DURATION = 60;

export type MediaAsset = {
  id: string;
  url: string;
  name: string;
  kind: "video" | "audio" | "image";
  duration: number;
  width?: number;
  height?: number;
};

export function isImageAsset(asset?: MediaAsset | null): boolean {
  return asset?.kind === "image";
}

export function isImageClip(clip?: Clip | null): boolean {
  return Boolean(clip && !clip.nestedId && clip.asset?.kind === "image");
}

/** One video in the sequence. */
export type Clip = {
  key: string;
  asset: MediaAsset;
  trimStart: number;
  trimEnd: number;
  transition: ClipTransition;
  /** Per-clip gain multiplier (0..1, defaults to 1). */
  volume?: number;
  /** When true, silences this clip without losing its volume setting. */
  muted?: boolean;
  /** Playback speed multiplier (0.5..2, defaults to 1). */
  speed?: number;
  /** Per-clip visual transform overrides. */
  flipH?: boolean;
  flipV?: boolean;
  rotate?: 0 | 90 | 180 | 270;
  zoom?: number; // 1..2.5 multiplier on top of global framing
  /** When set, this clip references a nested sequence in project.nestedSequences. */
  nestedId?: string;
  nestedName?: string;
  /** Per-clip video effects stack (radial blur, glow, VHS, etc.). */
  effects?: LayerEffect[];
  /** Per-clip posterize time / stop-motion frame rate (0/undefined = smooth). */
  posterizeFps?: PosterizeFps;
  /** Optional assigned track ID (defaults to "video:0"). */
  trackId?: string;
  /** Base Gaussian blur radius in px at 1080 base (0..60). */
  blur?: number;
  /** Optional keyframed Gaussian blur curve for this clip. */
  blurKeyframes?: BlurKeyframe[];
  /** Optional clip-local keyframed transform (position X/Y, scale, rotation, opacity). */
  transformKeyframes?: TransformKeyframe[];
  /** Optional non-destructive background removal configuration for video/image clips. */
  bgRemoval?: BgRemovalConfig;
};

export type BgRemovalMode = "transparent" | "color" | "blur";
export type BgRemovalEngine = "ai" | "chroma" | "luma";

export type BgRemovalConfig = {
  enabled: boolean;
  engine?: BgRemovalEngine; // "ai" = MediaPipe selfie segmenter, "chroma" = green/color screen, "luma" = black/white key
  mode: BgRemovalMode;
  color: string; // replacement background color when mode === "color"
  keyColor?: string; // color to remove when engine === "chroma" (e.g. "#00b140")
  spill?: number; // 0..1 green/blue spill suppression strength for chroma key
  lumaTarget?: "dark" | "bright"; // remove black/dark or white/bright background for luma key
  blur: number; // px (0..40)
  threshold: number; // 0.1..0.9
  feather: number; // 0..0.4
  invert?: boolean;
};

export const DEFAULT_BG_REMOVAL: BgRemovalConfig = {
  enabled: false,
  engine: "chroma",
  mode: "transparent",
  color: "#10b981",
  keyColor: "#00b140",
  spill: 0.45,
  lumaTarget: "dark",
  blur: 18,
  threshold: 0.42,
  feather: 0.14,
};

export function clipEffectiveVolume(clip: Clip) {
  if (clip.muted) return 0;
  const raw = clip.volume ?? 1;
  return Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 1;
}

export function clipSpeed(clip: Clip) {
  const raw = clip.speed ?? 1;
  return Number.isFinite(raw) ? Math.max(0.5, Math.min(2, raw)) : 1;
}

export type ExportClip = {
  sourceId: string;
  trimStart: number;
  /** Output duration on the timeline (already divided by speed). */
  duration: number;
  volume?: number;
  speed?: number;
};

export type ExportStatus = {
  status: "receiving" | "encoding" | "done" | "error";
  framesWritten: number;
  totalFrames: number;
  progress: number; // 0..1 of encoding stage
  error?: string;
  fileName?: string;
};

export const ASPECT_RATIOS: Record<AspectRatio, { width: number; height: number }> = {
  "1:1": { width: 1, height: 1 },
  "4:5": { width: 4, height: 5 },
  "9:16": { width: 9, height: 16 },
  "16:9": { width: 16, height: 9 },
};

export function outputSize(ratio: AspectRatio, base: 360 | 720 | 1080) {
  switch (ratio) {
    case "1:1":
      return { width: base, height: base };
    case "4:5":
      return { width: base, height: Math.round((base * 5) / 4) };
    case "9:16":
      return { width: base, height: Math.round((base * 16) / 9) };
    case "16:9":
      return { width: Math.round((base * 16) / 9), height: base };
  }
}

export const MAX_DURATION = 180;
export const MAX_CLIPS = 6;

export function clipLength(clip: Clip) {
  return Math.max(0, (clip.trimEnd - clip.trimStart) / clipSpeed(clip));
}

export type TimelineItem = {
  clip: Clip;
  index: number;
  /** Global start, already pulled back by the incoming transition. */
  offset: number;
  /** Clip length on its own, before overlap. */
  length: number;
  end: number;
  /** Effective overlap into this clip, seconds (0 for the first clip). */
  transitionIn: number;
};

const roundMs = (value: number) => Math.round(value * 1000) / 1000;

export function buildTimeline(clips: Clip[]): TimelineItem[] {
  const items: TimelineItem[] = [];
  clips.forEach((clip, index) => {
    const length = Math.max(0.05, clipLength(clip));
    let transitionIn = 0;
    if (index > 0) {
      const prev = items[index - 1];
      const wanted = clip.transition && clip.transition.type !== "none" ? clip.transition.duration : 0;
      transitionIn = Math.min(wanted, prev.length * 0.5, length * 0.5);
      transitionIn = Math.max(0, roundMs(transitionIn));
    }
    const offset = index === 0 ? 0 : items[index - 1].end - transitionIn;
    items.push({
      clip,
      index,
      offset,
      length,
      end: offset + length,
      transitionIn,
    });
  });
  return items;
}

export function timelineDuration(items: TimelineItem[]) {
  return items.length ? items[items.length - 1].end : 0;
}

/** Clip that owns a global time. During an overlap this is the outgoing clip. */
export function timelineIndexAt(items: TimelineItem[], time: number) {
  for (let index = 0; index < items.length - 1; index++) {
    if (time < items[index].end) return index;
  }
  return Math.max(0, items.length - 1);
}

/** Transition running at a global time, if any. */
export function transitionAt(items: TimelineItem[], time: number) {
  for (let index = 0; index < items.length - 1; index++) {
    const next = items[index + 1];
    if (
      next.transitionIn > 0.001 &&
      time >= next.offset &&
      time < items[index].end
    ) {
      const linear = Math.min(1, Math.max(0, (time - next.offset) / next.transitionIn));
      const eased = next.clip.transition.easing
        ? applyEasing(linear, next.clip.transition.easing, next.clip.transition.bezier)
        : linear;
      return {
        from: items[index],
        to: next,
        linearProgress: linear,
        progress: Math.min(1, Math.max(0, eased)),
      };
    }
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Adjustment Layers (Premiere Pro-style effect strips affecting all below)    */
/* -------------------------------------------------------------------------- */

export type AdjustmentKeyframe = {
  id: string;
  /** Time in seconds relative to the full timeline. */
  time: number;
  opacity: number; // 0..1
  blur: number; // 0..60 px at 1080 base
  scale: number; // 0.2..3
  offsetX: number; // -1..1 of canvas width
  offsetY: number; // -1..1 of canvas height
  rotation: number; // -180..180 degrees
  brightness: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
  temperature: number; // -100..100
  fade: number; // 0..100
  vignette: number; // 0..100
  grain: number; // 0..100
  radialBlurAmount?: number; // 0..100
  radialBlurCenterX?: number; // 0..1
  radialBlurCenterY?: number; // 0..1
  easing?: KeyframeEasing;
  bezier?: BezierCurve;
};

export type AdjustmentLayer = {
  id: string;
  name: string;
  start: number;
  end: number;
  hidden?: boolean;
  opacity: number; // 0..1
  blur: number; // 0..60 px at 1080 base
  scale: number; // 0.2..3
  offsetX: number; // -1..1
  offsetY: number; // -1..1
  rotation: number; // -180..180 deg
  color: ColorGrade;
  radialBlurMode?: RadialBlurMode;
  radialBlurAmount?: number; // 0..100
  radialBlurCenterX?: number; // 0..1
  radialBlurCenterY?: number; // 0..1
  effects?: LayerEffect[];
  posterizeFps?: PosterizeFps;
  keyframes?: AdjustmentKeyframe[];
};

export type ResolvedAdjustment = {
  opacity: number;
  blur: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  rotation: number;
  color: ColorGrade;
  radialBlurMode: RadialBlurMode;
  radialBlurAmount: number;
  radialBlurCenterX: number;
  radialBlurCenterY: number;
};

export function createDefaultAdjustmentLayer(
  id: string,
  name: string,
  start: number,
  end: number,
): AdjustmentLayer {
  return {
    id,
    name,
    start,
    end,
    hidden: false,
    opacity: 1,
    blur: 0,
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    color: { ...DEFAULT_COLOR_GRADE },
    radialBlurMode: "zoom",
    radialBlurAmount: 0,
    radialBlurCenterX: 0.5,
    radialBlurCenterY: 0.5,
    effects: [],
    posterizeFps: 0,
    keyframes: [],
  };
}

export function sortAdjustmentKeyframes(keyframes?: AdjustmentKeyframe[]): AdjustmentKeyframe[] {
  if (!Array.isArray(keyframes) || !keyframes.length) return [];
  return [...keyframes]
    .filter((kf) => kf && Number.isFinite(kf.time))
    .sort((a, b) => a.time - b.time);
}

export function snapshotAdjustmentKeyframe(
  layer: AdjustmentLayer,
  id: string,
  time: number,
  easing: KeyframeEasing = "ease-in-out",
): AdjustmentKeyframe {
  const cur = sampleAdjustmentKeyframes(layer, time);
  return {
    id,
    time,
    opacity: cur.opacity,
    blur: cur.blur,
    scale: cur.scale,
    offsetX: cur.offsetX,
    offsetY: cur.offsetY,
    rotation: cur.rotation,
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
    easing,
  };
}

export function sampleAdjustmentKeyframes(
  layer: AdjustmentLayer,
  time: number,
): ResolvedAdjustment {
  const baseColor = layer.color ?? DEFAULT_COLOR_GRADE;
  const baseMode: RadialBlurMode = layer.radialBlurMode ?? "zoom";
  const baseRbAmount = layer.radialBlurAmount ?? 0;
  const baseRbX = layer.radialBlurCenterX ?? 0.5;
  const baseRbY = layer.radialBlurCenterY ?? 0.5;
  const sorted = sortAdjustmentKeyframes(layer.keyframes);
  if (!sorted.length) {
    return {
      opacity: layer.opacity,
      blur: layer.blur,
      scale: layer.scale,
      offsetX: layer.offsetX,
      offsetY: layer.offsetY,
      rotation: layer.rotation,
      color: baseColor,
      radialBlurMode: baseMode,
      radialBlurAmount: baseRbAmount,
      radialBlurCenterX: baseRbX,
      radialBlurCenterY: baseRbY,
    };
  }
  const fromKf = (k: AdjustmentKeyframe): ResolvedAdjustment => ({
    opacity: Math.max(0, Math.min(1, finiteNum(k.opacity, layer.opacity))),
    blur: Math.max(0, finiteNum(k.blur, layer.blur)),
    scale: Math.max(0.1, finiteNum(k.scale, layer.scale || 1)),
    offsetX: finiteNum(k.offsetX, layer.offsetX),
    offsetY: finiteNum(k.offsetY, layer.offsetY),
    rotation: finiteNum(k.rotation, layer.rotation),
    color: {
      preset: baseColor.preset,
      brightness: finiteNum(k.brightness, baseColor.brightness),
      contrast: finiteNum(k.contrast, baseColor.contrast),
      saturation: finiteNum(k.saturation, baseColor.saturation),
      temperature: finiteNum(k.temperature, baseColor.temperature),
      fade: finiteNum(k.fade, baseColor.fade),
      vignette: finiteNum(k.vignette, baseColor.vignette),
      grain: finiteNum(k.grain, baseColor.grain),
    },
    radialBlurMode: baseMode,
    radialBlurAmount: Math.max(0, finiteNum(k.radialBlurAmount, baseRbAmount)),
    radialBlurCenterX: Math.max(0, Math.min(1, finiteNum(k.radialBlurCenterX, baseRbX))),
    radialBlurCenterY: Math.max(0, Math.min(1, finiteNum(k.radialBlurCenterY, baseRbY))),
  });
  const t = finiteNum(time, 0);
  if (t <= sorted[0].time || sorted.length === 1) return fromKf(sorted[0]);
  const last = sorted[sorted.length - 1];
  if (t >= last.time) return fromKf(last);

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.time && t <= b.time) {
      const span = b.time - a.time;
      if (span <= 0.0001) return fromKf(b);
      const p = applyEasing((t - a.time) / span, b.easing ?? "ease-in-out", b.bezier);
      const ka = fromKf(a);
      const kb = fromKf(b);
      const lerp = (x: number, y: number) => x + (y - x) * p;
      return {
        opacity: Math.max(0, Math.min(1, lerp(ka.opacity, kb.opacity))),
        blur: Math.max(0, lerp(ka.blur, kb.blur)),
        scale: Math.max(0.1, lerp(ka.scale, kb.scale)),
        offsetX: lerp(ka.offsetX, kb.offsetX),
        offsetY: lerp(ka.offsetY, kb.offsetY),
        rotation: lerp(ka.rotation, kb.rotation),
        color: {
          preset: baseColor.preset,
          brightness: lerp(ka.color.brightness, kb.color.brightness),
          contrast: lerp(ka.color.contrast, kb.color.contrast),
          saturation: lerp(ka.color.saturation, kb.color.saturation),
          temperature: lerp(ka.color.temperature, kb.color.temperature),
          fade: lerp(ka.color.fade, kb.color.fade),
          vignette: lerp(ka.color.vignette, kb.color.vignette),
          grain: lerp(ka.color.grain, kb.color.grain),
        },
        radialBlurMode: baseMode,
        radialBlurAmount: Math.max(0, lerp(ka.radialBlurAmount, kb.radialBlurAmount)),
        radialBlurCenterX: Math.max(0, Math.min(1, lerp(ka.radialBlurCenterX, kb.radialBlurCenterX))),
        radialBlurCenterY: Math.max(0, Math.min(1, lerp(ka.radialBlurCenterY, kb.radialBlurCenterY))),
      };
    }
  }
  return fromKf(last);
}

/* -------------------------------------------------------------------------- */
/* Nested Video Sequences                                                      */
/* -------------------------------------------------------------------------- */

export type NestedSequence = {
  id: string;
  name: string;
  clips: Clip[];
};

export function nestedSequenceDuration(seq?: NestedSequence | null): number {
  if (!seq || !seq.clips.length) return 0;
  return timelineDuration(buildTimeline(seq.clips));
}

export function isNestedClip(clip: Clip | null | undefined): clip is Clip & { nestedId: string } {
  return Boolean(clip?.nestedId);
}

export function effectiveClipSourceDuration(
  clip: Clip,
  nestedSequences?: Record<string, NestedSequence>,
): number {
  if (clip.nestedId && nestedSequences?.[clip.nestedId]) {
    return Math.max(0.2, nestedSequenceDuration(nestedSequences[clip.nestedId]));
  }
  if (clip.asset?.kind === "image") {
    return MAX_IMAGE_CLIP_DURATION;
  }
  return Math.max(0.2, clip.asset.duration || clip.trimEnd || 0.2);
}

/** Resolve the exact inner video clip (and optional transition) inside a nested clip at global time. */
export function resolveNestedClipAt(
  nestedSeq: NestedSequence,
  localTime: number,
): {
  items: TimelineItem[];
  index: number;
  item: TimelineItem;
  innerSourceTime: number;
  transition: ReturnType<typeof transitionAt>;
} | null {
  if (!nestedSeq.clips.length) return null;
  const items = buildTimeline(nestedSeq.clips);
  const clamped = Math.max(0, Math.min(timelineDuration(items), localTime));
  const index = timelineIndexAt(items, clamped);
  const item = items[index];
  const spd = clipSpeed(item.clip);
  const innerSourceTime =
    item.clip.trimStart + Math.max(0, Math.min(item.length, clamped - item.offset)) * spd;
  const transition = transitionAt(items, clamped);
  return { items, index, item, innerSourceTime, transition };
}

/* -------------------------------------------------------------------------- */
/* Cloud-Synced Saved Presets (Text Properties, Animation & Linked Sound)      */
/* -------------------------------------------------------------------------- */

export type NormalizedTextKeyframe = {
  /** Normalized fraction 0..1 within the layer duration. */
  ratio: number;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  rotation?: number;
  easing?: KeyframeEasing;
  bezier?: BezierCurve;
};

export type PresetSoundRef = {
  assetId: string;
  url: string;
  label: string;
  kind: "sfx" | "voiceover";
  duration: number;
  trimStart: number;
  trimEnd: number;
  volume: number;
  fadeIn?: number;
  fadeOut?: number;
  /** Offset in seconds relative to the text layer's start (defaults to 0). */
  offset: number;
};

export type PresetTextPatch = Partial<
  Pick<
    TextLayer,
    | "fontFamily"
    | "fontSize"
    | "fontWeight"
    | "letterSpacing"
    | "lineHeight"
    | "color"
    | "outlineWidth"
    | "outlineColor"
    | "transform"
    | "align"
    | "maxWidth"
    | "bgColor"
    | "bgOpacity"
    | "bgPadding"
    | "bgRadius"
    | "shadowColor"
    | "shadowBlur"
    | "shadowOpacity"
    | "rotation"
  >
>;

export type PresetAnimation = {
  enter: TextAnimation;
  exit: TextAnimation;
  animDuration: number;
  loopSpeed: number;
  keyframes?: NormalizedTextKeyframe[];
};

export type SavedPreset = {
  id: string;
  ownerId: string;
  name: string;
  includesText: boolean;
  includesAnimation: boolean;
  includesSound: boolean;
  textPatch?: PresetTextPatch;
  animation?: PresetAnimation;
  sound?: PresetSoundRef;
  createdAt: number;
  updatedAt: number;
};

/* -------------------------------------------------------------------------- */
/* Unified Video Effect Library & Per-Layer 12 FPS Posterize Time              */
/* -------------------------------------------------------------------------- */

export type PosterizeFps = 0 | 6 | 8 | 12;

export const POSTERIZE_FPS_OPTIONS: { value: PosterizeFps; label: string }[] = [
  { value: 0, label: "Normal" },
  { value: 12, label: "12 fps" },
  { value: 8, label: "8 fps" },
  { value: 6, label: "6 fps" },
];

export function quantizeTime(time: number, fps?: PosterizeFps): number {
  if (!fps || fps <= 0) return time;
  return Math.floor(Math.max(0, time) * fps) / fps;
}

export type RadialBlurMode = "zoom" | "spin";

export type LayerEffectCategory = "blur" | "glitch" | "retro" | "color" | "motion";

export type MotionBlurMode = "directional" | "trail";

export type LayerEffectType =
  | "radial-blur"
  | "motion-blur"
  | "gaussian-blur"
  | "glow"
  | "rgb-split"
  | "shake"
  | "vhs"
  | "pixelate"
  | "duotone"
  | "posterize"
  | "vignette"
  | "grain"
  | "flicker"
  | "flash";

export type EffectKeyframe = {
  id: string;
  /** Clip-local time for video/extraVideo clips, or timeline time for text/overlay/adjustment. */
  time: number;
  /** Effect strength 0..100. */
  intensity: number;
  /** Radial blur origin X (0..1). */
  centerX?: number;
  /** Radial blur origin Y (0..1). */
  centerY?: number;
  /** Motion blur angle in degrees (0..360) for directional mode. */
  angle?: number;
  /** Motion blur frame trail count (2..8) for trail mode. */
  trailLength?: number;
  /** Motion blur trail decay (0.2..0.9) for trail mode. */
  trailDecay?: number;
  /** Animation speed multiplier (0.2..3). */
  speed?: number;
  /** Quantization levels for posterize (2..12). */
  levels?: number;
  /** Easing curve leading into this keyframe. */
  easing?: KeyframeEasing;
  /** Optional custom cubic-bezier control points [x1, y1, x2, y2]. */
  bezier?: BezierCurve;
};

export type LayerEffect = {
  id: string;
  type: LayerEffectType;
  enabled: boolean;
  /** Effect strength 0..100. */
  intensity: number;
  /** Radial blur mode (zoom or spin). */
  mode?: RadialBlurMode;
  /** Radial blur origin X (0..1, defaults to 0.5). */
  centerX?: number;
  /** Radial blur origin Y (0..1, defaults to 0.5). */
  centerY?: number;
  /** Motion blur mode (directional blur or frame-trail). */
  motionBlurMode?: MotionBlurMode;
  /** Motion blur angle in degrees (0..360, defaults to 0 = horizontal). */
  angle?: number;
  /** Motion blur frame trail length (2..8 frames, defaults to 4). */
  trailLength?: number;
  /** Motion blur trail decay factor (0.2..0.9, defaults to 0.62). */
  trailDecay?: number;
  /** Duotone shadow color (hex). */
  colorA?: string;
  /** Duotone highlight color (hex). */
  colorB?: string;
  /** Animation speed multiplier for shake/flicker/vhs (0.2..3). */
  speed?: number;
  /** Quantization levels for posterize (2..12). */
  levels?: number;
  /** Optional per-parameter keyframes for every numeric property of this effect. */
  keyframes?: EffectKeyframe[];
};

export function sortEffectKeyframes(keyframes?: EffectKeyframe[]): EffectKeyframe[] {
  if (!Array.isArray(keyframes) || !keyframes.length) return [];
  return [...keyframes]
    .filter((kf) => kf && Number.isFinite(kf.time))
    .sort((a, b) => a.time - b.time);
}

/** Sample interpolated numeric parameters for a LayerEffect at time `t`. */
export function sampleEffectAt(fx: LayerEffect, time: number): LayerEffect {
  const sorted = sortEffectKeyframes(fx.keyframes);
  if (!sorted.length) return fx;
  const clampVal = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, finiteNum(v, lo)));
  const fromKf = (k: EffectKeyframe): LayerEffect => ({
    ...fx,
    intensity: clampVal(finiteNum(k.intensity, fx.intensity), 0, 100),
    ...(fx.centerX !== undefined || k.centerX !== undefined
      ? { centerX: clampVal(finiteNum(k.centerX, finiteNum(fx.centerX, 0.5)), 0, 1) }
      : {}),
    ...(fx.centerY !== undefined || k.centerY !== undefined
      ? { centerY: clampVal(finiteNum(k.centerY, finiteNum(fx.centerY, 0.5)), 0, 1) }
      : {}),
    ...(fx.angle !== undefined || k.angle !== undefined
      ? { angle: clampVal(finiteNum(k.angle, finiteNum(fx.angle, 0)), 0, 360) }
      : {}),
    ...(fx.trailLength !== undefined || k.trailLength !== undefined
      ? { trailLength: Math.round(clampVal(finiteNum(k.trailLength, finiteNum(fx.trailLength, 4)), 2, 8)) }
      : {}),
    ...(fx.trailDecay !== undefined || k.trailDecay !== undefined
      ? { trailDecay: clampVal(finiteNum(k.trailDecay, finiteNum(fx.trailDecay, 0.62)), 0.2, 0.9) }
      : {}),
    ...(fx.speed !== undefined || k.speed !== undefined
      ? { speed: clampVal(finiteNum(k.speed, finiteNum(fx.speed, 1)), 0.2, 3) }
      : {}),
    ...(fx.levels !== undefined || k.levels !== undefined
      ? { levels: Math.round(clampVal(finiteNum(k.levels, finiteNum(fx.levels, 5)), 2, 12)) }
      : {}),
  });
  const t = finiteNum(time, 0);
  if (t <= sorted[0].time || sorted.length === 1) return fromKf(sorted[0]);
  const last = sorted[sorted.length - 1];
  if (t >= last.time) return fromKf(last);
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.time && t <= b.time) {
      const span = b.time - a.time;
      if (span <= 0.0001) return fromKf(b);
      const p = applyEasing((t - a.time) / span, b.easing ?? "ease-in-out", b.bezier);
      const lerp = (x: number, y: number) => x + (y - x) * p;
      return {
        ...fx,
        intensity: clampVal(lerp(finiteNum(a.intensity, fx.intensity), finiteNum(b.intensity, fx.intensity)), 0, 100),
        ...(fx.centerX !== undefined || a.centerX !== undefined || b.centerX !== undefined
          ? {
              centerX: clampVal(
                lerp(finiteNum(a.centerX, finiteNum(fx.centerX, 0.5)), finiteNum(b.centerX, finiteNum(fx.centerX, 0.5))),
                0,
                1,
              ),
            }
          : {}),
        ...(fx.centerY !== undefined || a.centerY !== undefined || b.centerY !== undefined
          ? {
              centerY: clampVal(
                lerp(finiteNum(a.centerY, finiteNum(fx.centerY, 0.5)), finiteNum(b.centerY, finiteNum(fx.centerY, 0.5))),
                0,
                1,
              ),
            }
          : {}),
        ...(fx.angle !== undefined || a.angle !== undefined || b.angle !== undefined
          ? {
              angle: clampVal(
                lerp(finiteNum(a.angle, finiteNum(fx.angle, 0)), finiteNum(b.angle, finiteNum(fx.angle, 0))),
                0,
                360,
              ),
            }
          : {}),
        ...(fx.trailLength !== undefined || a.trailLength !== undefined || b.trailLength !== undefined
          ? {
              trailLength: Math.round(
                clampVal(
                  lerp(finiteNum(a.trailLength, finiteNum(fx.trailLength, 4)), finiteNum(b.trailLength, finiteNum(fx.trailLength, 4))),
                  2,
                  8,
                ),
              ),
            }
          : {}),
        ...(fx.trailDecay !== undefined || a.trailDecay !== undefined || b.trailDecay !== undefined
          ? {
              trailDecay: clampVal(
                lerp(finiteNum(a.trailDecay, finiteNum(fx.trailDecay, 0.62)), finiteNum(b.trailDecay, finiteNum(fx.trailDecay, 0.62))),
                0.2,
                0.9,
              ),
            }
          : {}),
        ...(fx.speed !== undefined || a.speed !== undefined || b.speed !== undefined
          ? {
              speed: clampVal(
                lerp(finiteNum(a.speed, finiteNum(fx.speed, 1)), finiteNum(b.speed, finiteNum(fx.speed, 1))),
                0.2,
                3,
              ),
            }
          : {}),
        ...(fx.levels !== undefined || a.levels !== undefined || b.levels !== undefined
          ? {
              levels: Math.round(
                clampVal(
                  lerp(finiteNum(a.levels, finiteNum(fx.levels, 5)), finiteNum(b.levels, finiteNum(fx.levels, 5))),
                  2,
                  12,
                ),
              ),
            }
          : {}),
      };
    }
  }
  return fx;
}

export function snapshotEffectKeyframe(
  fx: LayerEffect,
  id: string,
  time: number,
  easing: KeyframeEasing = "ease-in-out",
  bezier?: BezierCurve,
): EffectKeyframe {
  const cur = sampleEffectAt(fx, time);
  return {
    id,
    time,
    intensity: cur.intensity,
    ...(cur.type === "radial-blur"
      ? { centerX: cur.centerX ?? 0.5, centerY: cur.centerY ?? 0.5 }
      : {}),
    ...(cur.type === "motion-blur"
      ? { angle: cur.angle ?? 0, trailLength: cur.trailLength ?? 4, trailDecay: cur.trailDecay ?? 0.62 }
      : {}),
    ...(cur.type === "shake" || cur.type === "flicker" || cur.type === "vhs" || cur.type === "flash"
      ? { speed: cur.speed ?? 1 }
      : {}),
    ...(cur.type === "posterize" ? { levels: cur.levels ?? 5 } : {}),
    easing,
    ...(bezier ? { bezier: clampBezier(bezier) } : {}),
  };
}

export type EffectCatalogItem = {
  type: LayerEffectType;
  label: string;
  shortLabel: string;
  category: LayerEffectCategory;
  description: string;
  defaultIntensity: number;
  accent: string;
};

export const EFFECT_CATALOG: EffectCatalogItem[] = [
  {
    type: "radial-blur",
    label: "Radial Blur",
    shortLabel: "Radial",
    category: "blur",
    description: "Zoom atau spin blur dari titik pusat X/Y.",
    defaultIntensity: 45,
    accent: "from-sky-500/40 via-indigo-500/30 to-transparent",
  },
  {
    type: "motion-blur",
    label: "Motion Blur",
    shortLabel: "Motion",
    category: "motion",
    description: "Directional blur searah sudut atau jejak frame-trail.",
    defaultIntensity: 55,
    accent: "from-cyan-500/45 via-blue-500/30 to-transparent",
  },
  {
    type: "gaussian-blur",
    label: "Gaussian Blur",
    shortLabel: "Blur",
    category: "blur",
    description: "Blur halus merata untuk latar atau fokus.",
    defaultIntensity: 35,
    accent: "from-slate-300/35 via-slate-500/20 to-transparent",
  },
  {
    type: "glow",
    label: "Soft Glow",
    shortLabel: "Glow",
    category: "blur",
    description: "Pendaran cahaya lembut bergaya dreamy.",
    defaultIntensity: 50,
    accent: "from-amber-400/45 via-rose-400/25 to-transparent",
  },
  {
    type: "rgb-split",
    label: "RGB Split",
    shortLabel: "RGB",
    category: "glitch",
    description: "Aberasi kromatik pisah kanal merah & biru.",
    defaultIntensity: 45,
    accent: "from-rose-500/45 via-cyan-400/35 to-transparent",
  },
  {
    type: "shake",
    label: "Camera Shake",
    shortLabel: "Shake",
    category: "motion",
    description: "Guncangan kamera handheld dinamis.",
    defaultIntensity: 40,
    accent: "from-orange-500/40 via-amber-500/25 to-transparent",
  },
  {
    type: "vhs",
    label: "VHS Tape",
    shortLabel: "VHS",
    category: "retro",
    description: "Scanlines, noise, dan pergeseran pita retro.",
    defaultIntensity: 55,
    accent: "from-fuchsia-500/40 via-cyan-500/30 to-transparent",
  },
  {
    type: "pixelate",
    label: "Pixelate",
    shortLabel: "Pixel",
    category: "retro",
    description: "Efek mosaik piksel bergaya retro/censor.",
    defaultIntensity: 40,
    accent: "from-emerald-500/40 via-teal-500/25 to-transparent",
  },
  {
    type: "duotone",
    label: "Duotone",
    shortLabel: "Duo",
    category: "color",
    description: "Pemetaan dua warna bayangan & highlight.",
    defaultIntensity: 85,
    accent: "from-violet-500/50 via-amber-400/40 to-transparent",
  },
  {
    type: "posterize",
    label: "Posterize Color",
    shortLabel: "Poster",
    category: "color",
    description: "Pangkas gradasi warna jadi gaya komik/pop.",
    defaultIntensity: 55,
    accent: "from-pink-500/45 via-yellow-400/35 to-transparent",
  },
  {
    type: "vignette",
    label: "Vignette",
    shortLabel: "Vig",
    category: "color",
    description: "Bingkai gelap lembut di sudut layar.",
    defaultIntensity: 55,
    accent: "from-neutral-900/60 via-neutral-700/30 to-transparent",
  },
  {
    type: "grain",
    label: "Film Grain",
    shortLabel: "Grain",
    category: "retro",
    description: "Tekstur bintik film analog bergerak.",
    defaultIntensity: 40,
    accent: "from-stone-400/40 via-stone-600/25 to-transparent",
  },
  {
    type: "flicker",
    label: "Flicker",
    shortLabel: "Flicker",
    category: "motion",
    description: "Kedipan eksposur cepat bergaya proyektor.",
    defaultIntensity: 45,
    accent: "from-yellow-300/45 via-zinc-500/25 to-transparent",
  },
  {
    type: "flash",
    label: "Flash Pulse",
    shortLabel: "Flash",
    category: "motion",
    description: "Kilatan putih terang berulang untuk transisi.",
    defaultIntensity: 50,
    accent: "from-white/55 via-sky-200/30 to-transparent",
  },
];

export function createDefaultEffect(type: LayerEffectType, id?: string): LayerEffect {
  const item = EFFECT_CATALOG.find((e) => e.type === type);
  return {
    id: id ?? `fx_${type}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    enabled: true,
    intensity: item?.defaultIntensity ?? 50,
    ...(type === "radial-blur" ? { mode: "zoom" as RadialBlurMode, centerX: 0.5, centerY: 0.5 } : {}),
    ...(type === "motion-blur"
      ? { motionBlurMode: "directional" as MotionBlurMode, angle: 0, trailLength: 4, trailDecay: 0.62 }
      : {}),
    ...(type === "duotone" ? { colorA: "#1e1b4b", colorB: "#f59e0b" } : {}),
    ...(type === "posterize" ? { levels: 5 } : {}),
    ...(type === "shake" || type === "flicker" || type === "vhs" || type === "flash" ? { speed: 1 } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/* Cloud-Synced SFX Bookmarks (metadata only; no audio blobs stored)           */
/* -------------------------------------------------------------------------- */

export type SfxCategory = "transition" | "ui" | "impact" | "glitch" | "custom";

export type SfxBookmark = {
  id: string;
  ownerId: string;
  label: string;
  category: SfxCategory;
  source: "builtin" | "upload";
  builtinId?: string;
  assetId?: string;
  url?: string;
  duration: number;
  createdAt: number;
  updatedAt: number;
};

/* -------------------------------------------------------------------------- */
/* Keyframeable Blur (Shared for Text, Image/Sticker, and Video Clips)         */
/* -------------------------------------------------------------------------- */

export type BlurKeyframe = {
  id: string;
  /** Time in seconds relative to the full timeline. */
  time: number;
  /** Blur radius in px at 1080 base (0..60). */
  blur: number;
  easing?: KeyframeEasing;
  bezier?: BezierCurve;
};

export function sortBlurKeyframes(keyframes?: BlurKeyframe[]): BlurKeyframe[] {
  if (!Array.isArray(keyframes) || !keyframes.length) return [];
  return [...keyframes]
    .filter((kf) => kf && Number.isFinite(kf.time))
    .sort((a, b) => a.time - b.time);
}

/** Sample interpolated Gaussian blur radius (px at 1080 base) at a timeline timestamp. */
export function sampleBlurAt(
  baseBlur: number | undefined,
  keyframes: BlurKeyframe[] | undefined,
  time: number,
): number {
  const fallback = Math.max(0, Math.min(60, finiteNum(baseBlur, 0)));
  const sorted = sortBlurKeyframes(keyframes);
  if (!sorted.length) return fallback;
  const t = finiteNum(time, 0);
  if (t <= sorted[0].time || sorted.length === 1) {
    return Math.max(0, Math.min(60, finiteNum(sorted[0].blur, fallback)));
  }
  const last = sorted[sorted.length - 1];
  if (t >= last.time) {
    return Math.max(0, Math.min(60, finiteNum(last.blur, fallback)));
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.time && t <= b.time) {
      const span = b.time - a.time;
      if (span <= 0.0001) return Math.max(0, Math.min(60, finiteNum(b.blur, fallback)));
      const p = applyEasing((t - a.time) / span, b.easing ?? "ease-in-out", b.bezier);
      const ba = finiteNum(a.blur, fallback);
      const bb = finiteNum(b.blur, fallback);
      return Math.max(0, Math.min(60, ba + (bb - ba) * p));
    }
  }
  return fallback;
}

/* -------------------------------------------------------------------------- */
/* Free Layering Multi-Track Timeline (Video, Image/Sticker & Text Tracks)     */
/* -------------------------------------------------------------------------- */

export type TrackKind = "video" | "overlay" | "text";

export type TrackDescriptor = {
  id: string;
  kind: TrackKind;
  label: string;
  hidden?: boolean;
};

export const PRIMARY_VIDEO_TRACK_ID = "video:0";
export const PRIMARY_OVERLAY_TRACK_ID = "overlay:0";
export const PRIMARY_TEXT_TRACK_ID = "text:0";

/** Bottom-to-top default track stack (matches legacy fixed render order 1:1). */
export const DEFAULT_TRACKS: TrackDescriptor[] = [
  { id: PRIMARY_VIDEO_TRACK_ID, kind: "video", label: "V1" },
  { id: PRIMARY_OVERLAY_TRACK_ID, kind: "overlay", label: "IMG" },
  { id: PRIMARY_TEXT_TRACK_ID, kind: "text", label: "T1" },
];

/** Ensures the track list always includes the 3 primary tracks without duplicates. */
export function normalizeTracks(tracks?: TrackDescriptor[] | null): TrackDescriptor[] {
  const base = Array.isArray(tracks) ? tracks.filter((t) => Boolean(t && t.id && t.kind)) : [];
  const seen = new Set<string>();
  const out: TrackDescriptor[] = [];
  for (const t of base) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  for (const def of DEFAULT_TRACKS) {
    if (!seen.has(def.id)) {
      seen.add(def.id);
      if (def.id === PRIMARY_VIDEO_TRACK_ID) out.unshift({ ...def });
      else out.push({ ...def });
    }
  }
  return out;
}

/** Video clip placed freely on an extra stacked video track (V2, V3, ...). */
export type FreeVideoClip = {
  id: string;
  trackId: string;
  asset: MediaAsset;
  /** Timeline start time in seconds. */
  start: number;
  trimStart: number;
  trimEnd: number;
  speed?: number;
  volume?: number;
  muted?: boolean;
  flipH?: boolean;
  flipV?: boolean;
  rotate?: 0 | 90 | 180 | 270;
  zoom?: number;
  /** Opacity 0..1 (defaults to 1). */
  opacity?: number;
  blur?: number;
  blurKeyframes?: BlurKeyframe[];
  transformKeyframes?: TransformKeyframe[];
  effects?: LayerEffect[];
  posterizeFps?: PosterizeFps;
};

export function freeVideoClipLength(clip: FreeVideoClip): number {
  const spd = Number.isFinite(clip.speed ?? 1) ? Math.max(0.5, Math.min(2, clip.speed ?? 1)) : 1;
  return Math.max(0.05, (clip.trimEnd - clip.trimStart) / spd);
}



