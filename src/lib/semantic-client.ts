import type { EvaluationInput, SemanticResult } from "../engine/index.ts";

export type SemanticRequest =
  | { type: "load"; cacheOnly?: boolean }
  | {
      type: "evaluate";
      input: EvaluationInput;
    };

export type SemanticActivity =
  | { type: "download"; bytes: number }
  | { type: "initialize" }
  | { type: "progress"; checked: number; total: number };

export type SemanticResponse =
  | SemanticActivity
  | { type: "ready" }
  | { type: "result"; result: SemanticResult }
  | { type: "error" };

export function createSemanticWorker() {
  return new Worker(new URL("./semantic.worker.ts", import.meta.url), {
    type: "module",
    name: "pinocchio-semantic",
  });
}

// The workspace allows one active request per worker. A failed request retires
// that worker, so a late response cannot be mistaken for a later request.
export function semanticRequest(
  worker: Worker,
  request: SemanticRequest,
  signal: AbortSignal,
  onActivity: (activity: SemanticActivity) => void,
): Promise<SemanticResult | undefined> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const loading = request.type === "load";
    const timeout = window.setTimeout(
      () => {
        fail(
          loading
            ? "Model setup timed out. Check your connection and retry."
            : "The local check timed out. Try a shorter input or run Quick.",
        );
      },
      loading ? 300_000 : 30_000,
    );

    function cleanup() {
      window.clearTimeout(timeout);
      worker.removeEventListener("message", message);
      worker.removeEventListener("error", workerError);
      worker.removeEventListener("messageerror", workerError);
      signal.removeEventListener("abort", abort);
    }

    function fail(reason: string) {
      cleanup();
      worker.terminate();
      reject(new Error(reason));
    }

    function abort() {
      cleanup();
      worker.terminate();
      reject(signal.reason);
    }

    function workerError() {
      fail(
        loading
          ? "This browser could not start the local model. Check your connection and available memory, then retry."
          : "The local model could not finish. Try a shorter input or run Quick.",
      );
    }

    function message({ data }: MessageEvent<SemanticResponse>) {
      switch (data.type) {
        case "error":
          workerError();
          break;
        case "ready":
          cleanup();
          resolve(undefined);
          break;
        case "result":
          cleanup();
          resolve(data.result);
          break;
        default:
          onActivity(data);
      }
    }

    worker.addEventListener("message", message);
    worker.addEventListener("error", workerError);
    worker.addEventListener("messageerror", workerError);
    signal.addEventListener("abort", abort, { once: true });
    try {
      worker.postMessage(request);
    } catch {
      workerError();
    }
  });
}
