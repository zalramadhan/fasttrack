export type StickerItem = {
  id: string;
  name: string;
  category: "promo" | "badge" | "arrow";
  aspect: number; // width / height
  baseSize: number; // fraction of min(canvasW, canvasH)
  src: string;
};

function svgUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

export const BUILTIN_STICKERS: StickerItem[] = [
  {
    id: "sale-pill",
    name: "SALE",
    category: "promo",
    aspect: 2.2,
    baseSize: 0.34,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 100">
      <rect x="6" y="10" width="208" height="80" rx="40" fill="#ff3b30"/>
      <rect x="12" y="16" width="196" height="68" rx="34" fill="none" stroke="#fff" stroke-opacity="0.45" stroke-width="3" stroke-dasharray="10 7"/>
      <text x="110" y="64" text-anchor="middle" font-family="Arial Black, Inter, sans-serif" font-weight="900" font-size="44" letter-spacing="4" fill="#fff">SALE</text>
    </svg>`),
  },
  {
    id: "fifty-off",
    name: "50% OFF",
    category: "promo",
    aspect: 1.0,
    baseSize: 0.28,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180">
      <path d="M90 8l17 20 26-7 6 26 26 7-7 26 16 21-16 21 7 26-26 7-6 26-26-7-17 20-17-20-26 7-6-26-26-7 7-26L6 101l16-21-7-26 26-7 6-26 26 7z" fill="#c3f36b" stroke="#0b0b0c" stroke-width="5"/>
      <text x="90" y="88" text-anchor="middle" font-family="Arial Black, Inter, sans-serif" font-weight="900" font-size="48" fill="#0b0b0c">50%</text>
      <text x="90" y="124" text-anchor="middle" font-family="Arial Black, Inter, sans-serif" font-weight="900" font-size="28" letter-spacing="2" fill="#0b0b0c">OFF</text>
    </svg>`),
  },
  {
    id: "new-badge",
    name: "NEW",
    category: "promo",
    aspect: 2.0,
    baseSize: 0.28,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
      <rect x="8" y="14" width="184" height="72" rx="18" fill="#c3f36b" stroke="#0b0b0c" stroke-width="5"/>
      <text x="100" y="65" text-anchor="middle" font-family="Arial Black, Inter, sans-serif" font-weight="900" font-size="44" letter-spacing="4" fill="#0b0b0c">NEW</text>
    </svg>`),
  },
  {
    id: "hot-deal",
    name: "HOT",
    category: "promo",
    aspect: 2.0,
    baseSize: 0.28,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
      <rect x="8" y="14" width="184" height="72" rx="36" fill="#ff7a00"/>
      <text x="100" y="65" text-anchor="middle" font-family="Arial Black, Inter, sans-serif" font-weight="900" font-size="44" letter-spacing="3" fill="#fff">HOT</text>
    </svg>`),
  },
  {
    id: "free-ship",
    name: "FREE SHIP",
    category: "promo",
    aspect: 2.8,
    baseSize: 0.42,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 100">
      <rect x="6" y="14" width="268" height="72" rx="16" fill="#00b894" stroke="#fff" stroke-width="4"/>
      <text x="140" y="63" text-anchor="middle" font-family="Arial Black, Inter, sans-serif" font-weight="900" font-size="34" letter-spacing="2" fill="#fff">FREE SHIP</text>
    </svg>`),
  },
  {
    id: "top-pick",
    name: "TOP PICK",
    category: "badge",
    aspect: 2.5,
    baseSize: 0.36,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 100">
      <rect x="6" y="14" width="238" height="72" rx="18" fill="#111113" stroke="#facc15" stroke-width="5"/>
      <text x="125" y="63" text-anchor="middle" font-family="Arial Black, Inter, sans-serif" font-weight="900" font-size="33" letter-spacing="2" fill="#facc15">★ TOP PICK</text>
    </svg>`),
  },
  {
    id: "verified",
    name: "Verified",
    category: "badge",
    aspect: 1.0,
    baseSize: 0.2,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
      <path d="M60 8l13 10 17-2 6 16 15 9-4 17 8 15-12 12-1 17-17 4-10 13-15-6-15 6-10-13-17-4-1-17-12-12 8-15-4-17 15-9 6-16 17 2z" fill="#38bdf8"/>
      <path d="M38 61l14 14 30-31" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`),
  },
  {
    id: "heart-badge",
    name: "Heart",
    category: "badge",
    aspect: 1.0,
    baseSize: 0.22,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
      <path d="M60 102C55 98 14 68 14 40c0-15 12-26 26-26 9 0 16 5 20 12 4-7 11-12 20-12 14 0 26 11 26 26 0 28-41 58-46 62z" fill="#ff3b6b" stroke="#fff" stroke-width="5"/>
    </svg>`),
  },
  {
    id: "five-star",
    name: "5 Stars",
    category: "badge",
    aspect: 3.6,
    baseSize: 0.42,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 100">
      <rect x="6" y="14" width="348" height="72" rx="36" fill="#0b0b0c" fill-opacity="0.82"/>
      <g fill="#facc15" transform="translate(28, 22)">
        <path d="M28 2l7.6 15.4 17 2.5-12.3 12 2.9 17L28 40.9 12.8 48.9l2.9-17L3.4 19.9l17-2.5z"/>
        <path d="M90 2l7.6 15.4 17 2.5-12.3 12 2.9 17L90 40.9 74.8 48.9l2.9-17-12.3-12 17-2.5z"/>
        <path d="M152 2l7.6 15.4 17 2.5-12.3 12 2.9 17L152 40.9 136.8 48.9l2.9-17-12.3-12 17-2.5z"/>
        <path d="M214 2l7.6 15.4 17 2.5-12.3 12 2.9 17L214 40.9 198.8 48.9l2.9-17-12.3-12 17-2.5z"/>
        <path d="M276 2l7.6 15.4 17 2.5-12.3 12 2.9 17L276 40.9 260.8 48.9l2.9-17-12.3-12 17-2.5z"/>
      </g>
    </svg>`),
  },
  {
    id: "arrow-right",
    name: "Arrow",
    category: "arrow",
    aspect: 1.8,
    baseSize: 0.28,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100">
      <path d="M14 38h92V16l60 34-60 34V62H14z" fill="#c3f36b" stroke="#0b0b0c" stroke-width="6" stroke-linejoin="round"/>
    </svg>`),
  },
  {
    id: "arrow-down",
    name: "Point Down",
    category: "arrow",
    aspect: 1.0,
    baseSize: 0.22,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <path d="M36 10h28v44h22L50 92 14 54h22z" fill="#facc15" stroke="#0b0b0c" stroke-width="5" stroke-linejoin="round"/>
    </svg>`),
  },
  {
    id: "best-seller",
    name: "BEST SELLER",
    category: "badge",
    aspect: 2.8,
    baseSize: 0.42,
    src: svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 100">
      <rect x="6" y="14" width="268" height="72" rx="14" fill="#ef4444" stroke="#fff" stroke-width="4"/>
      <text x="140" y="62" text-anchor="middle" font-family="Arial Black, Inter, sans-serif" font-weight="900" font-size="29" letter-spacing="1.5" fill="#fff">BEST SELLER</text>
    </svg>`),
  },
];
