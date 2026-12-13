import { expect, test, type Page } from "@playwright/test";
import { pagePdf } from "./pdf-fixture";
import type { Evidence } from "../src/engine/types";
import { evidenceRange } from "../src/deep/contracts";
import { judgmentRequest, summarizeJudgment, type JudgeInput } from "../src/deep/judge";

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
  await page.route("**/api/deep", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { available: false, state: "disabled" } });
    await route.abort();
  });
  await page.setViewportSize({ width: 425, height: 900 });
  await page.goto("/");
  await page.evaluate(() => { Math.random = () => 0.8; });
  expect(downloads).toEqual([]);
  await openDeep(page);
  await page.getByRole("button", { name: /Agree & continue/ }).click();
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
  await page.getByRole("button", { name: /Agree & continue/ }).click();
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

  await page.getByRole("button", { name: "Deep privacy settings" }).click();
  await page.getByRole("button", { name: "Revoke cloud consent" }).click();
  await page.getByRole("button", { name: "Check claims" }).click();
  expect(posts).toBe(0);
  await page.getByRole("button", { name: /Agree & continue/ }).click();
  await expect(
    page.getByRole("heading", { name: "Review claims" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "1 of 2 claims supported" }),
  ).toBeVisible();
  await expect(page.locator('[data-decision="reject"]').getByRole("heading", { name: "Reject", exact: true })).toBeVisible();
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
  await page.getByRole("button", { name: /Agree & continue/ }).click();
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

  await page.getByRole("button", { name: "Deep privacy settings" }).click();
  await page.getByRole("button", { name: "Revoke cloud consent" }).click();
  await page.keyboard.press("Escape");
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
    localStorage.setItem("pinocchio-deep-cloud-consent-v3", "accepted");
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
  await page.getByRole("button", { name: "Actions for customer-support-handbook.pdf" }).click();
  await page.getByRole("menuitem", { name: "Remove document" }).click();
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

test("resumes a 50-page custom PDF after reload and offers an explicit keyword fallback", async ({ page }) => {
  const answer = "The dock permit requires a supervisor signature.";
  const buffer = pagePdf(Array.from({ length: 50 }, (_, i) =>
    [i === 24 ? answer : `Yard archive page ${i + 1}.`,
      ...Array.from({ length: 18 }, (_, j) => `Record ${i + 1}-${j + 1} lists a cable and jack for the site.`),
    ].join("\n")));
  const preparedBatches: string[] = [];
  let queryBatches = 0;
  let fail = true;
  await page.route("**/api/deep", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { available: true } });
      return;
    }
    const request = route.request().postDataJSON();
    if (request.operation === "embed") {
      if (request.values[0].startsWith("title: ")) {
        preparedBatches.push(request.values[0]);
        if (fail && preparedBatches.length === 2) {
          await route.fulfill({ status: 429, headers: { "Retry-After": "15" }, json: {
            error: "Cloudflare Workers AI is rate limited.", code: "cloudflare-rate",
          } });
          return;
        }
      } else {
        expect(request.values[0]).toBe("task: search result | query: " + answer);
        queryBatches++;
      }
      await route.fulfill({ json: {
        embeddings: request.values.map(() => Array.from({ length: 768 }, (_, i) => Number(i === 0))),
        usage: { model: "mock embedding", providerRequests: 1, inputTokens: 10, outputTokens: null, costUsd: null, durationMs: 0 },
      } });
      return;
    }
    expect(request.operation).toBe("retrieved");
    const input = { answer, coverage: "retrieved" as const, evidence: request.evidence as Evidence[] };
    const proof = [...judgmentRequest(input).excerpts].find(([, { evidence }]) => evidence.quote === answer);
    expect(proof?.[1].evidence.page).toBe(25);
    await route.fulfill({ json: summarizeJudgment(input, { claims: [
      { id: "s1", verdict: "supported", evidenceIds: [proof![0]], reason: "A supervisor signature is required for the dock permit." },
    ] }, []) });
  });
  async function attach() {
    await openDeep(page);
    const consent = page.getByRole("dialog");
    if (await consent.isVisible()) {
      await consent.getByRole("checkbox").check();
      await consent.getByRole("button", { name: /Agree & continue/ }).click();
    }
    await expect(page.getByRole("list", { name: "Attached sources" }).getByRole("listitem")).toHaveCount(1);
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await page.getByLabel("Upload reference files").setInputFiles({ name: "yard.pdf", mimeType: "application/pdf", buffer });
    await expect(page.getByRole("list", { name: "Attached sources" })).toContainText("yard.pdf");
    await page.getByRole("textbox", { name: "AI answer" }).fill(answer);
  }
  await page.goto("/");
  await attach();
  await page.getByRole("button", { name: "Prepare search index" }).click();
  await expect(page.locator(".workspace-error").getByRole("alert")).toContainText("Retry in 15 seconds");
  await expect(page.getByRole("button", { name: /yard.pdf.*Index paused/ })).toBeVisible();
  await page.getByRole("button", { name: "Check with keyword search" }).click();
  await expect(page.getByText("Keyword search only", { exact: true })).toBeVisible();
  expect(queryBatches).toBe(0);
  expect(preparedBatches).toHaveLength(2);

  await page.reload();
  await attach();
  fail = false;
  await page.getByRole("button", { name: "Prepare search index" }).click();
  await expect(page.getByRole("button", { name: /yard.pdf.*Hybrid ready/ })).toBeVisible();
  expect(preparedBatches[2]).toBe(preparedBatches[1]);
  expect(preparedBatches.slice(2)).not.toContain(preparedBatches[0]);
  await page.getByRole("button", { name: "Check claims" }).click();
  await expect(page.getByText("Selected passages", { exact: true })).toBeVisible();
  await expect(page.locator('[data-decision="supported"]').getByRole("heading", { name: "Supported by evidence" })).toBeVisible();
  await expect(page.getByText("Other sections may contain exceptions.", { exact: true })).toBeVisible();
  await expect(page.getByText("Keyword search only", { exact: true })).toHaveCount(0);
  expect(queryBatches).toBe(1);

  // A damaged cached vector must force preparation again.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("pinocchio-deep-index-v1");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("indexes", "readwrite");
      const cursor = transaction.objectStore("indexes").openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return reject(new Error("The expected custom index was not cached."));
        const entry = row.value;
        entry.index.vectors[0] = 0;
        row.update(entry);
      };
      transaction.onerror = () => reject(transaction.error);
      transaction.oncomplete = () => { db.close(); resolve(); };
    };
  }));
  const beforeCorruption = preparedBatches.length;
  await page.reload();
  await attach();
  await page.getByRole("button", { name: "Prepare search index" }).click();
  await expect(page.getByRole("button", { name: /yard.pdf.*Hybrid ready/ })).toBeVisible();
  expect(preparedBatches[beforeCorruption]).toBe(preparedBatches[0]);

  await page.getByRole("button", { name: "Deep privacy settings" }).click();
  await page.getByRole("button", { name: "Clear saved documents" }).click();
  await expect(page.getByRole("checkbox", { name: /Remember my documents/ })).not.toBeChecked();
});

test("keeps textless pages addressable in Deep while reporting partial coverage", async ({ page }) => {
  const answer = "Lock the south entrance during a drill.";
  await page.addInitScript(() => localStorage.setItem("pinocchio-deep-cloud-consent-v3", "accepted"));
  const posted: unknown[] = [];
  await page.route("**/api/deep", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { available: true } });
      return;
    }
    const request = route.request().postDataJSON();
    posted.push(request);
    expect(request).toMatchObject({ operation: "full", sources: [{ page: posted.length === 1 ? 2 : 1 }] });
    const partial = posted.length <= 3;
    expect(request.partialReference).toBe(partial ? true : undefined);
    const source = request.sources[0];
    const coverage = partial ? "retrieved" : "full";
    const input: JudgeInput = { answer, coverage, evidence: [evidenceRange(source, 0, source.text.length)] };
    const supported = { id: "s1", verdict: "supported", evidenceIds: ["e1"], reason: "The south entrance must be locked during drills." };
    // A stray statement ID invalidates the response even when the real claim is supported.
    const claims = posted.length === 3 ? [supported, { ...supported, id: "s2" }] : [supported];
    await route.fulfill({ json: summarizeJudgment(input, { claims }, []) });
  });
  await page.goto("/");
  await openDeep(page);
  await expect(page.getByRole("list", { name: "Attached sources" }).getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  const upload = page.getByLabel("Upload reference files");
  await upload.setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: pagePdf(["", ""]) });
  await expect(page.locator(".workspace-error").getByRole("alert")).toContainText("no extractable text");
  await upload.setInputFiles({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("broken") });
  await expect(page.locator(".workspace-error").getByRole("alert")).toContainText("could not be read");
  await upload.setInputFiles({ name: "part-scan.pdf", mimeType: "application/pdf", buffer: pagePdf(["", answer + "\nDrill records must be documented each month."]) });
  await expect(page.getByRole("button", { name: /^part-scan\.pdf/ })).toBeVisible();
  await page.getByRole("textbox", { name: "AI answer" }).fill(answer);
  await page.getByRole("button", { name: "Check claims" }).click();
  await expect(page.getByRole("heading", { name: "Supported by evidence" })).toBeVisible();
  await expect(page.getByText("Partial PDF extraction", { exact: true })).toBeVisible();
  await expect(page.getByText("Check the original PDF for missing content.")).toBeVisible();
  await page.getByText("Run details", { exact: false }).click();
  await expect(page.getByText(/1 PDF page\(s\) contain very little extractable text/)).toBeVisible();
  expect(posted).toHaveLength(1);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await upload.setInputFiles({
    name: "illustrated.pdf", mimeType: "application/pdf",
    buffer: pagePdf([answer + "\nDrill records must be documented each month."], 1),
  });
  await expect(page.getByRole("button", { name: /^illustrated\.pdf/ })).toBeVisible();
  await page.getByRole("textbox", { name: "AI answer" }).fill(answer);
  await page.getByRole("button", { name: "Check claims" }).click();
  await expect(page.getByRole("heading", { name: "Supported by evidence" })).toBeVisible();
  await page.getByText("Run details", { exact: false }).click();
  await expect(page.getByText(/1 PDF page\(s\) contain images/)).toBeVisible();
  expect(posted).toHaveLength(2);
  await page.getByRole("button", { name: "Check claims" }).click();
  await expect(page.locator('[data-decision="review"]').getByRole("heading", { name: "Review required" })).toBeVisible();
  await expect(page.getByText(/The check could not validate every finding/)).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await upload.setInputFiles({
    name: "complete.pdf", mimeType: "application/pdf",
    buffer: pagePdf([answer + "\nDrill records must be documented each month."]),
  });
  await expect(page.getByRole("button", { name: /^complete\.pdf/ })).toBeVisible();
  await page.getByRole("textbox", { name: "AI answer" }).fill(answer);
  await page.getByRole("button", { name: "Check claims" }).click();
  await expect(page.locator('[data-decision="accept"]').getByRole("heading", { name: "Accept", exact: true })).toBeVisible();
  await expect(page.getByText("Full reference", { exact: true })).toBeVisible();
  expect(posted).toHaveLength(4);
});

test("replaces the current sources and clears the answer after a successful upload", async ({ page }) => {
  await page.route("**/api/deep", (route) =>
    route.fulfill({ json: { available: false, state: "disabled" } }),
  );
  await page.goto("/");
  await openDeep(page);
  await page.getByRole("button", { name: /Agree & continue/ }).click();
  const answer = page.getByRole("textbox", { name: "AI answer" });
  await expect(answer).not.toHaveValue("");
  const upload = page.getByLabel("Upload reference files");
  await upload.setInputFiles({
    name: "broken.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("corrupt"),
  });
  await expect(page.locator(".workspace-error")).toContainText("could not be read");
  await expect(answer).not.toHaveValue("");
  await upload.setInputFiles({
    name: "my-reference.pdf",
    mimeType: "application/pdf",
    buffer: pagePdf(["The entry fee is EUR 10."]),
  });
  const sources = page.getByRole("list", { name: "Attached sources" });
  await expect(sources.getByRole("listitem")).toHaveCount(1);
  await expect(sources).toContainText("my-reference.pdf");
  await expect(answer).toHaveValue("");
});

test("offers an amendment from the last page of a long uploaded PDF", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("pinocchio-deep-cloud-consent-v3", "accepted");
  });
  const offeredPages = new Set<number>();
  await page.route("**/api/deep", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { available: true, state: "ready", embeddingsAvailable: false } });
      return;
    }
    const request = route.request().postDataJSON();
    if (request.operation === "embed") {
      await route.fulfill({ status: 503, json: { code: "cloudflare-configuration" } });
      return;
    }
    expect(request.operation).toBe("retrieved");
    for (const entry of request.evidence as Evidence[]) if (entry.page) offeredPages.add(entry.page);
    const input: JudgeInput = { answer: request.answer, coverage: "retrieved", evidence: request.evidence };
    const id = [...judgmentRequest(input).excerpts].find(([, item]) =>
      item.evidence.page === 100 && item.evidence.quote.includes("Trainees are excluded"))?.[0];
    await route.fulfill({ json: summarizeJudgment(input, { claims: [{
      id: "s1", verdict: id ? "contradicted" : "uncertain",
      reason: "The amended rule excludes trainees.", evidenceIds: id ? [id] : [],
    }] }, []) });
  });
  await page.goto("/");
  await openDeep(page);
  await expect(page.getByRole("textbox", { name: "AI answer" })).not.toHaveValue("");
  const pages = Array.from({ length: 100 }, (_, i) => i === 99
    ? "Trainees are excluded. This amendment supersedes every earlier facility access rule."
    : ["Trainees may enter the studio.", ...Array(12).fill("General building guidance applies.")].join("\n"));
  await page.getByLabel("Upload reference files").setInputFiles({
    name: "studio-access.pdf", mimeType: "application/pdf", buffer: pagePdf(pages),
  });
  await expect(page.getByRole("list", { name: "Attached sources" })).toContainText("100 pages");
  await page.getByRole("textbox", { name: "AI answer" }).fill("Trainees may enter the studio.");
  await page.getByRole("button", { name: "Prepare search index" }).click();
  await page.getByRole("button", { name: /keyword/i }).click();
  await expect(page.getByRole("heading", { name: "Reject", exact: true })).toBeVisible();
  expect(offeredPages.has(100)).toBe(true);
});
