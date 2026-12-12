import { expect, test, type Page } from "@playwright/test";
import type { Evidence } from "../src/engine/types";
import { evidenceRange } from "../src/deep/contracts";
import { judgmentRequest, summarizeJudgment } from "../src/deep/judge";

async function openChallenge(page: Page, collection: RegExp, title: RegExp) {
  await page.getByRole("button", { name: /Example library/ }).click();
  await page.getByRole("tab", { name: collection }).click();
  await page.getByRole("button", { name: title }).click();
}

async function openDeep(page: Page) {
  const mode = page.getByRole("button", { name: /Deep.*Cloud/, includeHidden: true });
  await expect(async () => {
    if ((await mode.getAttribute("aria-pressed")) !== "true")
      await mode.click();
    await expect(mode).toHaveAttribute("aria-pressed", "true", {
      timeout: 600,
    });
  }).toPass({ timeout: 8_000 });
}

test("lazily loads a dense PDF, reuses its index across challenges, and renders nearby pages only", async ({
  page,
}) => {
  const downloads: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/deep/")) downloads.push(path);
  });
  await page.setViewportSize({ width: 425, height: 900 });
  await page.goto("/");
  await page.evaluate(() => { Math.random = () => 0.8; });
  expect(downloads).toEqual([]);
  await openDeep(page);
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(
    page.getByRole("button", { name: "Check claims" }),
  ).toBeDisabled();
  const source = page.getByRole("button", {
    name: /facility-inspection-rulebook.pdf.*22 pages.*(?:ready|Indexed|Keyword index)/i,
  });
  await expect(source).toBeVisible();
  expect(downloads.filter((path) => path.endsWith(".index.json"))).toEqual([
    "/deep/facility-inspection-rulebook.index.json",
  ]);
  await expect(
    page.getByRole("textbox", { name: "AI answer" }),
  ).not.toHaveValue("");
  await expect(page.locator(".notebook-selection")).toContainText("Assure");

  await openChallenge(page, /Assure/, /Revision by inspection date/);
  await expect(page.getByRole("textbox", { name: "AI answer" })).toHaveValue(
    /October 2026/,
  );
  expect(downloads.filter((path) => path.endsWith(".index.json"))).toHaveLength(
    1,
  );
  expect(downloads.some((path) => path.endsWith(".pdf"))).toBe(false);

  await page.getByRole("button", { name: /^Quick/ }).click();
  await expect(source).toHaveCount(0);
  await page.getByRole("button", { name: /Example library/ }).click();
  await expect(
    page.getByRole("tab", { name: "📚 PDF challenges" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await openDeep(page);
  await expect(source).toBeVisible();
  await expect(page.getByRole("textbox", { name: "AI answer" })).toHaveValue(
    /October 2026/,
  );
  expect(downloads.filter((path) => path.endsWith(".index.json"))).toHaveLength(
    1,
  );

  await source.click();
  await expect(
    page.locator("canvas[aria-label='Original PDF page 1']"),
  ).toBeVisible();
  expect(downloads).toContain("/deep/facility-inspection-rulebook.pdf");
  await page.getByRole("button", { name: "Next PDF page" }).click();
  await expect(
    page.locator("canvas[aria-label='Original PDF page 2']"),
  ).toBeVisible();
  const pageNumber = page.getByRole("textbox", { name: "PDF page number" });
  await pageNumber.fill("22");
  await pageNumber.press("Enter");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(
    page.locator("canvas[aria-label='Original PDF page 22']"),
  ).toBeVisible();
  await expect.poll(() => page.locator("canvas").count()).toBeLessThan(6);
  await page.getByRole("region", { name: "PDF pages" }).evaluate((reader) => {
    reader.scrollTop = (reader.children[9] as HTMLElement).offsetTop + 10;
  });
  await expect(pageNumber).toHaveValue("10");
  await expect(
    page.locator("canvas[aria-label='Original PDF page 10']"),
  ).toBeVisible();
  await expect(
    page.locator("canvas[aria-label='Original PDF page 22']"),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(source).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("shows a compact two-document evidence trail using a mocked judge", async ({
  page,
}) => {
  let posts = 0;
  let citations: Evidence[] = [];
  const indexes: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith(".index.json")) indexes.push(path);
  });
  await page.route("**/api/deep", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { available: true } });
      return;
    }
    const request = route.request().postDataJSON();
    if (request.operation === "embed") {
      const vector = Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0));
      await route.fulfill({
        json: {
          embeddings: request.values.map(() => vector),
          usage: {
            model: "test embedding",
            providerRequests: 0,
            inputTokens: null,
            outputTokens: null,
            costUsd: null,
            durationMs: 0,
          },
        },
      });
      return;
    }
    posts++;
    expect(request.operation).toBe("retrieved");
    expect(request.consent).toBe(true);
    const evidence: Evidence[] = request.evidence;
    const input = {
      answer: request.answer,
      coverage: "retrieved" as const,
      evidence,
    };
    const { requested, excerpts } = judgmentRequest(input);
    const candidates = [...excerpts];
    const chosen = [
      candidates.find(
        ([, { evidence }]) =>
          evidence.sourceId === "support" && /15 minutes/i.test(evidence.quote),
      ),
      candidates.find(
        ([, { evidence }]) =>
          evidence.sourceId === "academy" &&
          /priority queue/i.test(evidence.quote),
      ),
    ].map((item) => {
      expect(item).toBeDefined();
      return item!;
    });
    citations = chosen.map(([, { evidence }]) => evidence);
    const result = summarizeJudgment(
      input,
      {
        claims: requested.map(({ id }, index) => ({
          id,
          verdict: index === 0 ? "supported" : "contradicted",
          evidenceIds: chosen.map(([id]) => id),
          reason: "Simulated cross-document judgment for the interface test.",
        })),
      },
      [
        {
          operation: "judge",
          model: "Mock judge",
          providerRequests: 0,
          inputTokens: null,
          outputTokens: null,
          costUsd: null,
          durationMs: 0,
        },
      ],
    );
    await route.fulfill({ json: result });
  });
  await page.goto("/");
  await page.evaluate(() => { Math.random = () => 0; });
  await openDeep(page);
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(
    page.getByRole("button", {
      name: /customer-support-handbook.pdf.*(?:ready|Indexed|Keyword index)/i,
    }),
  ).toBeVisible();
  await openChallenge(page, /WAWM/, /Trust deadline and the Meridian queue/);
  await expect(
    page.getByRole("button", {
      name: /software-training-manual.pdf.*(?:ready|Indexed|Keyword index)/i,
    }),
  ).toBeVisible();
  expect(indexes).toEqual([
    "/deep/customer-support-handbook.index.json",
    "/deep/software-training-manual.index.json",
  ]);

  await page.getByRole("button", { name: "Check claims" }).click();
  expect(posts).toBe(0);
  await page.getByRole("button", { name: /Agree & continue/ }).click();
  await expect(
    page.getByRole("heading", { name: "Review claims" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "1 of 2 claims supported" }),
  ).toBeVisible();
  await expect(
    page.getByText("Selected passages", { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator(".source-panel .inline-evidence blockquote"),
  ).toHaveCount(0);
  expect(posts).toBe(1);
  const review = page.getByRole("link", { name: "Review claims" });
  await review.click();
  await expect(page.locator("#evidence-inspector")).toBeFocused();
  await review.click();
  await expect(page.locator("#evidence-inspector")).toBeFocused();
  await page
    .getByRole("list", { name: "Evaluated claims" })
    .getByRole("button", { name: /A Harborline takeover/ })
    .click();
  await expect(page.locator(".deep-reference-evidence")).toBeVisible();
  await expect(
    page.locator(".source-panel .inline-evidence blockquote"),
  ).toHaveCount(0);
  await page.getByText("Technical details", { exact: true }).click();
  await expect(
    page.getByText(/Deep judge · Mock judge · validated output/),
  ).toBeVisible();
  await expect(
    page.getByText("Checked by rules.", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".deep-evidence > blockquote")).toHaveText(
    citations.map(({ quote }) => quote),
  );
  await expect(
    page.getByText("Surrounding text", { exact: true }).first(),
  ).toBeVisible();
  await page.getByText("Surrounding text", { exact: true }).first().click();
  await expect(
    page.locator(".deep-evidence-context[open] blockquote"),
  ).toBeVisible();
  for (const [index, name] of [
    "customer-support-handbook",
    "software-training-manual",
  ].entries()) {
    await page
      .getByRole("button", {
        name: new RegExp(`View in PDF.*${name}`),
      })
      .click();
    const viewer = page.getByRole("dialog");
    await expect(
      viewer.locator(
        `canvas[aria-label="Original PDF page ${citations[index].page}"]`,
      ),
    ).toBeVisible();
    expect(
      await viewer.locator(".viewer-evidence blockquote").textContent(),
    ).toBe(citations[index].quote);
    await expect.poll(() => page.evaluate(() =>
      [...(CSS.highlights.get("notebook-pdf-evidence") ?? [])].map((range) => range.toString()).join(" ").replace(/\s+/gu, " "),
    )).toBe(citations[index].quote.replace(/\s+/gu, " "));
    if (index === 0) {
      await viewer.getByRole("button", { name: "Zoom in" }).click();
      await expect.poll(() => page.evaluate(() => CSS.highlights.has("notebook-pdf-evidence"))).toBe(true);
      await viewer.getByRole("button", { name: "Next evidence" }).press("Enter");
      await expect(viewer.getByText("Evidence 2 of 2", { exact: false })).toBeVisible();
      await expect(viewer.locator(".viewer-evidence blockquote")).toHaveText(citations[1].quote);
    }
    await viewer.getByRole("button", { name: "Close preview" }).click();
    await expect.poll(() => page.evaluate(() => CSS.highlights.has("notebook-pdf-evidence"))).toBe(false);
  }

  await page.getByRole("button", { name: /^Quick/ }).click();
  await expect(
    page.getByRole("region", { name: "Evaluation summary" }),
  ).toHaveCount(0);
  await openDeep(page);
  await expect(
    page.getByRole("region", { name: "Evaluation summary" }),
  ).toBeVisible();
  expect(posts).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Switch color theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("heading", { name: "1 of 2 claims supported" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );

  await page.getByRole("button", { name: "Deep privacy settings" }).click();
  await page.getByRole("button", { name: "Revoke cloud consent" }).click();
  await page.getByRole("button", { name: "Check claims" }).click();
  await expect(
    page.getByRole("button", { name: /Agree & continue/ }),
  ).toBeVisible();
  expect(posts).toBe(1);
});

test("recovers a failed availability check without losing the prepared challenge", async ({
  page,
}) => {
  let lookups = 0;
  let inference = 0;
  await page.route("**/api/deep", async (route) => {
    if (route.request().method() !== "GET") {
      inference++;
      await route.abort();
      return;
    }
    if (++lookups === 1) await route.fulfill({ status: 503 });
    else await route.fulfill({ json: { available: true, state: "ready" } });
  });
  await page.goto("/");
  await openDeep(page);
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(
    page.getByRole("list", { name: "Attached sources" }).getByRole("listitem"),
  ).toHaveCount(1);

  const check = page.getByRole("button", { name: "Check claims" });
  const answer = page.getByRole("textbox", { name: "AI answer" });
  const originalAnswer = await answer.inputValue();
  await expect(check).toBeDisabled();
  await expect(check).toHaveAccessibleDescription(
    "Couldn’t check Deep availability. Try again.",
  );

  await page.getByRole("button", { name: "Retry availability" }).click();
  await expect(check).toBeEnabled();
  await expect(answer).toHaveValue(originalAnswer);
  await answer.fill(" ");
  await expect(check).toBeDisabled();
  await expect(check).toHaveAccessibleDescription(
    "Enter an AI answer to check claims.",
  );
  await answer.fill("x".repeat(5_001));
  await expect(check).toHaveAccessibleDescription(
    "Shorten the AI answer to 5,000 characters or fewer.",
  );
  await answer.fill(originalAnswer);

  await check.click();
  await expect(
    page.getByRole("button", { name: /Agree & continue/ }),
  ).toBeVisible();
  expect(lookups).toBe(2);
  expect(inference).toBe(0);
});

test("cancelled Deep checks do not publish stale results", async ({ page }) => {
  let posts = 0;
  let releaseFirst!: () => void;
  const first = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  await page.addInitScript(() => {
    localStorage.setItem("pinocchio-deep-cloud-consent-v2", "accepted");
  });
  await page.route("**/api/deep", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { available: true, state: "ready" } });
      return;
    }
    const request = route.request().postDataJSON();
    expect(request.operation).toBe("full");
    const source = request.sources[0];
    const input = {
      answer: request.answer,
      coverage: "full" as const,
      evidence: [evidenceRange(source, 0, source.text.length)],
    };
    const output = {
      claims: [
        {
          id: "s1",
          verdict: "supported",
          reason: "Exact test match.",
          evidenceIds: ["e1"],
        },
      ],
    };
    if (++posts === 1) await first;
    await route
      .fulfill({ json: summarizeJudgment(input, output, []) })
      .catch((error) => {
        if (posts !== 1) throw error;
      });
  });
  await page.goto("/");
  await page.evaluate(() => { Math.random = () => 0; });
  await openDeep(page);
  await expect(
    page.getByRole("button", { name: /^customer-support-handbook\.pdf\b/i }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Reference document" })
    .fill("Returns require a receipt.");
  await page
    .getByRole("textbox", { name: "AI answer" })
    .fill("Returns require a receipt.");
  const check = page.getByRole("button", { name: "Check claims" });
  await check.click();
  await expect.poll(() => posts).toBe(1);
  await page.getByRole("button", { name: "Cancel Deep" }).click();
  releaseFirst();
  await expect(
    page.getByRole("region", { name: "Evaluation summary" }),
  ).toHaveCount(0);
  await check.click();
  await expect(
    page.getByRole("heading", { name: "1 of 1 claims supported" }),
  ).toBeVisible();
  expect(posts).toBe(2);
});
