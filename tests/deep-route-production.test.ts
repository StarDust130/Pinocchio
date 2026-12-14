import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const judgeDeep = vi.hoisted(() => vi.fn());
vi.mock("../src/server/deep-gateway.ts", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/server/deep-gateway.ts")>();
  return { ...actual, judgeDeep };
});

import { deepPost, deepStatus } from "../src/server/deep-route.ts";

function productionEnv() {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("PINOCCHIO_HOSTED_ENABLED", "true");
  vi.stubEnv("PINOCCHIO_LOCAL_DEEP", undefined);
  vi.stubEnv("AI_GATEWAY_API_KEY", "test-key");
  vi.stubEnv("PINOCCHIO_JUDGE_MODEL", undefined);
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", undefined);
  vi.stubEnv("CLOUDFLARE_API_TOKEN", undefined);
}

beforeEach(() => judgeDeep.mockReset());
afterEach(() => vi.unstubAllEnvs());

describe("Hosted Deep production flow", () => {
  it("reports availability only with the opt-in and a configured Gateway key", async () => {
    productionEnv();
    vi.stubEnv("AI_GATEWAY_API_KEY", undefined);
    let status = await deepStatus(
      new Request("https://example.com/api/deep"),
    ).json();
    expect(status).toMatchObject({
      available: false,
      hosted: true,
      state: "configuration",
    });

    vi.stubEnv("AI_GATEWAY_API_KEY", "test-key");
    status = await deepStatus(
      new Request("https://example.com/api/deep"),
    ).json();
    expect(status).toMatchObject({
      available: true,
      hosted: true,
      state: "ready",
    });
    expect(status.quota).toBeUndefined();
  });

  it("checks the public host and forwarded protocol, not the internal request URL", async () => {
    productionEnv();
    const url = "http://localhost:3000/api/deep";
    const headers = {
      "x-forwarded-host": "example.com",
      "x-forwarded-proto": "https",
      origin: "https://example.com",
      "content-type": "application/json",
    };
    expect(
      (
        await deepPost(
          new Request(url, { method: "POST", headers, body: "{}" }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await deepPost(
          new Request(url, {
            method: "POST",
            headers: { ...headers, origin: "https://other.example" },
            body: "{}",
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await deepPost(
          new Request(url, {
            method: "POST",
            headers: { ...headers, "x-benchmark-run": "test" },
            body: "{}",
          }),
        )
      ).status,
    ).toBe(403);
  });

  it("runs a same-origin Playground evaluation through the hosted route", async () => {
    productionEnv();
    judgeDeep.mockResolvedValue({
      output: {
        claims: [
          {
            id: "s1",
            verdict: "supported",
            evidenceIds: ["e1"],
            reason: "The policy sets a 30-day return window.",
          },
        ],
      },
      usage: {
        model: "google/gemini-2.5-flash-lite",
        provider: "gateway",
        providerRequests: 1,
        inputTokens: 20,
        outputTokens: 10,
        costUsd: 0.0001,
        durationMs: 5,
        operation: "judge",
      },
    });

    const response = await deepPost(
      new Request("https://example.com/api/deep", {
        method: "POST",
        headers: {
          origin: "https://example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          operation: "full",
          consent: true,
          answer: "The return window is 30 days.",
          sources: [
            { sourceId: "reference", text: "The return window is 30 days." },
          ],
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      mode: "deep",
      coverage: "full",
      claims: [{ verdict: "supported" }],
      validation: { complete: true },
    });
    expect(judgeDeep).toHaveBeenCalledTimes(1);
  });
});

it("returns compact little-endian vectors to clients that request them", async () => {
  productionEnv();
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "a".repeat(32));
  vi.stubEnv("CLOUDFLARE_API_TOKEN", "test-token");
  const type = "application/vnd.pinocchio.embeddings+f32";
  const upstream = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
    success: true,
    result: {
      model: "@cf/google/embeddinggemma-2",
      data: [{ index: 0, embedding: Array.from({ length: 768 }, (_, i) => Number(i === 4)) }],
      usage: { prompt_tokens: 9 },
    },
  }, { headers: { "cf-ray": "sample-ray" } }));
  try {
    const response = await deepPost(new Request("https://example.com/api/deep", {
      method: "POST",
      headers: { origin: "https://example.com", "content-type": "application/json", accept: type },
      body: JSON.stringify({ operation: "embed", values: ["task: search result | query: return window"], consent: true }),
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(type);
    expect(response.headers.get("Server-Timing")).toMatch(/cloudflare;dur=/);
    expect(JSON.parse(response.headers.get("X-Deep-Usage") ?? "{}")).toMatchObject({
      provider: "cloudflare", providerRequests: 1, inputTokens: 9,
    });
    const bytes = await response.arrayBuffer();
    expect(bytes.byteLength).toBe(768 * 4);
    expect(new DataView(bytes).getFloat32(4 * 4, true)).toBe(1);
  } finally {
    upstream.mockRestore();
  }
});
