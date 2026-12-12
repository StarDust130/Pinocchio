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
    "package-lock.json",
  ]) {
    hash.update(path + "\0");
    hash.update(readFileSync(path));
    hash.update("\0");
  }
  return `sha256:${hash.digest("hex")}`;
}
