import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { BenchmarkReport } from "../src/benchmark/runner";
import { judgmentRequest, summarizeJudgment } from "../src/deep/judge";
import { prepareChunks } from "../src/deep/retrieval";
import type { DeepRequest } from "../src/deep/contracts";

const isModelAsset = (url: URL) =>
  /huggingface\.co$|\.hf\.co$/u.test(url.hostname) ||
  /ort-wasm|\.wasm$/u.test(url.pathname);

async function exported(page: Page): Promise<BenchmarkReport> {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  return JSON.parse(await readFile(await (await download).path(), "utf8"));
}

async function choose(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("runs a Deep sample through the workspace pipeline after opt-in (mocked cloud)", async ({
  page,
}) => {
  let judges = 0;
  let statusChecks = 0;
  await page.route("**/api/deep", async (route) => {
    if (route.request().method() === "GET") {
      statusChecks++;
      await route.fulfill({
        json: {
          available: true,
        },
      });
      return;
    }
    if (route.request().method() === "PUT") {
      await route.fulfill({ json: { authorized: true } });
      return;
    }
    const request = route.request().postDataJSON() as DeepRequest;
    expect(request.operation).toBe("full");
    if (request.operation !== "full")
      throw new Error("Expected full-reference judgment");
    expect(request.consent).toBe(true);
    expect(Object.keys(request).sort()).toEqual([
      "answer",
      "consent",
      "operation",
      "sources",
    ]);
    judges++;
    const input = {
      answer: request.answer,
      evidence: prepareChunks(request.sources, false).map(
        ({ evidence }) => evidence,
      ),
      coverage: "full" as const,
    };
    const output = judgmentRequest(input).requested.map(({ id }) => ({
      id,
      verdict: "uncertain",
      reason: "Mock judgment for testing the browser adapter.",
      evidenceIds: [],
    }));
    await route.fulfill({
      json: summarizeJudgment(input, { claims: output }, [
        {
          model: "mock",
          providerRequests: 0,
          inputTokens: null,
          outputTokens: null,
          durationMs: 0,
          costUsd: null,
        },
      ]),
    });
  });
  await page.goto("/benchmark");
  await expect(page.getByLabel("Saved historical measurement")).toBeVisible();
  await choose(page, "Dataset", "All datasets");
  await choose(page, "Engine", "🔬 Deep (local cloud)");
  await page.getByRole("button", { name: "Advanced run settings" }).click();
  await choose(page, "Run scenario", "Locker delivery");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Run benchmark" }).click();
  const consent = page.getByRole("dialog", { name: "Run a Deep sample?" });
  await expect(consent).toBeVisible();
  expect(statusChecks).toBe(1);
  expect(judges).toBe(0);
  await consent.getByRole("button", { name: "Agree & run" }).click();
  await expect(
    page.getByRole("heading", { name: "Deep", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Fresh local measurement")).toContainText(
    "completed",
  );
  const [run] = (await exported(page)).runs;
  expect(run.engine).toBe("deep");
  expect(run.metrics.deep).toMatchObject({
    checks: 1,
    gatewayRequests: 0,
    unknownCostOperations: 1,
  });
  expect(statusChecks).toBe(1);
  expect(judges).toBe(1);
});

test("inspects the saved benchmark, searches gold verdicts and opens an intact multi-source case", async ({
  page,
  context,
}) => {
  const requests: string[] = [];
  context.on("request", (request) => {
    if (isModelAsset(new URL(request.url()))) requests.push(request.url());
  });
  await page.goto("/");
  const refresh = page.waitForResponse("**/benchmark-held-out-all-r4.json");
  await page.getByRole("link", { name: "Benchmark", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Who checks the checker?" }),
  ).toBeVisible();
  await expect(page.getByLabel("Saved historical measurement")).toContainText(
    "72 gold claims",
  );
  await expect(page.locator(".lab-engine")).toHaveCount(3);
  expect((await refresh).ok()).toBe(true);
  const picker = page.getByRole("combobox", { name: "Published report" });
  await expect(picker).toContainText("✨ v1.4 · Refined (All)");
  await expect(page.getByText(/Deep · 2 errors/)).toBeVisible();
  await picker.click();
  await expect(page.getByRole("option").first()).toContainText("✨ v1.4 · Refined (All)");
  await page.getByRole("option", { name: "🛡️ v1.3 · Reliable (All)" }).click();
  await expect(page.getByText(/Deep · 3 errors/)).toBeVisible();
  await choose(page, "Published report", "🧠 v1.2 · Smarter (All)");
  await expect(page.getByText(/Deep · 3 errors/)).toBeVisible();
  await choose(page, "Published report", "🌱 v1.1 · First Run (All)");
  await expect(page.getByText(/Deep · 2 errors/)).toBeVisible();
  await choose(page, "Published report", "🪵 v1.0 · Baseline (Local)");
  await page.getByRole("button", { name: "Standalone claims" }).click();
  await expect(
    page.getByText("Standalone claims go directly to verification."),
  ).toBeVisible();
  await page.getByRole("tab", { name: /Cases/ }).click();
  await page.getByRole("searchbox", { name: "Search" }).fill("Invoice dispute");
  await page
    .getByRole("region", { name: "Test explorer" })
    .getByText("Invoice dispute", { exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Claim verdict comparison" }),
  ).toContainText("Not sure");
  await expect(page.getByText("Document 2", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await exported(page)).runs).toHaveLength(4);
  await page.getByRole("button", { name: /Invoice dispute/ }).click();
  await page.getByRole("link", { name: "Open in Playground" }).click();
  await expect(page.getByRole("textbox", { name: "AI answer" })).toHaveValue(
    /Clients have exactly 21 days/u,
  );
  await expect(
    page.getByRole("button", { name: /Invoice dispute · Source 2.*Ready/u }),
  ).toBeVisible();
  expect(requests).toEqual([]);
});

test("cancels a real local run and exports its visibly incomplete report", async ({
  page,
}) => {
  await page.goto("/benchmark");
  await choose(page, "Dataset", "All datasets");
  await page.getByRole("button", { name: "Run benchmark" }).click();
  await expect(
    page.getByRole("progressbar", { name: "Benchmark progress" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel run" }).click();
  await expect(
    page.getByText("Incomplete report.", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume run" })).toBeVisible();
  const report = await exported(page);
  expect(report.status).toBe("cancelled");
  expect(report.runs[0].metrics.total).toBe(120);
  expect(report.runs[0].metrics.unrun).toBeGreaterThan(0);
  await page.reload();
  await page.getByRole("button", { name: "Resume run" }).click();
  await expect(page.getByLabel("Fresh local measurement")).toContainText(
    "completed",
  );
  const resumed = await exported(page);
  expect(resumed.runId).toBe(report.runId);
  expect(resumed.runs[0].metrics.unrun).toBe(0);
});

test("supports keyboard tabs and keeps the inspector in bounds across themes", async ({
  page,
}, info) => {
  for (const width of [1440, 768, 390]) {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.goto("/benchmark");
      await expect(
        page.getByLabel("Saved historical measurement"),
      ).toBeVisible();
      await page.getByRole("tab", { name: "Overview" }).click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: info.outputPath(`${width}-${colorScheme}.png`),
      });
      const overview = page.getByRole("tab", { name: /Overview/ });
      await overview.focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("tab", { name: /Categories/ })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(
        page
          .getByRole("table", { name: "Category accuracy" })
          .or(page.getByRole("region", { name: "Category accuracy" })),
      ).toBeVisible();
      await page.getByRole("tab", { name: /Cases/ }).click();
      await page
        .getByRole("combobox", { name: "Outcome" })
        .selectOption("missed-contradiction");
      const scenario = page.getByRole("button", { name: /Invoice dispute/ });
      await scenario.click();
      const dialog = page.getByRole("dialog", { name: "Invoice dispute" });
      await expect(dialog).toBeVisible();
      await dialog.locator(".lab-claim-pick").last().click();
      await expect(
        dialog.getByRole("region", { name: "Selected claim" }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      const bounds = await dialog.boundingBox();
      expect(bounds?.width).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: info.outputPath(`${width}-${colorScheme}-inspector.png`),
      });
      await page.keyboard.press("Escape");
      await expect(scenario).toBeFocused();
    }
  }
});

test("withholds original scenarios when the saved fingerprint differs", async ({
  page,
}) => {
  await page.route("**/benchmark-held-out-all-r4.json", async (route) => {
    const response = await route.fetch();
    const report: BenchmarkReport = await response.json();
    report.dataset.fingerprint = "different";
    await route.fulfill({ response, json: report });
  });
  await page.goto("/benchmark");
  await expect(page.getByLabel("Saved historical measurement")).toBeVisible();
  await page.getByRole("tab", { name: /Cases/ }).click();
  await expect(
    page.getByText(/when the dataset fingerprint matches/),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open in Playground" }),
  ).toHaveCount(0);
});

test("runs Semantic in the browser and reuses the cached model on a second run", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.PINOCCHIO_REAL_MODEL !== "1",
    "Opt in to downloading the real local model.",
  );
  test.setTimeout(240_000);
  await page.goto("/benchmark");
  await choose(page, "Engine", "🧠 Semantic");
  await page.getByRole("button", { name: "Advanced run settings" }).click();
  await choose(page, "Run scenario", "Pet sitter note");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Run benchmark" }).click();
  await page.getByRole("button", { name: "Download model" }).click();
  await expect(page.getByLabel("Fresh local measurement")).toContainText(
    "completed",
    { timeout: 150_000 },
  );
  const first = await exported(page);
  expect(
    first.runs[0].cases[0].claims.some(
      ({ actual }) => actual?.verifiedBy === "nli",
    ),
  ).toBe(true);
  const network: string[] = [];
  await context.route(
    (url) => isModelAsset(url),
    (route) => {
      network.push(route.request().url());
      return route.abort();
    },
  );
  await page.getByRole("button", { name: "Run benchmark" }).click();
  await expect(page.getByRole("button", { name: "Cancel run" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Run benchmark" })).toBeVisible(
    { timeout: 150_000 },
  );
  const second = await exported(page);
  expect(second.startedAt).not.toBe(first.startedAt);
  expect(second.status).toBe("completed");
  expect(network).toEqual([]);
});

test("browses a published Deep sample, restores filters and clears the session without cloud work", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/deep")) requests.push(request.method());
  });
  await page.goto("/benchmark");
  await choose(page, "Published report", "🔬 Deep · Sample");
  await expect(page.getByLabel("Saved historical measurement")).toContainText(
    "12 gold claims",
  );
  await expect(page.locator(".lab-engine")).toHaveCount(1);
  await page.getByRole("button", { name: "Run benchmark" }).click();
  await expect(page.getByLabel("Fresh local measurement")).toContainText(
    "completed",
  );
  const first = await exported(page);
  await page.getByRole("tab", { name: "Cases" }).click();
  await page.getByRole("searchbox").fill("Invoice dispute");
  await page.reload();
  await expect(page.getByRole("searchbox")).toHaveValue("Invoice dispute");
  expect((await exported(page)).runId).toBe(first.runId);
  await page.getByRole("link", { name: "Playground", exact: true }).click();
  await page.getByRole("link", { name: "Benchmark", exact: true }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("Invoice dispute");
  await page.getByRole("button", { name: "Clear results" }).click();
  await page.reload();
  await expect(page.getByLabel("Saved historical measurement")).toContainText(
    "72 gold claims",
  );
  await expect(page.getByRole("button", { name: "Clear results" })).toHaveCount(
    0,
  );
  expect(requests).toEqual([]);
});

test("keeps a local report exportable if session storage is full", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("pinocchio.lab."))
        throw new DOMException("full", "QuotaExceededError");
      original.call(this, key, value);
    };
  });
  await page.goto("/benchmark");
  await page.getByRole("button", { name: "Run benchmark" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Session storage" }),
  ).toBeVisible();
  await expect(page.getByLabel("Fresh local measurement")).toContainText(
    "completed",
  );
  expect((await exported(page)).status).toBe("completed");
});
