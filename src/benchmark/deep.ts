import type { DeepSession } from "../deep/client";
import { byteLength, DEEP_LIMITS, JUDGE_MODEL } from "../deep/contracts";
import { prepareChunks } from "../deep/retrieval";
import type { DeepUsage } from "../engine/types";
import type { BenchmarkCase } from "./data";
import type { Engine, Track } from "./runner";

const maxOperations = 16;

/** Conservative logical-operation limit for an explicitly approved sample. */
export function deepBenchmarkOperations(cases: readonly BenchmarkCase[], tracks: readonly Track[]) {
  let operations = 0;
  for (const item of cases) {
    const checks = tracks.reduce((total, track) => total + (track === "atomic" ? item.claims.length : 1), 0);
    const indexed = item.sources.reduce((bytes, { text }) => bytes + byteLength(text), 0) > DEEP_LIMITS.fullBytes;
    operations += checks * (indexed ? 3 : 2);
    if (indexed) {
      const counts = new Map<string, number>();
      for (const { evidence } of prepareChunks(item.sources)) {
        counts.set(evidence.sourceId, (counts.get(evidence.sourceId) ?? 0) + 1);
      }
      for (const count of counts.values()) operations += Math.ceil(count / DEEP_LIMITS.batch);
    }
  }
  if (operations > maxOperations)
    throw new Error("Deep benchmarks are limited to 16 cloud operations per run. Select a smaller scenario subset.");
  return operations;
}

export function deepBenchmarkEngine(session: DeepSession, runtime: string): Engine {
  let blocked = false;
  return {
    id: "deep",
    model: { id: JUDGE_MODEL, revision: "Gateway runtime", dtype: "Hosted", device: runtime },
    async check(input, signal) {
      if (blocked) throw new Error("Deep stopped cloud requests for this run after an earlier failure.");
      try {
        const started = performance.now();
        const needsPreparation = session.needsPreparation(input.sources ?? []);
        const preparationUsage: DeepUsage[] = [];
        if (needsPreparation) await session.run(input, {
          signal, prepareOnly: true, onPreparationUsage: (usage) => preparationUsage.push(usage),
        });
        const preparationMs = needsPreparation ? performance.now() - started : 0;
        const result = await session.run(input, { signal });
        if (!result) throw new Error("Deep did not return a benchmark result.");
        return { ...result, retrieval: {
          ...result.retrieval, preparationMs, preparationUsage: [...preparationUsage, ...result.retrieval.preparationUsage],
        } };
      } catch (error) {
        blocked = true;
        throw error;
      }
    },
    close: () => session.reset(),
  };
}
