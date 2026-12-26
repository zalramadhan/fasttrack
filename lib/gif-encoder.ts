// Self-contained pure-TypeScript GIF89a animated GIF encoder.
// Zero external dependencies, zero WASM downloads, works offline in every browser.

type Rgb = [number, number, number];

class ByteWriter {
  private buf: number[] = [];

  writeByte(b: number) {
    this.buf.push(b & 0xff);
  }

  writeShort(v: number) {
    this.buf.push(v & 0xff, (v >> 8) & 0xff);
  }

  writeBytes(bytes: ArrayLike<number>) {
    for (let i = 0; i < bytes.length; i++) {
      this.buf.push(bytes[i] & 0xff);
    }
  }

  writeString(s: string) {
    for (let i = 0; i < s.length; i++) {
      this.buf.push(s.charCodeAt(i) & 0xff);
    }
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.buf);
  }
}

/**
 * Builds a 256-color palette from RGBA pixels using sampled median-cut quantization.
 */
function buildMedianCutPalette(rgba: Uint8ClampedArray, maxColors = 256): Rgb[] {
  const totalPixels = Math.floor(rgba.length / 4);
  const stride = Math.max(1, Math.floor(totalPixels / 12000));
  const samples: Rgb[] = [];
  for (let i = 0; i < totalPixels; i += stride) {
    const p = i * 4;
    samples.push([rgba[p], rgba[p + 1], rgba[p + 2]]);
  }
  if (!samples.length) return [[0, 0, 0]];

  const buckets: Rgb[][] = [samples];
  while (buckets.length < maxColors) {
    let splitIdx = -1;
    let bestRange = -1;
    let splitChannel: 0 | 1 | 2 = 0;

    for (let i = 0; i < buckets.length; i++) {
      const b = buckets[i];
      if (b.length < 2) continue;
      let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
      for (let j = 0; j < b.length; j++) {
        const px = b[j];
        if (px[0] < rMin) rMin = px[0];
        if (px[0] > rMax) rMax = px[0];
        if (px[1] < gMin) gMin = px[1];
        if (px[1] > gMax) gMax = px[1];
        if (px[2] < bMin) bMin = px[2];
        if (px[2] > bMax) bMax = px[2];
      }
      const rRange = rMax - rMin;
      const gRange = gMax - gMin;
      const bRange = bMax - bMin;
      const maxR = Math.max(rRange, gRange, bRange);
      if (maxR > bestRange) {
        bestRange = maxR;
        splitIdx = i;
        splitChannel = rRange >= gRange && rRange >= bRange ? 0 : gRange >= bRange ? 1 : 2;
      }
    }

    if (splitIdx === -1 || bestRange === 0) break;
    const bucket = buckets.splice(splitIdx, 1)[0];
    bucket.sort((a, b) => a[splitChannel] - b[splitChannel]);
    const mid = bucket.length >> 1;
    buckets.push(bucket.slice(0, mid), bucket.slice(mid));
  }

  const palette: Rgb[] = buckets.map((b) => {
    let r = 0, g = 0, bl = 0;
    for (let i = 0; i < b.length; i++) {
      r += b[i][0];
      g += b[i][1];
      bl += b[i][2];
    }
    const len = Math.max(1, b.length);
    return [Math.round(r / len), Math.round(g / len), Math.round(bl / len)];
  });

  while (palette.length < maxColors) {
    palette.push([0, 0, 0]);
  }
  return palette.slice(0, maxColors);
}

/**
 * Maps RGBA pixels to nearest palette indices with a fast 5-bit RGB lookup cache.
 */
function quantizePixels(rgba: Uint8ClampedArray, palette: Rgb[]): Uint8Array {
  const count = Math.floor(rgba.length / 4);
  const out = new Uint8Array(count);
  const cache = new Int16Array(32 * 32 * 32).fill(-1);
  const palLen = palette.length;

  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let idx = cache[key];
    if (idx === -1) {
      let bestDist = Infinity;
      let bestIdx = 0;
      for (let j = 0; j < palLen; j++) {
        const c = palette[j];
        const dr = r - c[0];
        const dg = g - c[1];
        const db = b - c[2];
        const dist = dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = j;
        }
      }
      idx = bestIdx;
      cache[key] = idx;
    }
    out[i] = idx;
  }
  return out;
}

/**
 * Standard GIF LZW image-data encoder with sub-block packing.
 */
function writeLzwData(out: ByteWriter, indices: Uint8Array, minCodeSize = 8): void {
  const clearCode = 1 << minCodeSize;
  const eofCode = clearCode + 1;
  out.writeByte(minCodeSize);

  const subBlock: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;

  const flushSubBlock = () => {
    if (!subBlock.length) return;
    out.writeByte(subBlock.length);
    out.writeBytes(subBlock);
    subBlock.length = 0;
  };

  const emitCode = (code: number, size: number) => {
    bitBuffer |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      subBlock.push(bitBuffer & 0xff);
      if (subBlock.length === 255) flushSubBlock();
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  };

  const MAX_CODE = 4096;
  const TABLE_SIZE = 5003;
  const hashKey = new Int32Array(TABLE_SIZE);
  const hashVal = new Int16Array(TABLE_SIZE);

  const clearTable = () => {
    hashKey.fill(-1);
  };

  let codeSize = minCodeSize + 1;
  let nextCode = eofCode + 1;
  clearTable();
  emitCode(clearCode, codeSize);

  if (indices.length > 0) {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const combined = (prefix << 8) | k;
      let h = (combined * 2654435761) >>> 0;
      h %= TABLE_SIZE;
      let found = false;
      while (hashKey[h] !== -1) {
        if (hashKey[h] === combined) {
          prefix = hashVal[h];
          found = true;
          break;
        }
        h = (h + 1) % TABLE_SIZE;
      }
      if (!found) {
        emitCode(prefix, codeSize);
        if (nextCode < MAX_CODE) {
          hashKey[h] = combined;
          hashVal[h] = nextCode;
          if (nextCode === 1 << codeSize && codeSize < 12) {
            codeSize++;
          }
          nextCode++;
        } else {
          emitCode(clearCode, codeSize);
          clearTable();
          codeSize = minCodeSize + 1;
          nextCode = eofCode + 1;
        }
        prefix = k;
      }
    }
    emitCode(prefix, codeSize);
  }

  emitCode(eofCode, codeSize);
  if (bitCount > 0) {
    subBlock.push(bitBuffer & 0xff);
  }
  flushSubBlock();
  out.writeByte(0); // block terminator
}

export class AnimatedGifEncoder {
  private readonly width: number;
  private readonly height: number;
  private readonly writer = new ByteWriter();
  private started = false;

  constructor(width: number, height: number) {
    this.width = Math.max(2, Math.round(width));
    this.height = Math.max(2, Math.round(height));
  }

  private writeHeader() {
    this.started = true;
    const w = this.writer;
    w.writeString("GIF89a");
    w.writeShort(this.width);
    w.writeShort(this.height);
    // No global color table (each frame ships its own tailored 256-color table for sharper quality)
    w.writeByte(0x70);
    w.writeByte(0);
    w.writeByte(0);
    // NETSCAPE2.0 infinite loop extension
    w.writeByte(0x21);
    w.writeByte(0xff);
    w.writeByte(11);
    w.writeString("NETSCAPE2.0");
    w.writeByte(3);
    w.writeByte(1);
    w.writeShort(0);
    w.writeByte(0);
  }

  addFrame(rgba: Uint8ClampedArray, delayCs: number) {
    if (!this.started) this.writeHeader();
    const palette = buildMedianCutPalette(rgba, 256);
    const indices = quantizePixels(rgba, palette);
    const w = this.writer;

    // Graphic Control Extension
    w.writeByte(0x21);
    w.writeByte(0xf9);
    w.writeByte(4);
    w.writeByte(0x04); // disposal method: do not dispose
    w.writeShort(Math.max(2, Math.round(delayCs)));
    w.writeByte(0);
    w.writeByte(0);

    // Image Descriptor
    w.writeByte(0x2c);
    w.writeShort(0);
    w.writeShort(0);
    w.writeShort(this.width);
    w.writeShort(this.height);
    // Local color table flag + 256 colors (size field 7 => 2^(7+1) = 256)
    w.writeByte(0x87);

    // Local color table
    for (let i = 0; i < 256; i++) {
      const c = palette[i] ?? [0, 0, 0];
      w.writeByte(c[0]);
      w.writeByte(c[1]);
      w.writeByte(c[2]);
    }

    writeLzwData(w, indices, 8);
  }

  finish(): Blob {
    if (!this.started) this.writeHeader();
    this.writer.writeByte(0x3b); // GIF trailer
    return new Blob([this.writer.toUint8Array() as unknown as BlobPart], { type: "image/gif" });
  }
}
