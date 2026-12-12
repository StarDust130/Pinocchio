import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { BenchmarkReport } from "../src/benchmark/runner";

const isModelAsset = (url: URL) =>
  /huggingface\.co$|\.hf\.co$/u.test(url.hostname) ||
  /ort-wasm|\.wasm$/u.test(url.pathname);

async function exported(page: Page): Promise<BenchmarkReport> {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  return JSON.parse(await readFile(await (await download).path(), "utf8"));
}

test("inspects the saved benchmark, searches gold verdicts and opens an intact multi-source case", async ({
  page,
  context,
}) => {
  const requests: string[] = [];
  context.on("request", (request) => {
    if (isModelAsset(new URL(request.url()))) requests.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("link", { name: "Benchmark", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Who checks the checker?" }),
  ).toBeVisible();
  await expect(page.getByText(/Saved historical measurement/)).toContainText(
    "72 gold claims",
  );
  await page.getByRole("button", { name: "Standalone claims" }).click();
  await expect(
    page.getByText("Standalone claims go directly to verification."),
  ).toBeVisible();
  await page.getByRole("searchbox", { name: "Search" }).fill("Invoice dispute");
  await page
    .getByRole("region", { name: "Test explorer" })
    .getByText("Invoice dispute", { exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Claim verdict comparison" }),
  ).toContainText("Not sure");
  await expect(page.getByText("Document 2", { exact: true })).toBeVisible();
  expect((await exported(page)).runs).toHaveLength(4);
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
  await page
    .getByRole("combobox", { name: "Dataset", exact: true })
    .selectOption("all");
  await page.getByRole("button", { name: "Run benchmark" }).click();
  await expect(
    page.getByRole("progressbar", { name: "Benchmark progress" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel run" }).click();
  await expect(
    page.getByText("Incomplete report.", { exact: false }),
  ).toBeVisible();
  const report = await exported(page);
  expect(report.status).toBe("cancelled");
  expect(report.runs[0].metrics.total).toBe(120);
  expect(report.runs[0].metrics.unrun).toBeGreaterThan(0);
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
  await page
    .getByRole("combobox", { name: "Engine", exact: true })
    .selectOption("semantic");
  await page.getByText("Run a subset", { exact: false }).click();
  await page
    .getByRole("combobox", { name: "Run scenario", exact: true })
    .selectOption("pet");
  await page.getByRole("button", { name: "Run benchmark" }).click();
  await page.getByRole("button", { name: "Load local model" }).click();
  await expect(page.getByText(/Fresh local measurement/)).toContainText(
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
