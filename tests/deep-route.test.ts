import { afterEach, describe, expect, it, vi } from "vitest";
import { deepPost, deepStatus } from "../src/server/deep-route.ts";

function status(host = "127.0.0.1:3433") {
  return deepStatus(
    new Request("http://" + host + "/api/deep", { headers: { host } }),
  ).json();
}

function localEnv() {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("PINOCCHIO_LOCAL_DEEP", "1");
  vi.stubEnv("PINOCCHIO_LOCAL_DEEP_PORT", "3433");
  vi.stubEnv("PINOCCHIO_HOSTED_ENABLED", "false");
  vi.stubEnv("AI_GATEWAY_API_KEY", "test-setting");
  vi.stubEnv("PINOCCHIO_JUDGE_MODEL", undefined);
  vi.stubEnv("PINOCCHIO_EMBEDDING_MODEL", undefined);
}

afterEach(() => vi.unstubAllEnvs());

describe("Deep local availability", () => {
  it("requires the launcher and exact loopback port when using the explicit Deep launcher", async () => {
    localEnv();
    expect(await status()).toMatchObject({ available: true, state: "ready" });
    expect(await status("localhost:3433")).toMatchObject({
      available: true,
      state: "ready",
    });
    expect(await status("localhost:3434")).toMatchObject({
      available: false,
      state: "local-address",
    });
    vi.stubEnv("AI_GATEWAY_API_KEY", "your_api_key_here");
    expect(await status()).toMatchObject({
      available: false,
      state: "configuration",
    });
    vi.stubEnv("PINOCCHIO_LOCAL_DEEP", undefined);
    expect(await status()).toMatchObject({
      available: false,
      state: "local-disabled",
    });
  });

  it("honors the environment flag through the bound development launcher only", async () => {
    localEnv();
    vi.stubEnv("PINOCCHIO_LOCAL_DEEP", "from-env");
    expect(await status()).toMatchObject({
      available: false,
      state: "local-disabled",
    });
    vi.stubEnv("PINOCCHIO_HOSTED_ENABLED", "true");
    expect(await status()).toMatchObject({ available: true, state: "ready" });
    vi.stubEnv("PINOCCHIO_LOCAL_DEEP", undefined);
    expect(await status()).toMatchObject({
      available: false,
      state: "local-disabled",
    });
  });

  it.each(["localhost", "127.0.0.1"])(
    "allows same-origin requests on %s",
    async (hostname) => {
      localEnv();
      const host = hostname + ":3433";
      const origin = "http://" + host;
      const request = new Request(origin + "/api/deep", {
        method: "POST",
        headers: { host, origin },
      });
      // Both aliases reach payload validation without making a Gateway request.
      expect((await deepPost(request)).status).toBe(415);
    },
  );

  it("rejects a foreign origin and keeps Vercel disabled without opt-in", async () => {
    localEnv();
    const request = new Request("http://127.0.0.1:3433/api/deep", {
      method: "POST",
      headers: { host: "127.0.0.1:3433", origin: "http://localhost:3433" },
    });
    expect((await deepPost(request)).status).toBe(403);
    vi.stubEnv("VERCEL", "1");
    expect(await status()).toMatchObject({
      available: false,
      state: "disabled",
    });
    expect(
      (
        await deepPost(
          new Request("https://example.com/api/deep", {
            method: "POST",
            headers: {
              origin: "https://example.com",
              "content-type": "application/json",
            },
            body: "{}",
          }),
        )
      ).status,
    ).toBe(403);
    vi.stubEnv("VERCEL", undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PINOCCHIO_HOSTED_ENABLED", "true");
    expect(await status()).toMatchObject({
      available: true,
      state: "ready",
      hosted: true,
    });
  });

  it("allows production playground validation and rejects benchmark and cross-origin requests", async () => {
    localEnv();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("PINOCCHIO_HOSTED_ENABLED", "true");
    const url = "https://example.com/api/deep";
    const headers = { origin: "https://example.com", "content-type": "application/json" };
    expect((await deepPost(new Request(url, { method: "POST", headers, body: "{}" }))).status).toBe(400);
    expect((await deepPost(new Request(url, { method: "POST", headers: { ...headers, origin: "https://other.example" }, body: "{}" }))).status).toBe(403);
    expect((await deepPost(new Request(url, { method: "PUT", headers, body: "{}" }))).status).toBe(403);
    expect((await deepPost(new Request(url, { method: "POST", headers: { ...headers, "x-benchmark-run": "test" }, body: "{}" }))).status).toBe(403);
  });
});

it("keeps Gemini available with Cloudflare settings or missing Workers AI credentials", async () => {
  localEnv();
  vi.stubEnv("PINOCCHIO_EMBEDDING_MODEL", "@cf/google/embeddinggemma-2");
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", undefined);
  vi.stubEnv("CLOUDFLARE_API_TOKEN", undefined);
  expect(await status()).toMatchObject({ available: true, embeddingsAvailable: false });
  const host = "127.0.0.1:3433";
  const response = await deepPost(new Request("http://" + host + "/api/deep", {
    method: "POST",
    headers: { host, origin: "http://" + host, "content-type": "application/json" },
    body: JSON.stringify({ operation: "embed", consent: true, values: ["title: none | text: Rule."] }),
  }));
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ code: "cloudflare-configuration", usage: { providerRequests: 0 } });
});
