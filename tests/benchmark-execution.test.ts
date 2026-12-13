import { describe, expect, it } from "vitest";
import { cases } from "../src/benchmark/data";
import {
  runBenchmark,
  summarize,
  type BenchmarkReport,
  type CaseRun,
} from "../src/benchmark/runner";
import { evaluate } from "../src/engine/evaluate";

const environment = { runtime: "unit", engineVersion: "1" };

describe("checkpointed measurement", () => {
  it("resumes an interrupted measurement more than five times under the same identity", async () => {
    const options = {
      cases: cases.slice(0, 1),
      tracks: ["end-to-end"] as const,
      environment,
      engines: [{ id: "quick", check: (input: Parameters<typeof evaluate>[0]) => evaluate(input).claims }],
    };
    const signal = AbortSignal.abort();
    let report = await runBenchmark({ ...options, signal });
    const { runId } = report;
    for (let i = 0; i < 7; i++)
      report = await runBenchmark({ ...options, resume: report, signal });
    report = await runBenchmark({ ...options, resume: report });
    expect(report).toMatchObject({ runId, status: "completed", attempts: 9 });
  });
  it("retains atomic work on cancel, rejects changed selections and never repeats finished units", async () => {
    const controller = new AbortController();
    let partial: BenchmarkReport | undefined;
    const calls: string[] = [];
    const options = {
      cases: cases.slice(0, 2),
      tracks: ["atomic"] as const,
      environment,
      engines: [
        {
          id: "quick",
          check(input: Parameters<typeof evaluate>[0]) {
            calls.push(input.answer);
            return evaluate(input).claims;
          },
        },
      ],
    };
    const result = await runBenchmark({
      ...options,
      signal: controller.signal,
      checkpoint(report) {
        partial = JSON.parse(JSON.stringify(report));
        if (calls.length === 2) controller.abort();
      },
    });
    expect(result.status).toBe("cancelled");
    expect(partial?.runs[0].metrics.unrun).toBe(6);
    await expect(
      runBenchmark({ ...options, resume: partial, cases: [cases[1]] }),
    ).rejects.toThrow(/checkpoint/i);
    await expect(
      runBenchmark({
        ...options,
        resume: partial,
        environment: { ...environment, runtime: "other" },
      }),
    ).rejects.toThrow(/checkpoint/i);
    const finished = await runBenchmark({ ...options, resume: partial });
    expect(finished.status).toBe("completed");
    expect(calls).toEqual(
      options.cases.flatMap((item) => item.claims.map((g) => g.standalone)),
    );
    expect(finished.runId).toBe(result.runId);
  });

  it("separates provider attempts and keeps failures even without successful predictions", () => {
    const failedUsage = [
      {
        model: "embed",
        provider: "cloudflare",
        providerRequests: 2,
        costUsd: null,
        durationMs: 22,
        inputTokens: 10,
        outputTokens: null,
        neurons: 17,
      },
      {
        model: "judge",
        provider: "gateway",
        providerRequests: 1,
        costUsd: null,
        durationMs: 51,
        inputTokens: null,
        outputTokens: null,
      },
    ];
    const entry = {
      id: "case",
      categories: [],
      claims: [],
      extra: [],
      unresolved: 0,
      samplesMs: [],
      errors: ["Mock failure"],
      failedUsage,
    } as CaseRun;
    expect(summarize([entry], "atomic").deep).toMatchObject({
      cloudflareRequests: 2,
      gatewayRequests: 1,
      knownNeurons: 17,
      unknownCostOperations: 2,
    });
  });
});

it("pauses on throttle and retries only unfinished work with a single worker on resume", async () => {
  let attempts = 0,
    active = 0,
    peak = 0;
  const options = {
    cases: cases.slice(0, 5),
    tracks: ["end-to-end"] as const,
    environment,
    engines: [
      {
        id: "deep",
        concurrency: 2 as const,
        async check(input: Parameters<typeof evaluate>[0]) {
          active++;
          peak = Math.max(active, peak);
          await Promise.resolve();
          active--;
          if (!attempts++)
            throw Object.assign(new Error("Busy"), {
              retryAfter: "0.01",
              status: 429,
            });
          return evaluate(input).claims;
        },
      },
    ],
  };
  const partial = await runBenchmark(options);
  expect(partial.status).toBe("failed");
  expect(peak).toBe(2);
  expect(attempts).toBe(2);
  await new Promise((r) => setTimeout(r, 20));
  peak = 0;
  const done = await runBenchmark({ ...options, resume: partial });
  expect(done.status).toBe("completed");
  expect(peak).toBe(1);
  expect(attempts).toBe(6);
});
