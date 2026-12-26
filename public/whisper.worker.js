// Static module Web Worker for on-device Whisper transcription in the browser.
// Served from /public to avoid Next.js Turbopack bundling issues with ONNX runtimes.

import { env, pipeline } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3";

env.allowLocalModels = false;
env.useBrowserCache = true;

let transcriber = null;
let loadedModel = null;
let activeDevice = null;
let lastProgressAt = 0;

const MODEL_IDS = {
  tiny: "onnx-community/whisper-tiny",
  base: "onnx-community/whisper-base",
};

function makeProgressCallback(modelKey) {
  return (info) => {
    const now = performance.now();
    const isDone = info.status === "done" || info.status === "ready";
    if (!isDone && now - lastProgressAt < 80) return;
    lastProgressAt = now;
    if (info.status === "progress" || info.status === "initiate" || info.status === "done") {
      self.postMessage({
        status: "loading",
        model: modelKey,
        file: info.file || "",
        progress: typeof info.progress === "number" ? info.progress : null,
        loaded: typeof info.loaded === "number" ? info.loaded : null,
        total: typeof info.total === "number" ? info.total : null,
      });
    }
  };
}

async function ensurePipeline(modelKey) {
  const modelId = MODEL_IDS[modelKey] || MODEL_IDS.tiny;
  if (transcriber && loadedModel === modelId) {
    return transcriber;
  }

  // Dispose previous pipeline before switching models to reclaim memory.
  if (transcriber && typeof transcriber.dispose === "function") {
    try {
      await transcriber.dispose();
    } catch {
      // ignore disposal failures
    }
  }
  transcriber = null;
  loadedModel = null;
  activeDevice = null;

  const progress_callback = makeProgressCallback(modelKey);
  self.postMessage({ status: "loading", model: modelKey, progress: 0 });

  const hasWebGPU = typeof navigator !== "undefined" && "gpu" in navigator;
  if (hasWebGPU) {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        transcriber = await pipeline("automatic-speech-recognition", modelId, {
          device: "webgpu",
          dtype: {
            encoder_model: "fp32",
            decoder_model_merged: "q4",
          },
          progress_callback,
        });
        loadedModel = modelId;
        activeDevice = "webgpu";
        self.postMessage({ status: "ready", model: modelKey, device: activeDevice });
        return transcriber;
      }
    } catch {
      // Fall back cleanly to WASM below.
    }
  }

  try {
    transcriber = await pipeline("automatic-speech-recognition", modelId, {
      device: "wasm",
      dtype: "q8",
      progress_callback,
    });
    loadedModel = modelId;
    activeDevice = "wasm";
  } catch {
    transcriber = await pipeline("automatic-speech-recognition", modelId, {
      device: "wasm",
      progress_callback,
    });
    loadedModel = modelId;
    activeDevice = "wasm";
  }

  self.postMessage({ status: "ready", model: modelKey, device: activeDevice });
  return transcriber;
}

self.addEventListener("message", async (event) => {
  const { type, audio, model = "tiny", language = "auto" } = event.data || {};

  try {
    if (type === "load") {
      await ensurePipeline(model);
      return;
    }

    if (type === "transcribe") {
      if (!audio || !(audio instanceof Float32Array) || audio.length === 0) {
        self.postMessage({
          status: "error",
          message: "No audio samples received for transcription.",
        });
        return;
      }

      const pipe = await ensurePipeline(model);
      self.postMessage({ status: "transcribing", model, device: activeDevice });

      const options = {
        chunk_length_s: 30,
        stride_length_s: 5,
        task: "transcribe",
        return_timestamps: "word",
      };
      if (language && language !== "auto") {
        options.language = language;
      }

      let output;
      try {
        output = await pipe(audio, options);
      } catch {
        // Fallback to segment-level timestamps if word-level fails.
        output = await pipe(audio, {
          ...options,
          return_timestamps: true,
        });
      }

      self.postMessage({
        status: "complete",
        output: {
          text: output?.text || "",
          chunks: Array.isArray(output?.chunks) ? output.chunks : [],
        },
      });
    }
  } catch (err) {
    self.postMessage({
      status: "error",
      message: err instanceof Error ? err.message : String(err),
    });
  }
});
