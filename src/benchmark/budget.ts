import { DEEP_LIMITS } from "../deep/contracts";
import { fullReferenceFits } from "../deep/judge";
import { prepareChunks } from "../deep/retrieval";
import type { BenchmarkCase } from "./data";
import type { Track } from "./runner";

export type DeepPolicy = {
  gateway?: number;
  cloudflare?: number;
  maxUsd?: number;
  concurrency?: 1 | 2;
};

export const providerCaps = { gateway: 48, cloudflare: 112 } as const;
// Conservative local planning weights in cents per attempt. These are not
// quoted provider rates or a guarantee about the eventual invoice.
export const reserveCents = { gateway: 2, cloudflare: 1 } as const;

export function deepBudget(
  cases: readonly BenchmarkCase[],
  tracks: readonly Track[],
  policy: DeepPolicy = {},
) {
  let checks = 0,
    indexed = 0,
    batches = 0;
  const seen = new Set<string>();
  for (const item of cases) {
    let prepare = false;
    for (const track of tracks) {
      const atomic = track === "atomic" ? true : undefined;
      const answers = atomic
        ? item.claims.map((gold) => gold.standalone)
        : [item.answer];
      checks += answers.length;
      for (const answer of answers) {
        if (!fullReferenceFits(item.sources, answer, atomic)) {
          indexed++;
          prepare = true;
        }
      }
    }
    if (!prepare) continue;
    for (const sourceId of new Set(
      item.sources.map((source) => source.sourceId),
    )) {
      const group = item.sources.filter(
        (source) => source.sourceId === sourceId,
      );
      const key = JSON.stringify(group.map(({ page, text }) => [page, text]));
      if (seen.has(key)) continue;
      seen.add(key);
      batches += Math.ceil(prepareChunks(group).length / DEEP_LIMITS.batch);
    }
  }
  const gateway = policy.gateway ?? Math.min(providerCaps.gateway, checks * 6);
  const cloudflare =
    policy.cloudflare ??
    Math.min(providerCaps.cloudflare, (indexed + batches) * 3);
  const maxUsd =
    policy.maxUsd ??
    (gateway * reserveCents.gateway + cloudflare * reserveCents.cloudflare) /
      100;
  const concurrency = policy.concurrency ?? 2;
  if (
    !Number.isSafeInteger(gateway) ||
    gateway < 1 ||
    gateway > providerCaps.gateway ||
    !Number.isSafeInteger(cloudflare) ||
    cloudflare < 0 ||
    cloudflare > providerCaps.cloudflare ||
    !Number.isFinite(maxUsd) ||
    maxUsd < 0.02 ||
    maxUsd > 2.08 ||
    ![1, 2].includes(concurrency)
  )
    throw new Error(
      "Invalid Deep budget. Use 1–48 Gateway attempts, 0–112 Cloudflare attempts, $0.02–2.08 reserved and 1–2 workers.",
    );
  return {
    gateway,
    cloudflare,
    maxUsd,
    checks,
    sample: cases.length <= 3,
    concurrency,
    operations: checks * 2 + indexed + batches,
    inputTokenAllowance:
      gateway * (DEEP_LIMITS.promptBytes + 2048) +
      cloudflare * DEEP_LIMITS.embeddingBytes * DEEP_LIMITS.batch,
    outputTokenAllowance: gateway * DEEP_LIMITS.outputTokens,
  };
}
