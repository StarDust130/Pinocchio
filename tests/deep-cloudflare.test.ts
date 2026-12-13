import { afterEach, describe, expect, it, vi } from "vitest";
import { cloudflareConfigured, embedCloudflare } from "../src/server/deep-cloudflare";

const model = "@cf/google/embeddinggemma-2";
const vector = (axis: number) => Array.from({ length: 768 }, (_, i) => Number(i === axis));
const row = (index: number, embedding = vector(index)) => ({ index, embedding });
const reply = (data: unknown[], success = true) => Response.json({
  success, result: { model, data, usage: { prompt_tokens: 12 } },
});

function configured() {
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "a".repeat(32));
  vi.stubEnv("CLOUDFLARE_API_TOKEN", "test-token");
  vi.stubEnv("PINOCCHIO_EMBEDDING_PROVIDER", "cloudflare");
  vi.stubEnv("PINOCCHIO_EMBEDDING_MODEL", model);
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("Cloudflare embeddings", () => {
  const values = ["title: Rules | text: The door opens at nine.", "task: search result | query: opening hours"];
  it("sends the documented request and measures provider usage", async () => {
    configured();
    const fetch = vi.fn().mockResolvedValue(reply([row(0), row(1)]));
    vi.stubGlobal("fetch", fetch);
    const result = await embedCloudflare(values, new AbortController().signal);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/" + "a".repeat(32) + "/ai/run/" + model);
    expect(options.headers.Authorization).toBe("Bearer test-token");
    expect(JSON.parse(options.body)).toEqual({ input: values, dimensions: 768 });
    expect(result.embeddings[1][1]).toBe(1);
    expect(result.usage).toMatchObject({ provider: "cloudflare", providerRequests: 1, inputTokens: 12, costUsd: null });
  });

  it.each([
    ["out of order", () => reply([row(1), row(0)])],
    ["duplicate index", () => reply([row(0), row(0)])],
    ["wrong length", () => reply([row(0), row(1, [1])])],
    ["zero vector", () => reply([row(0), row(1, vector(-1))])],
    ["non-finite value", () => reply([row(0), row(1, vector(1).map((value) => value ? Infinity : value))])],
    ["wrong count", () => reply([row(0)])],
    ["success false", () => reply([row(0), row(1)], false)],
    ["invalid JSON", () => new Response("invalid")],
  ] as const)("rejects %s without retrying", async (_case, response) => {
    configured();
    const fetch = vi.fn().mockResolvedValue(response());
    vi.stubGlobal("fetch", fetch);
    await expect(embedCloudflare(values, new AbortController().signal)).rejects.toMatchObject({ kind: "malformed" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("honors Retry-After and counts both requests", async () => {
    configured();
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "2" } }))
      .mockResolvedValueOnce(reply([row(0), row(1)]));
    vi.stubGlobal("fetch", fetch);
    const result = embedCloudflare(values, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await result).usage.providerRequests).toBe(2);
  });

  it.each([[401, "authentication"], [402, "quota"], [403, "authentication"]] as const)(
    "fails permanently on HTTP %i", async (status, kind) => {
      configured();
      const fetch = vi.fn().mockResolvedValue(new Response(null, { status }));
      vi.stubGlobal("fetch", fetch);
      await expect(embedCloudflare(values, new AbortController().signal)).rejects.toMatchObject({ kind });
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("returns a long retry delay to the caller and stops immediately on cancellation", async () => {
    configured();
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 429, headers: { "Retry-After": "60" } }));
    vi.stubGlobal("fetch", fetch);
    await expect(embedCloudflare(values, new AbortController().signal)).rejects.toMatchObject({ kind: "rate", retryAfter: 60 });
    const controller = new AbortController();
    controller.abort();
    await expect(embedCloudflare(values, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("detects missing configuration independently of the Gateway", () => {
    configured();
    vi.stubEnv("AI_GATEWAY_API_KEY", undefined);
    expect(cloudflareConfigured()).toBe(true);
    vi.stubEnv("CLOUDFLARE_API_TOKEN", undefined);
    expect(cloudflareConfigured()).toBe(false);
  });
});

it("treats an exhausted daily allocation as permanent even when returned as 429", async () => {
  configured();
  const fetch = vi.fn().mockResolvedValue(Response.json({
    success: false, errors: [{ code: 3036, message: "an upstream private value" }],
  }, { status: 429 }));
  vi.stubGlobal("fetch", fetch);
  await expect(embedCloudflare(["task: search result | query: opening hours"], new AbortController().signal))
    .rejects.toMatchObject({ kind: "quota", message: expect.not.stringContaining("private") });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("aborts an in-flight request and skips further attempts", async () => {
  configured();
  const controller = new AbortController();
  const fetch = vi.fn(async (_url, { signal }) => new Promise((_resolve, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason), { once: true })));
  vi.stubGlobal("fetch", fetch);
  const result = embedCloudflare(["task: search result | query: opening hours"], controller.signal);
  controller.abort(new DOMException("Client timed out", "TimeoutError"));
  await expect(result).rejects.toMatchObject({ name: "TimeoutError" });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("stops on an unclassified throttle without a retry window", async () => {
  configured();
  const fetch = vi.fn(async () => new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", fetch);
  await expect(
    embedCloudflare(["document"], new AbortController().signal),
  ).rejects.toMatchObject({ kind: "rate" });
  expect(fetch).toHaveBeenCalledOnce();
});
