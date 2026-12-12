import type { ProgressInfo } from "@huggingface/transformers";
import { evaluateSemantic, type ScorePair } from "../engine/semantic.ts";
import {
  modelBytes,
  semanticModel,
  tokenLimit,
} from "../engine/semantic-model.ts";
import type { SemanticRequest, SemanticResponse } from "./semantic-client.ts";

let score: ScorePair | undefined;
function send(response: SemanticResponse) {
  self.postMessage(response);
}

async function load(cacheOnly: boolean): Promise<ScorePair> {
  const { AutoTokenizer, AutoModelForSequenceClassification, env } =
    await import("@huggingface/transformers");
  env.allowLocalModels = false;
  if (cacheOnly) {
    // Keep model URL resolution enabled. The fetch override enforces cache-only
    // access without triggering the library's disabled-sources guard.
    env.fetch = async (url) => {
      const response = await (
        await caches.open(env.cacheKey)
      ).match(String(url));
      if (!response?.ok) throw new Error("Incomplete model cache.");
      return response;
    };
  }
  // Transformers.js 4.3.2 probes tokenizer metadata without the revision option.
  env.remotePathTemplate = `{model}/resolve/${semanticModel.revision}/`;
  const wasm = env.backends.onnx.wasm;
  if (!wasm) throw new Error("WASM backend unavailable.");
  wasm.numThreads = 1;
  let runtime: (() => Promise<void>) | undefined;
  const paths = wasm.wasmPaths;
  if (paths && typeof paths === "object" && paths.mjs && paths.wasm) {
    env.useWasmCache = false;
    const asset = async (url: string | URL) => {
      const cache = await caches.open(env.cacheKey).catch(() => undefined);
      const hit = await cache?.match(url.toString());
      if (hit?.ok) return hit;
      if (cacheOnly) throw new Error("Incomplete runtime cache.");
      const response = await fetch(url);
      if (!response.ok) throw new Error("Runtime download failed.");
      await cache?.put(url.toString(), response.clone()).catch(() => {});
      return response;
    };
    // Resolve both runtime files through Cache Storage, including the factory
    // that ONNX would otherwise be able to import directly from the CDN.
    const binaryUrl = paths.wasm;
    const factoryUrl = paths.mjs;
    const loadRuntime = async () => {
      const [binary, factory] = await Promise.all([
        asset(binaryUrl),
        asset(factoryUrl),
      ]);
      wasm.wasmBinary = await binary.arrayBuffer();
      const factoryBlob = URL.createObjectURL(
        new Blob([await factory.text()], { type: "text/javascript" }),
      );
      wasm.wasmPaths = { wasm: binaryUrl, mjs: factoryBlob };
    };
    // Initialize assets just before the session, so downloads stay sequential with the tokenizer.
    runtime = loadRuntime;
  }
  const sizes = new Map<string, number>([
    ["config.json", 1038],
    ["tokenizer_config.json", 384],
    ["tokenizer.json", 8_656_551],
    ["onnx/model_quantized.onnx", 87_246_587],
  ]);
  const received = new Map<string, number>();
  let last = 0;
  function progress(event: ProgressInfo) {
    if (event.status !== "progress" && event.status !== "done") return;
    const size = sizes.get(event.file);
    if (!size) return;
    received.set(
      event.file,
      Math.max(
        received.get(event.file) ?? 0,
        event.status === "done" ? size : Math.min(event.loaded, size),
      ),
    );
    const bytes = [...received.values()].reduce((sum, value) => sum + value, 0);
    if (bytes === modelBytes) {
      if (last < modelBytes) send({ type: "initialize" });
      last = bytes;
    } else if (bytes - last >= 128 * 1024) {
      last = bytes;
      send({ type: "download", bytes });
    }
  }
  const options = {
    revision: semanticModel.revision,
    progress_callback: progress,
  };
  const tokenizer = await AutoTokenizer.from_pretrained(
    semanticModel.id,
    options,
  );
  await runtime?.();
  const model = await AutoModelForSequenceClassification.from_pretrained(
    semanticModel.id,
    {
      ...options,
      dtype: semanticModel.dtype,
      device: semanticModel.device,
    },
  );
  const { id2label: labels } = model.config as {
    id2label?: Record<number, string>;
  };
  if (
    labels?.[0] !== "contradiction" ||
    labels[1] !== "entailment" ||
    labels[2] !== "neutral"
  ) {
    throw new Error("Unexpected model label mapping.");
  }
  return async (premise, hypothesis) => {
    const input = tokenizer(premise, {
      text_pair: hypothesis,
      truncation: false,
    });
    try {
      if (input.input_ids.size > tokenLimit) return null;
      const { logits } = await model(input);
      try {
        const [contradiction, entailment, neutral] = Array.from(
          logits.data as Float32Array,
        );
        const max = Math.max(contradiction, entailment, neutral);
        const c = Math.exp(contradiction - max);
        const e = Math.exp(entailment - max);
        const n = Math.exp(neutral - max);
        const sum = c + e + n;
        return {
          contradiction: c / sum,
          entailment: e / sum,
          neutral: n / sum,
        };
      } finally {
        logits.dispose();
      }
    } finally {
      for (const tensor of Object.values(input)) tensor?.dispose();
    }
  };
}

self.addEventListener(
  "message",
  async ({ data }: MessageEvent<SemanticRequest>) => {
    try {
      if (data.type === "load") {
        score ??= await load(data.cacheOnly ?? false);
        send({ type: "ready" });
      } else {
        if (!score) throw new Error("Model unavailable.");
        const result = await evaluateSemantic(
          data.input,
          score,
          (checked, total) => send({ type: "progress", checked, total }),
        );
        send({ type: "result", result });
      }
    } catch {
      send({ type: "error" });
    }
  },
);
