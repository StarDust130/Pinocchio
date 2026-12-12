import { DeepRequestError, type DeepSession } from "../deep/client";
import { INDEX_VERSION, JUDGE_MODEL } from "../deep/contracts";
import type { DeepUsage } from "../engine/types";
import type { BenchmarkCase } from "./data";
import type { Engine, Track } from "./runner";
import { deepBudget, type DeepPolicy } from "./budget";

export { deepBudget } from "./budget";

export function deepBenchmarkOperations(
  cases: readonly BenchmarkCase[],
  tracks: readonly Track[],
) {
  return deepBudget(cases, tracks).operations;
}

export function deepBenchmarkEngine(
  session: DeepSession,
  runtime: string,
  policy: DeepPolicy = {},
): Engine {
  let id = "";
  let preparing = Promise.resolve();
  return {
    id: "deep",
    model: {
      id: JUDGE_MODEL,
      revision: "Gateway runtime",
      dtype: "Hosted",
      device: runtime,
    },
    concurrency: policy.concurrency ?? 2,
    policy: (cases, tracks) => ({
      ...deepBudget(cases, tracks, policy),
      indexVersion: INDEX_VERSION,
    }),
    async setup(signal, context) {
      id = context.runId;
      const { gateway, cloudflare, maxUsd, concurrency } = deepBudget(
        context.cases,
        context.tracks,
        policy,
      );
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (typeof window === "undefined")
        headers.Origin = new URL(session.endpoint).origin;
      const response = await fetch(session.endpoint, {
        method: "PUT",
        headers,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
        body: JSON.stringify({
          id,
          consent: true,
          resume: context.resume,
          fingerprint: context.fingerprint,
          caseIds: context.cases.map((item) => item.id),
          tracks: context.tracks,
          engineVersion: context.environment.engineVersion,
          runtime: context.environment.runtime,
          gateway,
          cloudflare,
          maxUsd,
          concurrency,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.authorized !== true)
        throw new DeepRequestError(
          data?.error ?? "Deep could not authorize this run.",
          response.status,
          undefined,
          data?.code,
          response.headers.get("Retry-After"),
        );
    },
    async check(input, signal, observe) {
      const observed: DeepUsage[] = [];
      const worker = session.benchmarkWorker(id, observed);
      const needsPreparation = () =>
        worker.needsPreparation(
          input.sources ?? [],
          input.answer,
          input.atomic,
        );
      const preparationUsage: DeepUsage[] = [];
      let preparationMs = 0;
      try {
        if (needsPreparation()) {
          const pending = preparing.then(async () => {
            signal.throwIfAborted();
            if (!needsPreparation()) return;
            const started = performance.now();
            await worker.run(input, {
              signal,
              prepareOnly: true,
              onPreparationUsage: (usage) => preparationUsage.push(usage),
            });
            preparationMs = performance.now() - started;
          });
          preparing = pending.catch(() => {});
          await pending;
        }
        const result = await worker.run(input, { signal });
        if (!result) throw new Error("Deep did not return a benchmark result.");
        return {
          ...result,
          retrieval: { ...result.retrieval, preparationUsage, preparationMs },
        };
      } catch (error) {
        observe?.(observed);
        throw error;
      }
    },
    close: () => session.reset(),
  };
}
