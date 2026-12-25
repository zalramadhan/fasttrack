export const ADMIN_EMAIL = "basicstudioindonesia@gmail.com";
export const DEFAULT_LIFETIME_PRICE = 49000;

export const VALIDATION_LIMITS = {
  ID_MAX: 128,
  EMAIL_MAX: 254,
  NAME_MAX: 120,
  WHATSAPP_MAX: 40,
  ORDER_CODE_MAX: 12,
  ORDER_NOTE_MAX: 300,
  SHOPEE_URL_MAX: 500,
  WHATSAPP_NUMBER_MAX: 24,
  AUDIT_ACTION_MAX: 80,
  AUDIT_DETAIL_MAX: 500,
  MAX_CLIPS: 6,
  MAX_LAYERS: 50,
  MAX_OVERLAYS: 30,
  MAX_SFX_CLIPS: 40,
  MAX_ADJUSTMENT_LAYERS: 25,
  MAX_PRESETS: 100,
  PRESET_NAME_MAX: 40,
  MAX_SFX_BOOKMARKS: 100,
  SFX_BOOKMARK_LABEL_MAX: 60,
  SFX_CATEGORY_MAX: 24,
  MAX_TRACKS: 20,
  MAX_EXTRA_VIDEO_CLIPS: 12,
} as const;

export const VALIDATION_PATTERNS = {
  ID: /^[a-zA-Z0-9_\-]+$/,
  ORDER_CODE: /^FT-[A-Z2-9]{6}$/,
  DIGITS_ONLY: /^[0-9]*$/,
  HTTP_URL: /^https?:\/\/.+/,
} as const;

export function sanitizeString(value: unknown, maxLen: number): string {
  return String(value ?? "").trim().slice(0, maxLen);
}

export function sanitizeOrderNote(value: unknown): string {
  return sanitizeString(value, VALIDATION_LIMITS.ORDER_NOTE_MAX);
}

export function sanitizeWhatsapp(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").slice(0, VALIDATION_LIMITS.WHATSAPP_NUMBER_MAX);
}

export function generateOrderCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const body = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `FT-${body}`;
}

export function isSafeHttpUrl(raw: string): boolean {
  if (!raw) return true;
  if (raw.length > VALIDATION_LIMITS.SHOPEE_URL_MAX) return false;
  if (!VALIDATION_PATTERNS.HTTP_URL.test(raw)) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function buildWhatsAppOrderUrl(input: {
  whatsappNumber: string;
  email: string;
  code: string;
  amount: number;
}): string | null {
  const cleanNumber = sanitizeWhatsapp(input.whatsappNumber);
  if (!cleanNumber) return null;
  const price = new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(input.amount);
  const message = [
    "Halo admin fasttrack, saya mau beli akses lifetime.",
    `Email: ${input.email}`,
    `Kode order: ${input.code}`,
    `Harga: ${price}`,
    "Saya akan kirim bukti pembayaran di chat ini.",
  ].join("\n");
  return `https://wa.me/${cleanNumber}?text=${encodeURIComponent(message)}`;
}
