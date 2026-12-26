"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildCaptionLayerPatch,
  CAPTION_STYLE_PRESETS,
  downloadSubtitleFile,
  extractAudioFileTo16kHz,
  extractTimelineAudioTo16kHz,
  formatSegmentsToSRT,
  formatSegmentsToVTT,
  groupWordsIntoSegments,
  normalizeWhisperWords,
  parseSubtitleFile,
  syncScriptToAudioBeats,
  WORDS_PER_CAPTION_OPTIONS,
  type CaptionAudioSource,
  type CaptionLanguage,
  type CaptionModelSize,
  type CaptionPlacement,
  type CaptionSegment,
  type CaptionStyleId,
  type CaptionWord,
  type WhisperRawChunk,
} from "@/lib/captions";
import { ensureFont } from "@/lib/fonts";
import { clamp, formatTime, uid } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type {
  Clip,
  FreeVideoClip,
  MediaAsset,
  SfxClip,
  TextLayer,
  TextTransform,
} from "@/lib/types";
import {
  Captions,
  Download,
  Merge,
  Plus,
  Scissors,
  Trash2,
  Upload,
} from "lucide-react";
import { SpinnerIcon, XIcon } from "./icons";
import { Segmented } from "./ui";

type WorkerStage = "idle" | "decoding" | "loading" | "transcribing" | "ready" | "error";

type Props = {
  clips?: Clip[];
  extraVideoClips?: FreeVideoClip[];
  sfxClips?: SfxClip[];
  sfxMuted?: boolean;
  music?: MediaAsset | null;
  duration: number;
  hasExistingCaptions?: boolean;
  onSeek?: (time: number) => void;
  onClose: () => void;
  onApplyCaptions: (
    items: { text: string; start: number; end: number }[],
    stylePatch: Partial<TextLayer>,
    options: { replaceExisting: boolean },
  ) => void;
};

export default function AutoCaptionDrawer({
  clips = [],
  extraVideoClips = [],
  sfxClips = [],
  sfxMuted = false,
  music = null,
  duration,
  hasExistingCaptions = false,
  onSeek,
  onClose,
  onApplyCaptions,
}: Props) {
  const { lang } = useI18n();
  const isId = lang === "id";

  const videoClips = useMemo(
    () => clips.filter((c) => c.asset?.kind === "video" && !c.nestedId),
    [clips],
  );
  const extraAudioClips = useMemo(
    () => extraVideoClips.filter((c) => c.asset?.kind === "video" && !c.muted && (c.volume ?? 1) > 0.001),
    [extraVideoClips],
  );
  const activeSfxClips = useMemo(
    () => (sfxMuted ? [] : sfxClips.filter((s) => !s.muted && s.asset?.url && s.volume > 0.001)),
    [sfxClips, sfxMuted],
  );
  const hasVoiceover = activeSfxClips.length > 0 || Boolean(music?.url);
  const hasAnyTimelineAudio = videoClips.length > 0 || extraAudioClips.length > 0 || hasVoiceover;

  const [source, setSource] = useState<CaptionAudioSource>(() =>
    hasAnyTimelineAudio ? "all" : "file",
  );
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [language, setLanguage] = useState<CaptionLanguage>("auto");
  const [modelSize, setModelSize] = useState<CaptionModelSize>("tiny");
  const [wordsPerCaption, setWordsPerCaption] = useState<number>(4);
  const [styleId, setStyleId] = useState<CaptionStyleId>("classic-box");
  const [placement, setPlacement] = useState<CaptionPlacement>("bottom");
  const [casing, setCasing] = useState<TextTransform>("none");
  const [replaceExisting, setReplaceExisting] = useState<boolean>(hasExistingCaptions);
  const [autoPlace, setAutoPlace] = useState<boolean>(true);

  const [stage, setStage] = useState<WorkerStage>("idle");
  const [progress, setProgress] = useState<number>(0);
  const [progressLabel, setProgressLabel] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [parsedTracksCount, setParsedTracksCount] = useState<number | null>(null);

  const [rawWords, setRawWords] = useState<CaptionWord[]>([]);
  const [segments, setSegments] = useState<CaptionSegment[]>([]);
  const [transcriptDuration, setTranscriptDuration] = useState<number>(Math.max(1, duration));

  const [captionMode, setCaptionMode] = useState<"ai" | "script" | "import">("ai");
  const [scriptText, setScriptText] = useState<string>("");
  const [syncBusy, setSyncBusy] = useState<boolean>(false);
  const subFileInputRef = useRef<HTMLInputElement | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const timeOffsetRef = useRef<number>(0);
  const activeMaxDurRef = useRef<number>(Math.max(1, duration));
  const wordsPerCapRef = useRef<number>(wordsPerCaption);
  wordsPerCapRef.current = wordsPerCaption;
  const autoPlaceRef = useRef<boolean>(autoPlace);
  autoPlaceRef.current = autoPlace;
  const styleRef = useRef({ styleId, placement, casing, replaceExisting });
  styleRef.current = { styleId, placement, casing, replaceExisting };
  const onApplyRef = useRef(onApplyCaptions);
  onApplyRef.current = onApplyCaptions;

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice(null);
    }, 2400);
  }, []);

  useEffect(() => {
    for (const preset of CAPTION_STYLE_PRESETS) {
      if (preset.patch.fontFamily) {
        void ensureFont(preset.patch.fontFamily, preset.patch.fontWeight ?? 700);
      }
    }
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (hasExistingCaptions) setReplaceExisting(true);
  }, [hasExistingCaptions]);

  const busy = stage === "decoding" || stage === "loading" || stage === "transcribing";

  const terminateWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
  }, []);

  const handleCancel = useCallback(() => {
    terminateWorker();
    setStage(segments.length > 0 ? "ready" : "idle");
    setProgress(0);
    setProgressLabel("");
    setErrorMsg(null);
  }, [segments.length, terminateWorker]);

  const ensureWorker = useCallback(() => {
    if (workerRef.current) return workerRef.current;
    const worker = new Worker("/whisper.worker.js", { type: "module" });
    worker.onmessage = (event) => {
      const data = event.data as {
        status: string;
        progress?: number | null;
        file?: string;
        device?: string;
        message?: string;
        output?: { text?: string; chunks?: WhisperRawChunk[] };
      };

      if (data.status === "loading") {
        setStage("loading");
        if (typeof data.progress === "number" && Number.isFinite(data.progress)) {
          setProgress(clamp(data.progress, 0, 100));
        }
        const shortFile = data.file ? data.file.split("/").pop() ?? "" : "";
        setProgressLabel(shortFile);
        return;
      }

      if (data.status === "ready") {
        setProgress(100);
        setProgressLabel(data.device === "webgpu" ? "WebGPU" : "WASM");
        return;
      }

      if (data.status === "transcribing") {
        setStage("transcribing");
        setProgress(0);
        setProgressLabel(data.device === "webgpu" ? "WebGPU" : "WASM");
        return;
      }

      if (data.status === "complete") {
        const chunks = Array.isArray(data.output?.chunks) ? data.output!.chunks : [];
        const fallbackText = data.output?.text ?? "";
        const offset = timeOffsetRef.current;
        const shiftedChunks: WhisperRawChunk[] = chunks.map((ch) => ({
          text: ch.text,
          timestamp: [
            typeof ch.timestamp?.[0] === "number" ? ch.timestamp[0] + offset : null,
            typeof ch.timestamp?.[1] === "number" ? ch.timestamp[1] + offset : null,
          ],
        }));

        const maxDur = Math.max(0.5, activeMaxDurRef.current);
        const words = normalizeWhisperWords(shiftedChunks, fallbackText, maxDur);
        const grouped = groupWordsIntoSegments(words, wordsPerCapRef.current, maxDur);

        setRawWords(words);
        setSegments(grouped);
        setTranscriptDuration(maxDur);
        setStage(grouped.length > 0 ? "ready" : "error");
        setProgress(100);
        setProgressLabel("");
        if (!grouped.length) {
          setErrorMsg(
            isId
              ? "Tidak ada suara/ucapan yang terdeteksi."
              : "No speech detected in the audio.",
          );
        } else if (autoPlaceRef.current) {
          const { styleId: sId, placement: plc, casing: cs, replaceExisting: rep } = styleRef.current;
          const clean = grouped
            .map((s) => ({
              text: s.text.trim(),
              start: s.start,
              end: Math.max(s.start + 0.2, s.end),
            }))
            .filter((s) => s.text.length > 0);
          if (clean.length) {
            onApplyRef.current(clean, buildCaptionLayerPatch(sId, plc, cs), {
              replaceExisting: rep,
            });
            showNotice(
              isId
                ? `${clean.length} layer subtitle otomatis ditambahkan ke timeline`
                : `Placed ${clean.length} styled subtitle layers onto timeline`,
            );
          }
        }
        return;
      }

      if (data.status === "error") {
        setStage("error");
        setProgressLabel("");
        setErrorMsg(
          data.message ||
            (isId
              ? "Gagal menjalankan model Whisper di browser."
              : "Failed to run Whisper in the browser."),
        );
      }
    };

    worker.onerror = (err) => {
      setStage("error");
      setProgressLabel("");
      setErrorMsg(
        err.message ||
          (isId
            ? "Worker Whisper gagal dimuat. Periksa koneksi internet untuk unduh model pertama kali."
            : "Whisper worker failed to load. Check your connection for first-time model download."),
      );
      terminateWorker();
    };

    workerRef.current = worker;
    return worker;
  }, [isId, terminateWorker]);

  const handleGenerate = useCallback(async () => {
    setErrorMsg(null);
    setNotice(null);
    setStage("decoding");
    setProgress(0);
    setProgressLabel("");

    try {
      let extracted: {
        samples: Float32Array;
        duration: number;
        timeOffset: number;
        parsedTracks?: number;
      };
      if (source === "file") {
        if (!pickedFile) {
          setStage("idle");
          setErrorMsg(
            isId
              ? "Pilih file audio atau video terlebih dahulu."
              : "Choose an audio or video file first.",
          );
          return;
        }
        const res = await extractAudioFileTo16kHz(pickedFile);
        extracted = { ...res, timeOffset: 0, parsedTracks: 1 };
      } else {
        extracted = await extractTimelineAudioTo16kHz({
          source,
          clips,
          extraVideoClips,
          sfxClips,
          sfxMuted,
          music,
        });
      }

      setParsedTracksCount(extracted.parsedTracks ?? 1);
      timeOffsetRef.current = extracted.timeOffset;
      activeMaxDurRef.current = Math.max(duration, extracted.duration, 0.5);

      const worker = ensureWorker();
      setStage("loading");
      // Transfer buffer ownership to avoid copying large PCM arrays.
      const transferable = extracted.samples.buffer;
      worker.postMessage(
        {
          type: "transcribe",
          audio: extracted.samples,
          model: modelSize,
          language,
        },
        [transferable],
      );
    } catch (err) {
      setStage("error");
      const code = err instanceof Error ? err.message : "";
      if (code === "NO_AUDIO_SOURCE") {
        setErrorMsg(
          isId
            ? "Tidak ada klip video/audio dengan trek suara pada sumber yang dipilih."
            : "No audio/video clips found for the selected source.",
        );
      } else if (code === "EMPTY_AUDIO") {
        setErrorMsg(
          isId
            ? "Audio kosong atau terlalu senyap untuk ditranskripsi."
            : "The audio track is silent or too quiet to transcribe.",
        );
      } else {
        setErrorMsg(
          code ||
            (isId ? "Gagal mengekstrak audio di browser." : "Failed to decode audio in browser."),
        );
      }
    }
  }, [clips, duration, ensureWorker, extraVideoClips, isId, language, modelSize, music, pickedFile, sfxClips, sfxMuted, source]);

  const handleWordsPerCaptionChange = useCallback(
    (nextCount: number) => {
      setWordsPerCaption(nextCount);
      if (rawWords.length > 0) {
        setSegments(groupWordsIntoSegments(rawWords, nextCount, transcriptDuration));
      }
    },
    [rawWords, transcriptDuration],
  );

  const updateSegment = useCallback(
    (id: string, patch: Partial<CaptionSegment>) => {
      setSegments((prev) =>
        prev.map((seg) => {
          if (seg.id !== id) return seg;
          const nextStart =
            patch.start !== undefined
              ? clamp(patch.start, 0, Math.max(0, transcriptDuration - 0.1))
              : seg.start;
          const nextEnd =
            patch.end !== undefined
              ? clamp(patch.end, nextStart + 0.15, Math.max(nextStart + 0.15, transcriptDuration))
              : Math.max(nextStart + 0.15, seg.end);
          return {
            ...seg,
            ...patch,
            start: Math.round(nextStart * 100) / 100,
            end: Math.round(nextEnd * 100) / 100,
          };
        }),
      );
    },
    [transcriptDuration],
  );

  const splitSegment = useCallback((id: string) => {
    setSegments((prev) => {
      const idx = prev.findIndex((s) => s.id === id);
      if (idx === -1) return prev;
      const target = prev[idx];
      const parts = target.text.trim().split(/\s+/).filter(Boolean);
      if (parts.length < 2) return prev;
      const mid = Math.ceil(parts.length / 2);
      const midTime =
        Math.round(((target.start + target.end) / 2) * 100) / 100;
      const left: CaptionSegment = {
        id: target.id,
        text: parts.slice(0, mid).join(" "),
        start: target.start,
        end: Math.max(target.start + 0.15, midTime),
      };
      const right: CaptionSegment = {
        id: uid("cap"),
        text: parts.slice(mid).join(" "),
        start: Math.min(target.end - 0.15, midTime),
        end: target.end,
      };
      return [...prev.slice(0, idx), left, right, ...prev.slice(idx + 1)];
    });
  }, []);

  const mergeWithNext = useCallback((id: string) => {
    setSegments((prev) => {
      const idx = prev.findIndex((s) => s.id === id);
      if (idx === -1 || idx >= prev.length - 1) return prev;
      const curr = prev[idx];
      const next = prev[idx + 1];
      const merged: CaptionSegment = {
        id: curr.id,
        text: `${curr.text.trim()} ${next.text.trim()}`.trim(),
        start: curr.start,
        end: Math.max(curr.start + 0.2, next.end),
      };
      return [...prev.slice(0, idx), merged, ...prev.slice(idx + 2)];
    });
  }, []);

  const deleteSegment = useCallback((id: string) => {
    setSegments((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const addEmptySegment = useCallback(() => {
    setSegments((prev) => {
      const lastEnd = prev.length ? prev[prev.length - 1].end : 0;
      const start = Math.round(clamp(lastEnd, 0, Math.max(0, transcriptDuration - 0.5)) * 100) / 100;
      const end = Math.round(Math.min(transcriptDuration, start + 2) * 100) / 100;
      return [
        ...prev,
        {
          id: uid("cap"),
          text: isId ? "Caption baru" : "New caption",
          start,
          end: Math.max(start + 0.5, end),
        },
      ];
    });
  }, [isId, transcriptDuration]);

  const handleApply = useCallback(() => {
    const clean = segments
      .map((s) => ({
        text: s.text.trim(),
        start: s.start,
        end: Math.max(s.start + 0.2, s.end),
      }))
      .filter((s) => s.text.length > 0);
    if (!clean.length) return;
    const stylePatch = buildCaptionLayerPatch(styleId, placement, casing);
    onApplyCaptions(clean, stylePatch, { replaceExisting });
    showNotice(
      isId
        ? `${clean.length} caption diterapkan ke timeline`
        : `Applied ${clean.length} captions to timeline`,
    );
  }, [casing, isId, onApplyCaptions, placement, replaceExisting, segments, showNotice, styleId]);

  const handleExport = useCallback(
    (fmt: "srt" | "vtt") => {
      if (!segments.length) return;
      const content = fmt === "vtt" ? formatSegmentsToVTT(segments) : formatSegmentsToSRT(segments);
      downloadSubtitleFile(content, fmt, "fasttrack-captions");
      showNotice(
        isId ? `File .${fmt.toUpperCase()} diunduh` : `Downloaded .${fmt.toUpperCase()} file`,
      );
    },
    [isId, segments, showNotice],
  );

  const stageText =
    stage === "decoding"
      ? isId
        ? "Mengekstrak audio (16 kHz)..."
        : "Decoding audio (16 kHz)..."
      : stage === "loading"
        ? isId
          ? `Memuat model Whisper (${modelSize})...`
          : `Loading Whisper model (${modelSize})...`
        : stage === "transcribing"
          ? isId
            ? "Mentranskripsi ucapan di browser..."
            : "Transcribing speech in browser..."
          : "";

  const canGenerate =
    !busy &&
    (source === "file"
      ? Boolean(pickedFile)
      : source === "sfx"
        ? hasVoiceover
        : source === "all"
          ? hasAnyTimelineAudio
          : videoClips.length > 0 || extraAudioClips.length > 0);

  const handleImportSubtitleFile = useCallback(
    async (file: File) => {
      setErrorMsg(null);
      try {
        const text = await file.text();
        const parsed = parseSubtitleFile(text);
        if (!parsed.length) {
          setErrorMsg(
            isId
              ? "File subtitle kosong atau format tidak dikenali (.srt / .vtt)."
              : "Subtitle file is empty or invalid (.srt / .vtt).",
          );
          return;
        }
        setRawWords([]);
        setSegments(parsed);
        const lastEnd = parsed[parsed.length - 1]?.end ?? duration;
        setTranscriptDuration(Math.max(1, duration, lastEnd));
        setStage("ready");
        showNotice(
          isId ? `${parsed.length} caption diimpor (tanpa AI)` : `Imported ${parsed.length} captions (no AI)`,
        );
      } catch {
        setErrorMsg(isId ? "Gagal membaca file subtitle." : "Failed to read subtitle file.");
      }
    },
    [duration, isId, showNotice],
  );

  const handleSyncScript = useCallback(async () => {
    if (!scriptText.trim()) {
      setErrorMsg(
        isId ? "Tulis atau tempel naskah caption dulu." : "Type or paste your caption script first.",
      );
      return;
    }
    setSyncBusy(true);
    setErrorMsg(null);
    try {
      let pcm: Float32Array | null = null;
      let targetDur = Math.max(1, duration);
      if (hasAnyTimelineAudio) {
        try {
          const decoded = await extractTimelineAudioTo16kHz({
            clips,
            extraVideoClips,
            sfxClips,
            sfxMuted,
            music,
            source: "all",
          });
          pcm = decoded.samples;
          targetDur = Math.max(1, decoded.duration || duration);
          setParsedTracksCount(decoded.parsedTracks);
        } catch {
          pcm = null;
        }
      }
      const synced = syncScriptToAudioBeats(scriptText, pcm, targetDur, wordsPerCaption);
      if (!synced.length) {
        setErrorMsg(isId ? "Tidak ada teks caption yang valid." : "No valid caption text found.");
        return;
      }
      setRawWords([]);
      setSegments(synced);
      setTranscriptDuration(targetDur);
      setStage("ready");
      showNotice(
        pcm
          ? isId
            ? `${synced.length} caption disinkronkan ke energi suara (tanpa AI)`
            : `Synced ${synced.length} captions to speech energy (no AI)`
          : isId
            ? `${synced.length} caption dibagi merata (tanpa AI)`
            : `Paced ${synced.length} captions evenly (no AI)`,
      );
    } finally {
      setSyncBusy(false);
    }
  }, [clips, duration, extraVideoClips, hasAnyTimelineAudio, isId, music, scriptText, sfxClips, sfxMuted, showNotice, wordsPerCaption]);

  return (
    <div className="mb-3 space-y-3 rounded-xl border border-line-strong bg-paper/75 p-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Captions className="h-3.5 w-3.5 shrink-0 text-accent" />
          <span className="truncate text-[11.5px] font-semibold text-ink">
            {isId ? "Caption Otomatis" : "Captions"}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            if (busy) terminateWorker();
            onClose();
          }}
          className="focus-ring rounded p-0.5 text-muted hover:text-ink cursor-pointer"
          aria-label="Close"
        >
          <XIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Engine mode switcher: On-Device AI Whisper (default), Non-AI Script Sync, Non-AI SRT/VTT Import */}
      <Segmented<"ai" | "script" | "import">
        value={captionMode}
        onChange={(m) => {
          if (busy || syncBusy) return;
          setCaptionMode(m);
          setErrorMsg(null);
        }}
        options={[
          { value: "ai", label: "Whisper AI", title: isId ? "Transkripsi suara otomatis lokal" : "On-device Whisper speech-to-text" },
          { value: "script", label: isId ? "Naskah" : "Script", title: isId ? "Tanpa AI — sinkron ke jeda suara" : "No AI — sync script to speech beats" },
          { value: "import", label: "SRT/VTT", title: isId ? "Tanpa AI — impor file subtitle" : "No AI — import SRT/VTT file" },
        ]}
      />

      {captionMode === "script" && (
        <div className="space-y-2">
          <textarea
            value={scriptText}
            onChange={(e) => setScriptText(e.target.value)}
            rows={4}
            placeholder={
              isId
                ? "Tempel naskah di sini (satu baris = satu kalimat)..."
                : "Paste your script here (one line per phrase)..."
            }
            className="input w-full resize-y py-2 text-[11.5px] leading-snug"
          />
          <button
            type="button"
            disabled={syncBusy || !scriptText.trim()}
            onClick={() => void handleSyncScript()}
            className="btn btn-primary h-8 w-full justify-center py-0 text-[11.5px]"
          >
            {syncBusy ? <SpinnerIcon className="h-3.5 w-3.5" /> : <Captions className="h-3.5 w-3.5" />}
            {syncBusy
              ? isId
                ? "Menyelaraskan ke audio..."
                : "Syncing to audio..."
              : isId
                ? "Sinkronkan Naskah (Tanpa AI)"
                : "Auto-Sync Script (No AI)"}
          </button>
          <p className="text-[10.5px] leading-snug text-muted">
            {isId
              ? "100% tanpa AI & tanpa download model — waktu caption diselaraskan otomatis ke volume ucapan di video."
              : "100% no AI or downloads — aligns your script directly onto detected speech energy in the audio."}
          </p>
        </div>
      )}

      {captionMode === "import" && (
        <div className="space-y-2">
          <input
            ref={subFileInputRef}
            type="file"
            accept=".srt,.vtt,text/vtt,text/plain"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportSubtitleFile(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => subFileInputRef.current?.click()}
            className="btn btn-primary h-9 w-full justify-center py-0 text-[11.5px]"
          >
            <Upload className="h-3.5 w-3.5" />
            {isId ? "Pilih file .SRT atau .VTT (Tanpa AI)" : "Import .SRT or .VTT file (No AI)"}
          </button>
          <p className="text-[10.5px] leading-snug text-muted">
            {isId
              ? "Impor file subtitle yang sudah ada lalu edit teks, ubah gaya, dan terapkan langsung ke timeline tanpa AI."
              : "Load an existing subtitle file to edit, style, and apply directly to your timeline with zero AI."}
          </p>
        </div>
      )}

      {captionMode === "ai" && (
        <>

      {/* Audio source */}
      <div className="space-y-1">
        <label className="block text-[10.5px] font-medium text-muted">
          {isId ? "Sumber audio" : "Audio source"}
        </label>
        <select
          value={source}
          disabled={busy}
          onChange={(e) => setSource(e.target.value as CaptionAudioSource)}
          className="input h-8 w-full py-0 text-[11.5px]"
        >
          <option value="all">
            {isId
              ? `Semua track audio timeline (${videoClips.length + extraAudioClips.length} video · ${activeSfxClips.length} VO/SFX)`
              : `All timeline audio (${videoClips.length + extraAudioClips.length} video · ${activeSfxClips.length} VO/SFX)`}
          </option>
          <option value="timeline">
            {isId ? `Video tracks saja (${videoClips.length + extraAudioClips.length} klip)` : `Video tracks only (${videoClips.length + extraAudioClips.length} clips)`}
          </option>
          {videoClips.map((c, idx) => (
            <option key={c.key} value={`clip:${c.key}`}>
              {isId ? `Klip ${idx + 1}: ` : `Clip ${idx + 1}: `}
              {c.asset.name.slice(0, 28)}
            </option>
          ))}
          {hasVoiceover && (
            <option value="sfx">
              {isId ? "Voiceover / SFX / Musik" : "Voiceover / SFX / Music"}
            </option>
          )}
          <option value="file">
            {isId ? "Upload file audio/video..." : "Standalone audio/video file..."}
          </option>
        </select>
        {parsedTracksCount !== null && (
          <p className="font-mono text-[10px] text-muted">
            {isId
              ? `${parsedTracksCount} sumber audio terakhir diproses`
              : `Last parsed ${parsedTracksCount} audio source${parsedTracksCount === 1 ? "" : "s"}`}
          </p>
        )}

        {source === "file" && (
          <div className="pt-1">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,video/*"
              className="hidden"
              onChange={(e) => {
                setPickedFile(e.target.files?.[0] ?? null);
                setErrorMsg(null);
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="btn h-8 w-full justify-center py-0 text-[11px]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="truncate">
                {pickedFile
                  ? pickedFile.name
                  : isId
                    ? "Pilih file audio atau video"
                    : "Choose audio or video file"}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Language + Model */}
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <span className="block text-[10.5px] font-medium text-muted">
            {isId ? "Bahasa" : "Language"}
          </span>
          <Segmented<CaptionLanguage>
            value={language}
            onChange={(val) => !busy && setLanguage(val)}
            options={[
              { value: "auto", label: "Auto" },
              { value: "indonesian", label: "ID" },
              { value: "english", label: "EN" },
            ]}
          />
        </div>
        <div className="space-y-1">
          <span className="block text-[10.5px] font-medium text-muted">
            {isId ? "Model lokal" : "Model"}
          </span>
          <Segmented<CaptionModelSize>
            value={modelSize}
            onChange={(val) => !busy && setModelSize(val)}
            options={[
              { value: "tiny", label: "Tiny" },
              { value: "base", label: "Base" },
            ]}
          />
        </div>
      </div>

      <p className="text-[10.5px] leading-snug text-muted">
        {modelSize === "tiny"
          ? isId
            ? "Tiny (~40–75 MB) · Cepat · Diunduh sekali dan disimpan di cache browser tanpa API key."
            : "Tiny (~40–75 MB) · Fast · Cached in your browser after first run, no API key needed."
          : isId
            ? "Base (~140 MB) · Lebih akurat untuk Bahasa Indonesia · Diunduh sekali ke cache browser."
            : "Base (~140 MB) · Higher accuracy for Indonesian & noisy speech · Cached locally."}
      </p>

      <label className="flex items-center gap-2 text-[10.5px] text-ink/85 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={autoPlace}
          onChange={(e) => setAutoPlace(e.target.checked)}
          className="accent-accent"
        />
        <span>
          {isId
            ? "Otomatis pasang subtitle bergaya ke timeline"
            : "Auto-place styled subtitle layers on timeline"}
        </span>
      </label>

      {/* Progress / Generate action */}
      {busy ? (
        <div className="space-y-2 rounded-lg border border-line bg-surface/60 p-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-ink">
              <SpinnerIcon className="h-3.5 w-3.5 shrink-0 text-accent" />
              <span className="truncate">{stageText}</span>
            </span>
            {stage === "loading" && progress > 0 && (
              <span className="font-mono text-[10.5px] tabular-nums text-accent shrink-0">
                {Math.round(progress)}%
              </span>
            )}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-line">
            <div
              className={`h-full rounded-full bg-accent transition-[width] duration-200 ${
                stage === "transcribing" || stage === "decoding" ? "animate-pulse" : ""
              }`}
              style={{
                width:
                  stage === "loading"
                    ? `${Math.max(4, progress)}%`
                    : stage === "transcribing"
                      ? "78%"
                      : "30%",
              }}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-mono text-[10px] text-muted">{progressLabel}</span>
            <button
              type="button"
              onClick={handleCancel}
              className="text-[10.5px] font-medium text-muted underline-offset-2 hover:text-ink hover:underline cursor-pointer shrink-0"
            >
              {isId ? "Batal" : "Cancel"}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void handleGenerate()}
          disabled={!canGenerate}
          className="btn btn-primary h-8 w-full justify-center py-0 text-[11.5px] whitespace-nowrap"
        >
          <Captions className="h-3.5 w-3.5" />
          {segments.length > 0
            ? isId
              ? "Buat ulang caption"
              : "Regenerate captions"
            : isId
              ? "Generate caption otomatis"
              : "Generate captions"}
        </button>
      )}
        </>
      )}

      {/* Error */}
      {errorMsg && (
        <p className="rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-2 text-[11px] leading-snug text-red-700 dark:text-red-300">
          {errorMsg}
        </p>
      )}

      {/* Notice */}
      {notice && (
        <p className="text-[10.5px] font-medium text-accent">{notice}</p>
      )}

      {/* Pacing + Style + Placement (shown before generating in AI mode and whenever segments exist) */}
      {(segments.length > 0 || captionMode === "ai") && (
        <div className="space-y-3 border-t border-line pt-3">
          {/* Words per caption */}
          <div className="space-y-1">
            <div className="flex items-baseline justify-between text-[10.5px]">
              <span className="font-medium text-muted">
                {isId ? "Kata per caption" : "Words per caption"}
              </span>
              {segments.length > 0 && (
                <span className="font-mono tabular-nums text-muted">
                  {segments.length} {isId ? "baris" : "lines"}
                </span>
              )}
            </div>
            <div className="grid grid-cols-6 gap-1">
              {WORDS_PER_CAPTION_OPTIONS.map((count) => {
                const active = wordsPerCaption === count;
                return (
                  <button
                    key={count}
                    type="button"
                    onClick={() => handleWordsPerCaptionChange(count)}
                    className={`focus-ring rounded-md border py-1 font-mono text-[10.5px] tabular-nums transition cursor-pointer whitespace-nowrap ${
                      active
                        ? "border-accent bg-accent text-accent-ink font-semibold"
                        : "border-line bg-surface/60 text-ink hover:border-line-strong"
                    }`}
                  >
                    {count === 0 ? (isId ? "Penuh" : "Full") : count}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Style presets */}
          <div className="space-y-1">
            <span className="block text-[10.5px] font-medium text-muted">
              {isId ? "Gaya caption" : "Caption style"}
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {CAPTION_STYLE_PRESETS.map((preset) => {
                const active = styleId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setStyleId(preset.id)}
                    className={`focus-ring flex flex-col items-center gap-1 rounded-lg border px-2 py-2 transition cursor-pointer ${
                      active
                        ? "border-accent bg-accent/[0.08]"
                        : "border-line bg-surface/50 hover:border-line-strong"
                    }`}
                  >
                    <span
                      className="rounded px-1.5 py-0.5 text-[11px] font-bold leading-none"
                      style={{
                        backgroundColor: preset.previewBg,
                        color: preset.previewColor,
                        textShadow: preset.previewOutline,
                      }}
                    >
                      Aa Bb
                    </span>
                    <span className="text-[10px] font-medium text-muted">
                      {isId ? preset.labelId : preset.labelEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Position + Case */}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <span className="block text-[10.5px] font-medium text-muted">
                {isId ? "Posisi" : "Position"}
              </span>
              <Segmented<CaptionPlacement>
                value={placement}
                onChange={setPlacement}
                options={[
                  { value: "bottom", label: isId ? "Bawah" : "Bot" },
                  { value: "lower", label: isId ? "Sedang" : "Low" },
                  { value: "center", label: isId ? "Tengah" : "Mid" },
                ]}
              />
            </div>
            <div className="space-y-1">
              <span className="block text-[10.5px] font-medium text-muted">
                {isId ? "Huruf" : "Case"}
              </span>
              <Segmented<TextTransform>
                value={casing}
                onChange={setCasing}
                options={[
                  { value: "none", label: "Aa" },
                  { value: "uppercase", label: "AB" },
                  { value: "lowercase", label: "ab" },
                ]}
              />
            </div>
          </div>

          {segments.length > 0 && (
            <>
          {/* Transcript Editor */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-medium text-muted">
                {isId ? "Edit transkrip" : "Edit transcript"}
              </span>
              <button
                type="button"
                onClick={addEmptySegment}
                className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-accent hover:underline cursor-pointer"
              >
                <Plus className="h-3 w-3" /> {isId ? "Tambah" : "Add line"}
              </button>
            </div>
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
              {segments.map((seg, idx) => (
                <div
                  key={seg.id}
                  className="space-y-1 rounded-lg border border-line bg-surface/60 p-2"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSeek?.(seg.start)}
                        title={isId ? "Loncat ke waktu ini" : "Jump to timestamp"}
                        className="font-mono text-[10px] tabular-nums text-accent hover:underline cursor-pointer"
                      >
                        {formatTime(seg.start, true)}
                      </button>
                      <span className="text-[10px] text-muted">→</span>
                      <input
                        type="number"
                        step={0.1}
                        min={0}
                        max={transcriptDuration}
                        value={seg.end}
                        onChange={(e) =>
                          updateSegment(seg.id, { end: Number(e.target.value) || seg.end })
                        }
                        className="w-12 rounded border border-line bg-paper px-1 py-0 text-center font-mono text-[10px] tabular-nums text-ink"
                      />
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => splitSegment(seg.id)}
                        disabled={seg.text.trim().split(/\s+/).length < 2}
                        title={isId ? "Pisah baris" : "Split line"}
                        className="rounded p-1 text-muted hover:bg-paper hover:text-ink disabled:opacity-30 cursor-pointer"
                      >
                        <Scissors className="h-3 w-3" />
                      </button>
                      {idx < segments.length - 1 && (
                        <button
                          type="button"
                          onClick={() => mergeWithNext(seg.id)}
                          title={isId ? "Gabung dengan berikutnya" : "Merge with next"}
                          className="rounded p-1 text-muted hover:bg-paper hover:text-ink cursor-pointer"
                        >
                          <Merge className="h-3 w-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => deleteSegment(seg.id)}
                        title={isId ? "Hapus baris" : "Delete line"}
                        className="rounded p-1 text-muted hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={seg.text}
                    onChange={(e) => updateSegment(seg.id, { text: e.target.value })}
                    className="input h-7 w-full px-2 py-0 text-[11.5px]"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Replace existing toggle */}
          {hasExistingCaptions && (
            <label className="flex items-center gap-2 text-[10.5px] text-muted cursor-pointer select-none">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
                className="accent-accent"
              />
              <span>
                {isId
                  ? "Ganti caption otomatis sebelumnya"
                  : "Replace previous auto-caption layers"}
              </span>
            </label>
          )}

          {/* Apply & Export */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={handleApply}
              className="btn btn-primary h-8 w-full justify-center py-0 text-[11.5px] whitespace-nowrap"
            >
              {isId
                ? `Terapkan ${segments.length} caption ke timeline`
                : `Apply ${segments.length} captions to timeline`}
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleExport("srt")}
                className="btn h-7 justify-center py-0 text-[10.5px] whitespace-nowrap"
              >
                <Download className="h-3 w-3" /> Export SRT
              </button>
              <button
                type="button"
                onClick={() => handleExport("vtt")}
                className="btn h-7 justify-center py-0 text-[10.5px] whitespace-nowrap"
              >
                <Download className="h-3 w-3" /> Export VTT
              </button>
            </div>
          </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
