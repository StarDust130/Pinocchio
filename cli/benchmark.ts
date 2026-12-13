import { createHash } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { cases, suites } from "../src/benchmark/data.ts";
import { deepBenchmarkEngine, deepBudget } from "../src/benchmark/deep.ts";
import {
  runBenchmark,
  tracks,
  type BenchmarkReport,
  type Engine,
  type Track,
} from "../src/benchmark/runner.ts";
import { isReport } from "../src/benchmark/insights.ts";
import { engineVersion } from "../src/benchmark/engine-version.ts";
import { evaluate } from "../src/engine/evaluate.ts";
import { evaluateSemantic, type ScorePair } from "../src/engine/semantic.ts";
import { semanticModel } from "../src/engine/semantic-model.ts";
import { nliScorer } from "../src/lib/nli-score.ts";

const weights = {
  "config.json":
    "ec0bd14cc28640326474399cd61d38ccd52b64900228799d0f81debda8c4bc53",
  "tokenizer.json":
    "a86f883318afa11c8c10466f1bf4efaeb6ded28a52cbe57217a8fa0d0a2a87df",
  "tokenizer_config.json":
    "d8d3bb123b99317634d5ee3d1d2d8b2ddb01510a0654687fc2639a5347a7291f",
  "onnx/model_quantized.onnx":
    "3fac2500c45c75af42c7711de0d1b93d59577456100208be0dc1f9e8811946b6",
};

async function main() {
  const { values } = parseArgs({
    options: {
      engine: { type: "string", default: "quick" },
      suite: { type: "string", default: "held-out" },
      track: { type: "string", default: "end-to-end" },
      sample: { type: "boolean" },
      checkpoint: { type: "string" },
      resume: { type: "string" },
      concurrency: { type: "string" },
      gateway: { type: "string" },
      cloudflare: { type: "string" },
      "max-usd": { type: "string" },
      model: { type: "string" },
      category: { type: "string" },
      case: { type: "string" },
      out: { type: "string" },
      "allow-cloud": { type: "boolean" },
      "deep-url": { type: "string", default: "http://127.0.0.1:3000" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(
      "npm run benchmark -- [--suite development|validation|held-out|all] [--engine quick|semantic|both|deep|all] [--track atomic|end-to-end|both] [--sample] [--case ID,ID] [--checkpoint FILE] [--resume FILE] [--concurrency 1|2] [--gateway N] [--cloudflare N] [--max-usd USD] [--category ID] [--model LOCAL_PINNED_Q8_PATH] [--allow-cloud] [--deep-url http://127.0.0.1:3000] [--out FILE]",
    );
    return;
  }
  if (
    !["quick", "semantic", "both", "deep", "all"].includes(values.engine) ||
    ![...tracks, "both"].includes(values.track) ||
    ![...suites, "all"].includes(values.suite)
  )
    throw new Error("Invalid engine, track or suite. Use --help.");
  const ids = values.case?.split(",");
  const filtered = cases.filter(
    (item) =>
      (values.suite === "all" || item.suite === values.suite) &&
      (!ids || ids.includes(item.id)) &&
      (!values.category ||
        item.categories.some((tag) => tag === values.category)),
  );
  if (ids && filtered.length !== ids.length)
    throw new Error(
      "Every requested case must be distinct and match the selected suite and category.",
    );
  const selected = values.sample ? filtered.slice(0, 3) : filtered;
  if (!selected.length) throw new Error("No cases match the selected filters.");
  const selectedTracks =
    values.track === "both" ? tracks : [values.track as Track];
  const engines: Engine[] = [];
  let resume: BenchmarkReport | undefined;
  if (values.resume) {
    const parsed: unknown = JSON.parse(await readFile(values.resume, "utf8"));
    if (!isReport(parsed)) throw new Error("Invalid benchmark checkpoint.");
    resume = parsed;
  }
  const checkpointPath = values.checkpoint ?? (values.resume ? values.resume :
    (values.engine === "deep" || values.engine === "all")
      ? `${values.out ?? "benchmark"}.${crypto.randomUUID()}.checkpoint.json`
      : undefined);
  if (checkpointPath && values.out === checkpointPath)
    throw new Error("Choose separate output and checkpoint paths.");
  if (
    values.engine === "quick" ||
    values.engine === "both" ||
    values.engine === "all"
  )
    engines.push({ id: "quick", check: (input) => evaluate(input).claims });
  if (
    values.engine === "semantic" ||
    values.engine === "both" ||
    values.engine === "all"
  ) {
    const path = values.model;
    if (!path)
      throw new Error("Pass --model with the pinned local Q8 directory.");
    for (const [name, expected] of Object.entries(weights)) {
      const actual = createHash("sha256")
        .update(await readFile(join(path, name)))
        .digest("hex");
      if (expected !== actual)
        throw new Error(`Pinned model checksum mismatch: ${name}`);
    }
    let dispose: (() => Promise<unknown>) | undefined;
    let score: ScorePair | undefined;
    engines.push({
      id: "semantic",
      model: { ...semanticModel, device: "cpu" },
      async setup() {
        const { AutoTokenizer, AutoModelForSequenceClassification } =
          await import("@huggingface/transformers");
        const options = { local_files_only: true };
        const tokenizer = await AutoTokenizer.from_pretrained(path, options);
        const model = await AutoModelForSequenceClassification.from_pretrained(
          path,
          {
            ...options,
            device: "cpu",
            dtype: semanticModel.dtype,
            session_options: { intraOpNumThreads: 1 },
          },
        );
        dispose = () => model.dispose();
        score = nliScorer(tokenizer, model);
      },
      async check(input, signal) {
        if (!score) throw new Error("Model unavailable.");
        const scorePair = score;
        return (
          await evaluateSemantic(input, (premise, hypothesis) => {
            signal.throwIfAborted();
            return scorePair(premise, hypothesis);
          })
        ).claims;
      },
      async close() {
        await dispose?.();
      },
    });
  }
  if (values.engine === "deep" || values.engine === "all") {
    if (!values["allow-cloud"])
      throw new Error(
        "Use --allow-cloud to authorize sending the selected synthetic benchmark inputs.",
      );
    const policy = {
      concurrency: Number(values.concurrency ?? "2") as 1 | 2,
      gateway:
        values.gateway === undefined ? undefined : Number(values.gateway),
      cloudflare:
        values.cloudflare === undefined ? undefined : Number(values.cloudflare),
      maxUsd:
        values["max-usd"] === undefined ? undefined : Number(values["max-usd"]),
    };
    const budget = deepBudget(selected, selectedTracks, policy);
    console.error(
      "Deep preflight (reserved USD estimate, actual charges may differ)",
      JSON.stringify(budget),
    );
    const url = new URL(values["deep-url"]);
    if (
      url.protocol !== "http:" ||
      !["localhost", "127.0.0.1"].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      throw new Error("--deep-url must be an HTTP loopback origin.");
    const endpoint = new URL("/api/deep", url).href;
    const response = await fetch(endpoint, {
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok || !(await response.json()).available)
      throw new Error(
        "Deep benchmarks require an enabled, loopback development server.",
      );
    const { DeepSession } = await import("../src/deep/client.ts");
    engines.push(
      deepBenchmarkEngine(new DeepSession(endpoint), "Node + Gateway", policy),
    );
  }
  if (checkpointPath && checkpointPath !== values.resume)
    await writeFile(checkpointPath, "", { flag: "wx", mode: 0o600 });
  if (values.out) await writeFile(values.out, "", { flag: "wx", mode: 0o600 });
  async function writeSnapshot(path: string, report: unknown) {
    const temp = path + "." + crypto.randomUUID() + ".tmp";
    await writeFile(temp, JSON.stringify(report) + "\n", {
      flag: "wx",
      mode: 0o600,
      flush: true,
    });
    await rename(temp, path);
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  try {
    const version = engineVersion();
    const run = () => runBenchmark({
      resume,
      checkpoint: checkpointPath
        ? (report) => writeSnapshot(checkpointPath, report)
        : undefined,
      cases: selected,
      engines,
      tracks: selectedTracks,
      signal: controller.signal,
      environment: {
        engineVersion: version,
        runtime: `Node ${process.version} · ${process.platform}/${process.arch} · CPU`,
        hardware: `${cpus()[0]?.model ?? "Unknown CPU"} · ${cpus().length} logical cores`,
      },
    });
    let report;
    for (;;) {
      const wait = (resume?.pauseUntil ?? 0) - Date.now();
      if (wait > 0) {
        console.error(`Deep cooldown. Checkpoint saved. Resuming after ${Math.ceil(wait / 1000)}s.`);
        await delay(wait + 1000, undefined, { signal: controller.signal });
      }
      report = await run();
      if (checkpointPath) await writeSnapshot(checkpointPath, report);
      if (controller.signal.aborted || !report.pauseUntil || report.status === "completed") break;
      resume = report;
    }
    if (values.out) await writeSnapshot(values.out, report);
    else console.log(JSON.stringify(report));
    if (report.status !== "completed")
      process.exitCode = report.status === "cancelled" ? 130 : 1;
  } finally {
    process.removeListener("SIGINT", cancel);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
