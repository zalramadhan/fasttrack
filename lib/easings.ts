/**
 * Original higher-order easing curve library supporting 10 standard families
 * (In, Out, InOut = 30 curves), plus Linear, Hold (Step), and Custom Bézier.
 */

export type EasingFamilyId =
  | "sine"
  | "quad"
  | "cubic"
  | "quart"
  | "quint"
  | "expo"
  | "circ"
  | "back"
  | "elastic"
  | "bounce";

export type EasingVariant = "in" | "out" | "inOut";

export type EasingsNetName =
  | "easeInSine" | "easeOutSine" | "easeInOutSine"
  | "easeInQuad" | "easeOutQuad" | "easeInOutQuad"
  | "easeInCubic" | "easeOutCubic" | "easeInOutCubic"
  | "easeInQuart" | "easeOutQuart" | "easeInOutQuart"
  | "easeInQuint" | "easeOutQuint" | "easeInOutQuint"
  | "easeInExpo" | "easeOutExpo" | "easeInOutExpo"
  | "easeInCirc" | "easeOutCirc" | "easeInOutCirc"
  | "easeInBack" | "easeOutBack" | "easeInOutBack"
  | "easeInElastic" | "easeOutElastic" | "easeInOutElastic"
  | "easeInBounce" | "easeOutBounce" | "easeInOutBounce";

export type LegacyEasingName =
  | "ease-in"
  | "ease-out"
  | "ease-in-out"
  | "cubic"
  | "sine"
  | "expo-in"
  | "expo-out"
  | "circ-in-out"
  | "anticipate"
  | "back-out"
  | "back-in-out"
  | "spring"
  | "bounce";

export type CurveEasing = EasingsNetName | "linear" | "hold" | "custom" | LegacyEasingName;

export type CubicHandles = [number, number, number, number];

type EasingFn = (progress: number) => number;

const invertCurve = (fn: EasingFn): EasingFn => (t) => 1 - fn(1 - t);

const mirrorCurve = (fn: EasingFn): EasingFn => (t) =>
  t < 0.5 ? fn(t * 2) * 0.5 : 1 - fn((1 - t) * 2) * 0.5;

const polyIn = (deg: number): EasingFn => (t) => Math.pow(t, deg);

const sineIn: EasingFn = (t) => 1 - Math.cos(t * Math.PI * 0.5);

const expoIn: EasingFn = (t) => (t <= 0 ? 0 : Math.pow(2, 10 * t - 10));

const circIn: EasingFn = (t) => 1 - Math.sqrt(Math.max(0, 1 - t * t));

const BACK_AMOUNT = 1.7;
const backIn: EasingFn = (t) => (BACK_AMOUNT + 1) * t * t * t - BACK_AMOUNT * t * t;

const elasticIn: EasingFn = (t) => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const freq = (2 * Math.PI) / 3;
  return -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 10.75) * freq);
};

// Damped three-bounce contact profile (returns 0..1).
const bounceOut: EasingFn = (t) => {
  const k = 7.5625;
  const s = 2.75;
  if (t < 1 / s) return k * t * t;
  if (t < 2 / s) {
    const u = t - 1.5 / s;
    return k * u * u + 0.75;
  }
  if (t < 2.5 / s) {
    const u = t - 2.25 / s;
    return k * u * u + 0.9375;
  }
  const u = t - 2.625 / s;
  return k * u * u + 0.984375;
};

const bounceIn: EasingFn = invertCurve(bounceOut);

const BASE_IN_MAP: Record<EasingFamilyId, EasingFn> = {
  sine: sineIn,
  quad: polyIn(2),
  cubic: polyIn(3),
  quart: polyIn(4),
  quint: polyIn(5),
  expo: expoIn,
  circ: circIn,
  back: backIn,
  elastic: elasticIn,
  bounce: bounceIn,
};

const EVALUATORS: Record<EasingsNetName, EasingFn> = {
  easeInSine: BASE_IN_MAP.sine,
  easeOutSine: invertCurve(BASE_IN_MAP.sine),
  easeInOutSine: mirrorCurve(BASE_IN_MAP.sine),

  easeInQuad: BASE_IN_MAP.quad,
  easeOutQuad: invertCurve(BASE_IN_MAP.quad),
  easeInOutQuad: mirrorCurve(BASE_IN_MAP.quad),

  easeInCubic: BASE_IN_MAP.cubic,
  easeOutCubic: invertCurve(BASE_IN_MAP.cubic),
  easeInOutCubic: mirrorCurve(BASE_IN_MAP.cubic),

  easeInQuart: BASE_IN_MAP.quart,
  easeOutQuart: invertCurve(BASE_IN_MAP.quart),
  easeInOutQuart: mirrorCurve(BASE_IN_MAP.quart),

  easeInQuint: BASE_IN_MAP.quint,
  easeOutQuint: invertCurve(BASE_IN_MAP.quint),
  easeInOutQuint: mirrorCurve(BASE_IN_MAP.quint),

  easeInExpo: BASE_IN_MAP.expo,
  easeOutExpo: invertCurve(BASE_IN_MAP.expo),
  easeInOutExpo: mirrorCurve(BASE_IN_MAP.expo),

  easeInCirc: BASE_IN_MAP.circ,
  easeOutCirc: invertCurve(BASE_IN_MAP.circ),
  easeInOutCirc: mirrorCurve(BASE_IN_MAP.circ),

  easeInBack: BASE_IN_MAP.back,
  easeOutBack: invertCurve(BASE_IN_MAP.back),
  easeInOutBack: mirrorCurve(BASE_IN_MAP.back),

  easeInElastic: BASE_IN_MAP.elastic,
  easeOutElastic: invertCurve(BASE_IN_MAP.elastic),
  easeInOutElastic: mirrorCurve(BASE_IN_MAP.elastic),

  easeInBounce: bounceIn,
  easeOutBounce: bounceOut,
  easeInOutBounce: mirrorCurve(bounceIn),
};

export type EasingFamilyRow = {
  family: EasingFamilyId;
  title: string;
  items: [EasingsNetName, EasingsNetName, EasingsNetName];
  analytic?: boolean;
};

export const EASING_FAMILIES: EasingFamilyRow[] = [
  { family: "sine", title: "Sine", items: ["easeInSine", "easeOutSine", "easeInOutSine"] },
  { family: "quad", title: "Quad", items: ["easeInQuad", "easeOutQuad", "easeInOutQuad"] },
  { family: "cubic", title: "Cubic", items: ["easeInCubic", "easeOutCubic", "easeInOutCubic"] },
  { family: "quart", title: "Quart", items: ["easeInQuart", "easeOutQuart", "easeInOutQuart"] },
  { family: "quint", title: "Quint", items: ["easeInQuint", "easeOutQuint", "easeInOutQuint"] },
  { family: "expo", title: "Expo", items: ["easeInExpo", "easeOutExpo", "easeInOutExpo"] },
  { family: "circ", title: "Circ", items: ["easeInCirc", "easeOutCirc", "easeInOutCirc"] },
  { family: "back", title: "Back", items: ["easeInBack", "easeOutBack", "easeInOutBack"] },
  { family: "elastic", title: "Elastic", items: ["easeInElastic", "easeOutElastic", "easeInOutElastic"], analytic: true },
  { family: "bounce", title: "Bounce", items: ["easeInBounce", "easeOutBounce", "easeInOutBounce"], analytic: true },
];

export const ANALYTIC_EASINGS: ReadonlySet<string> = new Set([
  "easeInElastic",
  "easeOutElastic",
  "easeInOutElastic",
  "easeInBounce",
  "easeOutBounce",
  "easeInOutBounce",
  "spring",
  "bounce",
]);

/** Symmetric helper handles used as editable starting anchors in the curve graph. */
export const DEFAULT_HANDLES_BY_FAMILY: Partial<Record<EasingFamilyId, [CubicHandles, CubicHandles, CubicHandles]>> = {
  sine: [[0.15, 0, 0.4, 0], [0.6, 1, 0.85, 1], [0.37, 0, 0.63, 1]],
  quad: [[0.2, 0, 0.5, 0], [0.5, 1, 0.8, 1], [0.45, 0, 0.55, 1]],
  cubic: [[0.32, 0, 0.67, 0], [0.33, 1, 0.68, 1], [0.65, 0, 0.35, 1]],
  quart: [[0.5, 0, 0.75, 0], [0.25, 1, 0.5, 1], [0.76, 0, 0.24, 1]],
  quint: [[0.64, 0, 0.78, 0], [0.22, 1, 0.36, 1], [0.83, 0, 0.17, 1]],
  expo: [[0.7, 0, 0.84, 0], [0.16, 1, 0.3, 1], [0.87, 0, 0.13, 1]],
  circ: [[0.55, 0, 1, 0.45], [0, 0.55, 0.45, 1], [0.85, 0, 0.15, 1]],
  back: [[0.36, 0, 0.66, -0.5], [0.34, 1.5, 0.64, 1], [0.68, -0.55, 0.27, 1.55]],
};

export function buildHandlePresetMap(): Partial<Record<CurveEasing, CubicHandles>> {
  const out: Partial<Record<CurveEasing, CubicHandles>> = {
    linear: [0, 0, 1, 1],
  };
  for (const row of EASING_FAMILIES) {
    const trio = DEFAULT_HANDLES_BY_FAMILY[row.family];
    if (!trio) continue;
    out[row.items[0]] = trio[0];
    out[row.items[1]] = trio[1];
    out[row.items[2]] = trio[2];
  }
  return out;
}

export const LEGACY_EASING_ALIAS: Record<LegacyEasingName, EasingsNetName> = {
  "ease-in": "easeInQuad",
  "ease-out": "easeOutQuad",
  "ease-in-out": "easeInOutQuad",
  cubic: "easeInOutCubic",
  sine: "easeInOutSine",
  "expo-in": "easeInExpo",
  "expo-out": "easeOutExpo",
  "circ-in-out": "easeInOutCirc",
  anticipate: "easeInBack",
  "back-out": "easeOutBack",
  "back-in-out": "easeInOutBack",
  spring: "easeOutElastic",
  bounce: "easeOutBounce",
};

export function normalizeEasingName(name?: CurveEasing | null): EasingsNetName | "linear" | "hold" | "custom" {
  if (!name) return "easeInOutCubic";
  if (name === "linear" || name === "hold" || name === "custom") return name;
  if (name in LEGACY_EASING_ALIAS) {
    return LEGACY_EASING_ALIAS[name as LegacyEasingName];
  }
  if (name in EVALUATORS) return name as EasingsNetName;
  return "easeInOutCubic";
}

export function evaluateNamedEasing(name: CurveEasing, t: number): number {
  const canon = normalizeEasingName(name);
  if (canon === "linear") return t;
  if (canon === "hold") return t >= 1 ? 1 : 0;
  const fn = EVALUATORS[canon as EasingsNetName];
  return fn ? fn(t) : t;
}

export function formatEasingLabel(name?: CurveEasing | null): string {
  const canon = normalizeEasingName(name);
  if (canon === "linear") return "Linear";
  if (canon === "hold") return "Hold (Step)";
  if (canon === "custom") return "Custom Bézier";
  return canon;
}

export function shortEasingVariant(name: EasingsNetName): string {
  if (name.startsWith("easeInOut")) return "InOut";
  if (name.startsWith("easeOut")) return "Out";
  return "In";
}
