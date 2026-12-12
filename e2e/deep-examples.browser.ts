import { expect, test, type Page } from "@playwright/test";
import type { Evidence } from "../src/engine/types";
import { summarizeJudgment } from "../src/deep/judge";

async function openChallenge(page: Page, collection: RegExp, title: RegExp) {
  await page.getByRole("button", { name: /Example library/ }).click();
  await page.getByRole("tab", { name: collection }).click();
  await page.getByRole("button", { name: title }).click();
}

test("lazily loads a dense PDF, reuses its index across challenges, and renders nearby pages only", async ({
  page,
}) => {
  const downloads: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/deep/")) downloads.push(path);
  });
  await page.addInitScript(() => {
    Math.random = () => 0.8;
  });
  await page.setViewportSize({ width: 425, height: 900 });
  await page.goto("/");
  expect(downloads).toEqual([]);
  await page.getByRole("button", { name: /Deep.*Cloud/ }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(
    page.getByRole("button", { name: "Check claims" }),
  ).toBeDisabled();
  const source = page.getByRole("button", {
    name: /facility-inspection-rulebook.pdf.*22 pages.*Ready/,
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
  await page.getByRole("button", { name: /Deep.*Cloud/ }).click();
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

test("loads only the missing companion handbook and highlights both exact citations", async ({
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
    citations = ["support", "academy"].map((id) => {
      const candidates = evidence.filter((item) => item.sourceId === id);
      const proof =
        candidates.find(({ quote }) =>
          id === "support"
            ? quote.includes("15 minutes")
            : quote.includes("priority queue"),
        ) ?? candidates[0];
      expect(proof).toBeDefined();
      return proof;
    });
    const [first, second] = request.answer.split(/(?<=\.) /u);
    const result = summarizeJudgment(
      { answer: request.answer, coverage: "retrieved", evidence },
      {
        claims: [
          {
            text: first,
            start: 0,
            verdict: "supported",
            evidenceIds: citations.map(({ passageId }) => passageId),
            reason: "Simulated cross-document judgment.",
          },
          {
            text: second,
            start: first.length + 1,
            verdict: "supported",
            evidenceIds: citations.map(({ passageId }) => passageId),
            reason: "Simulated judgment for the interface test.",
          },
        ],
      },
      [],
    );
    await route.fulfill({ json: result });
  });
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Deep.*Cloud/ }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(
    page.getByRole("button", { name: /customer-support-handbook.pdf.*Ready/ }),
  ).toBeVisible();
  await openChallenge(page, /WAWM/, /Trust deadline and the Meridian queue/);
  await expect(
    page.getByRole("button", { name: /software-training-manual.pdf.*Ready/ }),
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
  expect(posts).toBe(1);
  await page
    .getByRole("list", { name: "Evaluated claims" })
    .getByRole("button", { name: /A Harborline takeover/ })
    .click();
  for (const [index, name] of [
    "customer-support-handbook",
    "software-training-manual",
  ].entries()) {
    await page
      .getByRole("button", {
        name: new RegExp(`View original evidence.*${name}`),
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
    await viewer.getByRole("button", { name: "Close preview" }).click();
  }

  await page.getByRole("button", { name: /^Quick/ }).click();
  await expect(
    page.getByRole("region", { name: "Evaluation summary" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: /Deep.*Cloud/ }).click();
  await expect(
    page.getByRole("region", { name: "Evaluation summary" }),
  ).toBeVisible();
  expect(posts).toBe(1);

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
  await page.getByRole("button", { name: /Deep.*Cloud/ }).click();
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
