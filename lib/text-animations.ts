import type { TextAnimation } from "./types";

export type AnimationCategory = "reveal" | "motion" | "glitch";

export type TypeAnimation = {
  value: TextAnimation;
  label: string;
  short: string;
  category: AnimationCategory;
  loop?: boolean;
};

/** Full catalog of canvas text animations, categorized for compact filtering. */
export const TYPE_ANIMATIONS: TypeAnimation[] = [
  // Reveal & Karaoke
  { value: "line-mask", label: "Line Mask Rise", short: "Line Rise", category: "reveal" },
  { value: "word-mask", label: "Word Mask Rise", short: "Word Rise", category: "reveal" },
  { value: "wipe-left", label: "Wipe Left", short: "Wipe L", category: "reveal" },
  { value: "wipe-right", label: "Wipe Right", short: "Wipe R", category: "reveal" },
  { value: "split-open", label: "Split Open", short: "Split Open", category: "reveal" },
  { value: "karaoke-highlight", label: "Karaoke Fill", short: "Karaoke", category: "reveal" },
  { value: "highlight-box", label: "Highlight Box", short: "Highlight", category: "reveal" },
  { value: "typewriter", label: "Typewriter", short: "Typewriter", category: "reveal" },
  { value: "caret-sweep", label: "Caret Sweep", short: "Sweep", category: "reveal" },
  { value: "gradient-sheen", label: "Gradient Sheen", short: "Sheen", category: "reveal" },

  // Motion
  { value: "bounce-in", label: "Bounce In", short: "Bounce", category: "motion" },
  { value: "elastic-pop", label: "Elastic Pop", short: "Elastic", category: "motion" },
  { value: "zoom-in", label: "Zoom In", short: "Zoom In", category: "motion" },
  { value: "zoom-out", label: "Zoom Out", short: "Zoom Out", category: "motion" },
  { value: "blur-in", label: "Blur Focus", short: "Blur", category: "motion" },
  { value: "drop-in", label: "Drop In", short: "Drop", category: "motion" },
  { value: "spin-in", label: "Spin In", short: "Spin", category: "motion" },
  { value: "swing-in", label: "Swing In", short: "Swing In", category: "motion" },
  { value: "slide-left", label: "Slide Left", short: "Slide L", category: "motion" },
  { value: "slide-right", label: "Slide Right", short: "Slide R", category: "motion" },
  { value: "slide-down", label: "Slide Down", short: "Slide D", category: "motion" },
  { value: "word-pop", label: "Word Pop", short: "Word Pop", category: "motion" },
  { value: "char-stagger", label: "Char Stagger", short: "Char Rise", category: "motion" },
  { value: "letter-wave", label: "Letter Wave", short: "Wave", category: "motion" },
  { value: "flip", label: "Flip 3D", short: "Flip 3D", category: "motion" },
  { value: "echo", label: "Echo Stack", short: "Echo", category: "motion" },

  // Glitch & Energy
  { value: "rgb-split", label: "Chromatic Split", short: "RGB Split", category: "glitch" },
  { value: "vhs", label: "VHS Skew", short: "VHS Skew", category: "glitch" },
  { value: "slice-shift", label: "Slice Shift", short: "Slice", category: "glitch" },
  { value: "shatter", label: "Character Shatter", short: "Shatter", category: "glitch" },
  { value: "scramble", label: "Scramble Decode", short: "Scramble", category: "glitch" },
  { value: "neon", label: "Neon Flicker", short: "Neon", category: "glitch" },
  { value: "glow-pulse", label: "Glow Pulse", short: "Glow", category: "glitch" },

  // Continuous Loops
  { value: "pulse", label: "Pulse", short: "Pulse", category: "motion", loop: true },
  { value: "float", label: "Float", short: "Float", category: "motion", loop: true },
  { value: "heartbeat", label: "Heartbeat", short: "Heartbeat", category: "motion", loop: true },
  { value: "swing", label: "Swing", short: "Swing", category: "motion", loop: true },
  { value: "jiggle", label: "Jiggle", short: "Jiggle", category: "motion", loop: true },
  { value: "shake", label: "Shake", short: "Shake", category: "glitch", loop: true },
  { value: "blink", label: "Blink", short: "Blink", category: "glitch", loop: true },
  { value: "vertical-ticker", label: "Vertical Ticker", short: "V-Ticker", category: "reveal", loop: true },
  { value: "marquee", label: "Infinite Marquee", short: "Marquee", category: "reveal", loop: true },
  { value: "diagonal-ticker", label: "Diagonal Ticker", short: "Diag Tick", category: "reveal", loop: true },
];

export const TYPE_EFFECTS: ReadonlySet<TextAnimation> = new Set(
  TYPE_ANIMATIONS.map((item) => item.value),
);

export const LOOP_EFFECTS: ReadonlySet<TextAnimation> = new Set(
  TYPE_ANIMATIONS.filter((item) => item.loop).map((item) => item.value),
);

export const TICKER_EFFECTS: ReadonlySet<TextAnimation> = new Set([
  "vertical-ticker",
  "marquee",
  "diagonal-ticker",
]);

export function isLoopEffect(effect: TextAnimation) {
  return LOOP_EFFECTS.has(effect);
}

export function isTickerEffect(effect: TextAnimation) {
  return TICKER_EFFECTS.has(effect);
}
