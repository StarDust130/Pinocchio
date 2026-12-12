import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

export function engineVersion() {
  const hash = createHash("sha256");
  const files = readdirSync("src/engine")
    .filter((name) => name.endsWith(".ts"))
    .sort();
  for (const path of [
    ...files.map((file) => `src/engine/${file}`),
    "src/lib/nli-score.ts",
    "src/lib/semantic.worker.ts",
    "src/deep/contracts.ts",
    "src/deep/judge.ts",
    "src/deep/retrieval.ts",
    "src/deep/client.ts",
    "src/deep/deep.worker.ts",
    "src/deep/cache.ts",
    "src/server/deep-cloudflare.ts",
    "src/server/benchmark-ledger.ts",
    "src/benchmark/data.ts",
    "src/benchmark/budget.ts",
    "src/benchmark/runner.ts",
    "src/benchmark/deep.ts",
    "src/benchmark/insights.ts",
    "cli/benchmark.ts",
    "src/server/deep-gateway.ts",
    "src/server/deep-route.ts",
    "package-lock.json",
  ]) {
    hash.update(path + "\0");
    hash.update(readFileSync(path));
    hash.update("\0");
  }
  return `sha256:${hash.digest("hex")}`;
}
