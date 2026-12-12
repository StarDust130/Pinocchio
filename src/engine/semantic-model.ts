export const semanticModel = {
  id: "Xenova/nli-deberta-v3-xsmall",
  revision: "2a4f614a701367a02d51389039afc998faeda637",
  dtype: "q8",
  device: "wasm",
} as const;

export const modelBytes = 95_904_560;
export const tokenLimit = 512;

export async function hasCachedSemanticModel() {
  try {
    const cache = await caches.open("transformers-cache");
    const base = `https://huggingface.co/${semanticModel.id}/resolve/${semanticModel.revision}/`;
    const runtime =
      "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/ort-wasm-simd-threaded";
    const files = [
      "config.json",
      "tokenizer_config.json",
      "tokenizer.json",
      "onnx/model_quantized.onnx",
    ];
    const model = await Promise.all(
      files.map((file) => cache.match(base + file)),
    );
    if (model.some((response) => !response?.ok)) return false;
    const variants = await Promise.all(
      ["", ".asyncify"].map(async (variant) =>
        (
          await Promise.all(
            [".mjs", ".wasm"].map((ext) =>
              cache.match(runtime + variant + ext),
            ),
          )
        ).every((response) => response?.ok),
      ),
    );
    return (
      variants.every(Boolean) ||
      variants[
        /Version\/(?:[0-9]|1[0-9]|2[0-5])\..*Safari/u.test(
          navigator.userAgent,
        ) && !("gpu" in navigator)
          ? 0
          : 1
      ]
    );
  } catch {
    return false;
  }
}
