import { afterEach, expect, it, vi } from "vitest";
import { judgeDeep } from "../src/server/deep-gateway";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function stubGateway(status: number, message: string, retryAfter?: string) {
  vi.stubEnv("AI_GATEWAY_API_KEY", "test-key");
  vi.stubEnv("PINOCCHIO_JUDGE_MODEL", "");
  const fetch = vi.fn(async () => Response.json({ error: { message } }, {
    status,
    headers: retryAfter === undefined ? undefined : { "Retry-After": retryAfter },
  }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

it("counts each actual retry and honors a short upstream wait", async () => {
  const fetch = stubGateway(429, "Temporarily rate limited", "0");
  const reserve = vi.fn();
  await expect(judgeDeep("{}", AbortSignal.timeout(4000), reserve)).rejects.toMatchObject({
    status: 429, retryAfter: 0, usage: { providerRequests: 3 },
  });
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(reserve).toHaveBeenCalledTimes(3);
});

it.each([[429, "Quota exhausted", "1"], [429, "Rate limited", "150"], [402, "Billing", "0"], [401, "Authentication", "0"]] as const)(
  "returns HTTP %s permanently when the upstream says %s",
  async (status, message, retryAfter) => {
    const fetch = stubGateway(status, message, retryAfter);
    await expect(judgeDeep("{}", AbortSignal.timeout(4000))).rejects.toMatchObject({ status, retryAfter: Number(retryAfter) });
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

it("stops during retry backoff on cancellation", async () => {
  const fetch = stubGateway(429, "Temporarily rate limited", "1");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 50);
  try {
    await expect(judgeDeep("{}", controller.signal)).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    clearTimeout(timer);
  }
});

it("does not retry exhausted quota wrapped in a temporary gateway response", async () => {
  const fetch = stubGateway(503, "Upstream quota exhausted", "1");
  await expect(
    judgeDeep("{}", AbortSignal.timeout(4000)),
  ).rejects.toMatchObject({ retryAfter: 1, usage: { providerRequests: 1 } });
  expect(fetch).toHaveBeenCalledOnce();
});

it("surfaces a hosted throttle immediately so callers can honor the cooldown", async () => {
  const fetch = stubGateway(429, "Temporarily rate limited", "1");
  await expect(judgeDeep("{}", AbortSignal.timeout(4000), undefined, true)).rejects.toMatchObject({
    status: 429, retryAfter: 1, usage: { providerRequests: 1 },
  });
  expect(fetch).toHaveBeenCalledOnce();
});
