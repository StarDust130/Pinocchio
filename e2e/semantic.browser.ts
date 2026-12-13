import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import semanticExamples from "../datasets/semantic-examples.json" with { type: "json" };
import { semanticModel } from "../src/engine/semantic-model";
import type { EvaluationResult } from "../src/engine/types";

const modelAsset = (url: URL) =>
  url.hostname === "huggingface.co" ||
  url.hostname.endsWith(".hf.co") ||
  url.pathname.includes("ort-wasm") ||
  url.pathname.endsWith(".wasm");

async function allowModel(page: Page) {
  await page.getByRole("button", { name: /^Semantic/ }).click();
  await page.getByRole("button", { name: "Download model" }).click();
}

async function report(
  page: Page,
): Promise<EvaluationResult & { durationMs: number }> {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download JSON" }).click();
  return JSON.parse(await readFile(await (await download).path(), "utf8"));
}

test("loads grouped Semantic examples in both Notebook themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    await page.getByRole("button", { name: /^Semantic/ }).click();
    await page.getByRole("button", { name: "Not now" }).click();
    await page.getByRole("button", { name: /Example library/ }).click();
    const library = page.locator(".example-list");
    await expect(library.getByRole("tab")).toHaveCount(4);
    await expect(library.getByRole("button")).toHaveCount(3);
    await library.getByRole("tab", { name: /Assure/ }).click();
    const box = await library.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360).toBe(true);
    await library
      .getByRole("button", { name: /Equipment inspection report/ })
      .click();
    await expect(
      page.getByRole("textbox", { name: "Reference document" }),
    ).toHaveValue(/cracked hydraulic hose/);
    await expect(library).toHaveCount(0);
  }
});

test("Quick and the consent dialog do not fetch model or WASM assets", async ({
  page,
  context,
}) => {
  const requests: string[] = [];
  context.on("request", (request) => {
    if (modelAsset(new URL(request.url()))) requests.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Check claims" }).click();
  expect((await report(page)).mode).toBe("quick");
  await page.getByRole("button", { name: /^Semantic/ }).click();
  await expect(page.getByRole("dialog")).toContainText("about 123 MB");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Set up Semantic" }),
  ).toBeVisible();
  expect(requests).toEqual([]);
});

test("cancels loading on a mode change, retries after setup failure and offers Quick", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const error = page.locator(".workspace-error").getByRole("alert");
  let release = () => {};
  const pause = new Promise<void>((resolve) => {
    release = resolve;
  });
  let seen = () => {};
  const requested = new Promise<void>((resolve) => {
    seen = resolve;
  });
  let waiting = true;
  await context.route(modelAsset, async (route) => {
    if (waiting) {
      seen();
      await pause;
    }
    await route.abort().catch(() => {});
  });
  try {
    await allowModel(page);
    await requested;
    await expect(
      page.getByRole("progressbar", { name: "Model files loaded" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /^Quick/ }).click();
    await expect(
      page.getByRole("button", { name: "Cancel Semantic" }),
    ).toHaveCount(0);
  } finally {
    waiting = false;
    release();
  }
  await expect(error).toHaveCount(0);
  await allowModel(page);
  await expect(error).toContainText("could not start");
  await page.getByRole("button", { name: "Retry model setup" }).click();
  await page.getByRole("button", { name: "Download model" }).click();
  await expect(error).toContainText("could not start");
  await page.getByRole("button", { name: "Switch to Quick" }).click();
  await page.getByRole("button", { name: "Check claims" }).click();
  expect((await report(page)).mode).toBe("quick");
});

test("runs the pinned model in the production worker and reopens its cache", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.PINOCCHIO_REAL_MODEL !== "1",
    "Opt-in model download (~123 MB)",
  );
  test.setTimeout(360_000);
  await page.goto("/");
  const readHeartbeat = await page.evaluateHandle(() => {
    let last = performance.now();
    const gaps: number[] = [];
    const timer = setInterval(() => {
      const now = performance.now();
      gaps.push(now - last);
      last = now;
    }, 16);
    return () => {
      clearInterval(timer);
      gaps.sort((a, b) => a - b);
      return { p95: gaps[Math.floor(gaps.length * 0.95)], max: gaps.at(-1) };
    };
  });
  const start = performance.now();
  await allowModel(page);
  await expect(page.getByText(/Semantic is ready/)).toBeVisible({
    timeout: 300_000,
  });
  console.info("Semantic cold setup ms", Math.round(performance.now() - start));

  const cases = [
    {
      source: "The kiln cycle lasts ninety minutes.",
      answer: "The kiln cycle lasts 1.5 hours.",
      verdict: "supported",
    },
    {
      source: "The loom width is 40–60 cm.",
      answer: "The loom width is 0.8 m.",
      verdict: "contradicted",
    },
    {
      source: "The lobby contains an oak chair.",
      answer: "The lobby contains furniture.",
      verdict: "supported",
      winner: "entailment",
    },
    {
      source: "The lobby contains furniture.",
      answer: "The lobby contains an oak chair.",
      verdict: "uncertain",
      winner: "neutral",
    },
    {
      source: "The depot is closed on Sundays.",
      answer: "The depot is open on Sundays.",
      verdict: "contradicted",
      winner: "contradiction",
    },
    {
      source: "The archives close at sunset.",
      answer: "The archives shut at sundown.",
      verdict: "supported",
      winner: "entailment",
    },
    {
      source: "Oxygen is released during photosynthesis.",
      answer: "Photosynthesis releases oxygen.",
      verdict: "supported",
      winner: "entailment",
    },
    {
      source: "Staff can enter the lab only after completing safety training.",
      answer: "Staff can enter the lab.",
      verdict: "uncertain",
      reason: /condition|unresolved/u,
      investigated: true,
    },
    {
      source: "The booking deposit is 30 USD.",
      answer: "The booking deposit is 40 USD.",
      verdict: "contradicted",
    },
    {
      source: `The archive contains ${"wooden ".repeat(540)}boxes.`,
      answer: "The archive has wooden boxes.",
      verdict: "uncertain",
      reason: /token limit/u,
    },
  ] as const;
  for (const { source, answer, verdict, ...expected } of cases) {
    for (const panel of [".answer-panel", ".source-panel"]) {
      const edit = page
        .locator(panel)
        .getByRole("button", { name: "Edit", exact: true });
      if (await edit.isVisible()) await edit.click();
    }
    await page
      .getByRole("textbox", { name: "Reference document" })
      .fill(source);
    await page.getByRole("textbox", { name: "AI answer" }).fill(answer);
    await page.getByRole("button", { name: "Check claims" }).click();
    const result = await report(page);
    expect(result).toMatchObject({ mode: "semantic", model: semanticModel });
    const [claim] = result.claims;
    expect(claim).toMatchObject({ verdict, text: answer });
    if ("winner" in expected) {
      expect(claim.verifiedBy).toBe("nli");
      if (claim.verifiedBy !== "nli")
        throw new Error("Expected real NLI scores");
      const [assessment] = claim.assessments;
      const scores = assessment.scores;
      expect(scores[expected.winner]).toBe(Math.max(...Object.values(scores)));
      expect(claim.evidence[0]).toMatchObject({
        sourceId: "notes",
        quote: source,
        start: 0,
        end: source.length,
      });
      if (verdict === "supported") {
        await expect(
          page
            .getByRole("list", { name: "Evaluated claims" })
            .getByRole("button"),
        ).toHaveAttribute("aria-expanded", "false");
        await page
          .getByRole("button", { name: `Matches: ${answer}`, exact: true })
          .click();
      }
      if (verdict === "uncertain") {
        const detail = page.locator(".claim-detail:visible");
        await expect(
          detail.getByRole("heading", { name: "Inconclusive source context" }),
        ).toBeVisible();
        await expect(
          detail.getByRole("figure").getByRole("blockquote"),
        ).toHaveText(source);
        await detail
          .getByRole("button", { name: /View source context/ })
          .click();
        await expect(
          page.getByRole("textbox", { name: "Reference document" }),
        ).toBeFocused();
        await expect(page.locator(".source-text mark")).toHaveCount(0);
      } else {
        await expect(page.locator(".source-text mark")).toHaveText(source);
      }
      await page.getByText("Technical details", { exact: true }).click();
      await expect(
        page.getByText(/Entailment .+Contradiction .+Neutral/u),
      ).toBeVisible();
      console.info(
        "Semantic warm check ms",
        Math.round(result.durationMs),
        scores,
      );
    } else {
      expect(claim.verifiedBy).toBe(
        "investigated" in expected ? "nli" : "rules",
      );
      if ("reason" in expected) expect(claim.reason).toMatch(expected.reason);
    }
  }
  const facility = semanticExamples.find(({ id }) => id === "facility")!;
  for (const panel of [".answer-panel", ".source-panel"]) {
    const edit = page
      .locator(panel)
      .getByRole("button", { name: "Edit", exact: true });
    if (await edit.isVisible()) await edit.click();
  }
  await page
    .getByRole("textbox", { name: "Reference document" })
    .fill(facility.reference);
  await page.getByRole("textbox", { name: "AI answer" }).fill(facility.answer);
  await page.getByRole("button", { name: "Check claims" }).click();
  const inspection = await report(page);
  expect(inspection.claims.map(({ verdict }) => verdict)).toEqual([
    "supported",
    "contradicted",
    "unsupported",
    "supported",
  ]);
  for (const claim of inspection.claims) {
    expect(facility.answer.slice(claim.start, claim.end)).toBe(claim.text);
    for (const item of claim.evidence)
      expect(facility.reference.slice(item.start, item.end)).toBe(item.quote);
  }
  await expect(page.getByText("2 of 4 claims verified.")).toBeVisible();
  await expect(page.getByText("50% supported")).toBeVisible();
  await expect(page.locator(".source-text mark")).toHaveAttribute(
    "data-verdict",
    "contradicted",
  );
  console.info(
    "Semantic page timer gaps ms",
    await readHeartbeat.evaluate((stop) => stop()),
  );
  await readHeartbeat.dispose();
  await page.getByRole("button", { name: /^Quick/ }).click();
  await context.route(modelAsset, (route) => route.abort());
  await page.reload();
  const cached = performance.now();
  await page.getByRole("button", { name: /^Semantic/ }).click();
  await expect(page.getByText(/Semantic is ready/)).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  console.info(
    "Semantic cached setup ms",
    Math.round(performance.now() - cached),
  );
  await page.getByRole("button", { name: "Check claims" }).click();
  expect((await report(page)).mode).toBe("semantic");

  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: unknown) {
      if ((message as { type?: string })?.type === "evaluate") {
        queueMicrotask(() => this.dispatchEvent(new Event("error")));
      } else {
        post.call(this, message);
      }
    };
  });
  await page.getByRole("button", { name: "Check claims" }).click();
  await expect(
    page.locator(".workspace-error").getByRole("alert"),
  ).toContainText("could not finish");
  await expect(page.getByRole("button", { name: "Download JSON" })).toHaveCount(
    1,
  );
  await expect(page.locator(".workspace-error")).toContainText("previous completed check");
  await page.getByRole("button", { name: "Switch to Quick" }).click();
  await page.getByRole("button", { name: "Check claims" }).click();
  expect((await report(page)).mode).toBe("quick");
});
