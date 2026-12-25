import type { SfxCategory } from "./types";

export type BuiltinSfxItem = {
  id: string;
  label: string;
  category: Exclude<SfxCategory, "custom">;
  duration: number;
  description: string;
};

export const SFX_CATEGORY_LABELS: { id: "all" | SfxCategory; label: string }[] = [
  { id: "all", label: "Semua" },
  { id: "transition", label: "Transisi" },
  { id: "ui", label: "UI & Pop" },
  { id: "impact", label: "Impact" },
  { id: "glitch", label: "Glitch" },
];

export const BUILTIN_SFX_LIBRARY: BuiltinSfxItem[] = [
  // Transition
  { id: "whoosh", label: "Air Whoosh", category: "transition", duration: 0.65, description: "Sapuan angin lembut untuk transisi teks/klip." },
  { id: "deep-whoosh", label: "Deep Whoosh", category: "transition", duration: 0.95, description: "Whoosh rendah sinematik untuk pergantian adegan." },
  { id: "swipe-fast", label: "Fast Swipe", category: "transition", duration: 0.35, description: "Gerakan cepat tajam untuk cut enerjik." },
  { id: "riser", label: "Tension Riser", category: "transition", duration: 1.4, description: "Nada naik membangun momen sebelum drop." },
  // UI & Pop
  { id: "pop", label: "Crisp Pop", category: "ui", duration: 0.18, description: "Pop ringan untuk teks & stiker muncul." },
  { id: "bubble-pop", label: "Bubble Pop", category: "ui", duration: 0.22, description: "Pop gelembung ceria bergaya sosial media." },
  { id: "click", label: "Clean Click", category: "ui", duration: 0.12, description: "Klik tombol tajam dan presisi." },
  { id: "typewriter", label: "Type Key", category: "ui", duration: 0.11, description: "Ketukan tombol mesin tik mekanis." },
  { id: "notification", label: "Notify Ping", category: "ui", duration: 0.52, description: "Dua nada notifikasi modern." },
  { id: "ding", label: "Bright Ding", category: "ui", duration: 0.72, description: "Denting jernih untuk highlight poin." },
  { id: "chime", label: "Soft Chime", category: "ui", duration: 0.9, description: "Akor lonceng hangat penutup/callout." },
  // Impact
  { id: "sub-boom", label: "Sub Boom", category: "impact", duration: 1.05, description: "Dentuman bass dalam untuk judul besar." },
  { id: "punch-hit", label: "Punch Hit", category: "impact", duration: 0.32, description: "Hentakan pendek bertenaga untuk transisi cepat." },
  { id: "camera-shutter", label: "Camera Shutter", category: "impact", duration: 0.26, description: "Bunyi rana kamera untuk freeze frame." },
  // Glitch
  { id: "glitch-zap", label: "Glitch Zap", category: "glitch", duration: 0.38, description: "Sengatan digital patah-patah untuk RGB/VHS." },
  { id: "vinyl-stop", label: "Tape Stop", category: "glitch", duration: 0.85, description: "Efek pita/vinyl melambat hingga berhenti." },
];

const wavBlobCache = new Map<string, Blob>();
const wavUrlCache = new Map<string, string>();
let activePreviewAudio: HTMLAudioElement | null = null;
let activePreviewId: string | null = null;

function createNoiseBuffer(ctx: BaseAudioContext, duration: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 1337;
  for (let i = 0; i < length; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = (seed / 2147483647) * 2 - 1;
  }
  return buffer;
}

function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = 1;
  const sampleRate = buffer.sampleRate;
  const samples = buffer.getChannelData(0);
  const byteRate = sampleRate * numChannels * 2;
  const dataSize = samples.length * 2;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

function scheduleSynth(ctx: OfflineAudioContext, id: string, dur: number): void {
  const now = 0;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.82, now);
  master.connect(ctx.destination);

  switch (id) {
    case "whoosh": {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, dur);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.setValueAtTime(1.8, now);
      filter.frequency.setValueAtTime(220, now);
      filter.frequency.exponentialRampToValueAtTime(2800, now + dur * 0.45);
      filter.frequency.exponentialRampToValueAtTime(260, now + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.9, now + dur * 0.42);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start(now);
      break;
    }

    case "deep-whoosh": {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, dur);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.setValueAtTime(3.2, now);
      filter.frequency.setValueAtTime(90, now);
      filter.frequency.exponentialRampToValueAtTime(900, now + dur * 0.48);
      filter.frequency.exponentialRampToValueAtTime(80, now + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.95, now + dur * 0.45);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start(now);

      const sub = ctx.createOscillator();
      sub.type = "sine";
      sub.frequency.setValueAtTime(55, now);
      sub.frequency.exponentialRampToValueAtTime(120, now + dur * 0.48);
      sub.frequency.exponentialRampToValueAtTime(42, now + dur);
      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.001, now);
      subGain.gain.exponentialRampToValueAtTime(0.42, now + dur * 0.45);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      sub.connect(subGain);
      subGain.connect(master);
      sub.start(now);
      sub.stop(now + dur);
      break;
    }

    case "swipe-fast": {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, dur);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.setValueAtTime(2.6, now);
      filter.frequency.setValueAtTime(420, now);
      filter.frequency.exponentialRampToValueAtTime(4800, now + dur * 0.55);
      filter.frequency.exponentialRampToValueAtTime(700, now + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.9, now + dur * 0.35);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start(now);
      break;
    }

    case "riser": {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(95, now);
      osc.frequency.exponentialRampToValueAtTime(860, now + dur);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.setValueAtTime(4.5, now);
      filter.frequency.setValueAtTime(240, now);
      filter.frequency.exponentialRampToValueAtTime(5200, now + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.55, now + dur * 0.92);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + dur);

      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, dur);
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = "highpass";
      nFilter.frequency.setValueAtTime(800, now);
      nFilter.frequency.exponentialRampToValueAtTime(4800, now + dur);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.exponentialRampToValueAtTime(0.35, now + dur * 0.94);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      noise.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(master);
      noise.start(now);
      break;
    }

    case "pop": {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.11);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.95, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + dur);
      break;
    }

    case "bubble-pop": {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.09);
      osc.frequency.exponentialRampToValueAtTime(520, now + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.85, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + dur);
      break;
    }

    case "click": {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, 0.04);
      const filter = ctx.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.setValueAtTime(2400, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.95, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start(now);
      break;
    }

    case "typewriter": {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, 0.06);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1900, now);
      filter.Q.setValueAtTime(2.5, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.95, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start(now);

      const thud = ctx.createOscillator();
      thud.type = "triangle";
      thud.frequency.setValueAtTime(180, now);
      thud.frequency.exponentialRampToValueAtTime(85, now + 0.05);
      const tGain = ctx.createGain();
      tGain.gain.setValueAtTime(0.45, now);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      thud.connect(tGain);
      tGain.connect(master);
      thud.start(now);
      thud.stop(now + 0.06);
      break;
    }

    case "notification": {
      const freqs = [880, 1318.5];
      freqs.forEach((f, idx) => {
        const t = idx * 0.095;
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f, t);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.55, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, dur);
        osc.connect(gain);
        gain.connect(master);
        osc.start(t);
        osc.stop(dur);
      });
      break;
    }

    case "ding": {
      [1567.98, 3135.96].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f, now);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(idx === 0 ? 0.65 : 0.22, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, idx === 0 ? dur : dur * 0.55);
        osc.connect(gain);
        gain.connect(master);
        osc.start(now);
        osc.stop(dur);
      });
      break;
    }

    case "chime": {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        const t = idx * 0.045;
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f, t);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.28, t + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.001, dur);
        osc.connect(gain);
        gain.connect(master);
        osc.start(t);
        osc.stop(dur);
      });
      break;
    }

    case "sub-boom": {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + dur * 0.72);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.95, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + dur);

      const punch = ctx.createBufferSource();
      punch.buffer = createNoiseBuffer(ctx, 0.14);
      const pFilter = ctx.createBiquadFilter();
      pFilter.type = "lowpass";
      pFilter.frequency.setValueAtTime(520, now);
      const pGain = ctx.createGain();
      pGain.gain.setValueAtTime(0.5, now);
      pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      punch.connect(pFilter);
      pFilter.connect(pGain);
      pGain.connect(master);
      punch.start(now);
      break;
    }

    case "punch-hit": {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.95, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + dur);

      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, 0.1);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1100, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.65, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(master);
      src.start(now);
      break;
    }

    case "camera-shutter": {
      [0, 0.07].forEach((t, idx) => {
        const src = ctx.createBufferSource();
        src.buffer = createNoiseBuffer(ctx, 0.07);
        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(idx === 0 ? 3200 : 2100, t);
        filter.Q.setValueAtTime(1.6, t);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.9, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(master);
        src.start(t);
      });
      break;
    }

    case "glitch-zap": {
      const osc = ctx.createOscillator();
      osc.type = "square";
      osc.frequency.setValueAtTime(1400, now);
      osc.frequency.setValueAtTime(320, now + 0.045);
      osc.frequency.setValueAtTime(2100, now + 0.09);
      osc.frequency.setValueAtTime(180, now + 0.14);
      osc.frequency.setValueAtTime(980, now + 0.21);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1600, now);
      filter.Q.setValueAtTime(2.0, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.55, now);
      gain.gain.setValueAtTime(0.12, now + 0.07);
      gain.gain.setValueAtTime(0.65, now + 0.11);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + dur);
      break;
    }

    case "vinyl-stop": {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + dur * 0.96);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(2600, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + dur * 0.96);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.6, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + dur);
      break;
    }
  }
}

export async function renderBuiltinSfxToWav(id: string): Promise<Blob> {
  const cached = wavBlobCache.get(id);
  if (cached) return cached;

  const meta = BUILTIN_SFX_LIBRARY.find((item) => item.id === id);
  const duration = meta?.duration ?? 0.5;
  const sampleRate = 22050;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(sampleRate * duration)), sampleRate);
  scheduleSynth(offline, id, duration);
  const rendered = await offline.startRendering();
  const blob = encodeAudioBufferToWav(rendered);
  wavBlobCache.set(id, blob);
  return blob;
}

export async function createBuiltinSfxFile(id: string): Promise<{ file: File; meta: BuiltinSfxItem }> {
  const meta = BUILTIN_SFX_LIBRARY.find((item) => item.id === id) ?? BUILTIN_SFX_LIBRARY[0];
  const blob = await renderBuiltinSfxToWav(meta.id);
  const file = new File([blob], `${meta.id}.wav`, { type: "audio/wav" });
  return { file, meta };
}

export function stopBuiltinSfxPreview(): void {
  if (activePreviewAudio) {
    activePreviewAudio.pause();
    activePreviewAudio.currentTime = 0;
    activePreviewAudio = null;
  }
  activePreviewId = null;
}

export async function toggleBuiltinSfxPreview(
  id: string,
  onEnd?: () => void,
): Promise<boolean> {
  if (activePreviewId === id) {
    stopBuiltinSfxPreview();
    return false;
  }
  stopBuiltinSfxPreview();
  const blob = await renderBuiltinSfxToWav(id);
  let url = wavUrlCache.get(id);
  if (!url) {
    url = URL.createObjectURL(blob);
    wavUrlCache.set(id, url);
  }
  const audio = new Audio(url);
  audio.volume = 0.85;
  activePreviewAudio = audio;
  activePreviewId = id;
  audio.onended = () => {
    if (activePreviewId === id) {
      activePreviewId = null;
      activePreviewAudio = null;
      onEnd?.();
    }
  };
  await audio.play().catch(() => {
    activePreviewId = null;
    activePreviewAudio = null;
  });
  return true;
}
