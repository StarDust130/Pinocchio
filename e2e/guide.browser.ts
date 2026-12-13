import { expect, test } from "@playwright/test";

test("walks through real Quick outcomes and preserves direct guide links", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/deep") || r.url().includes("huggingface"))
      calls.push(r.url());
  });
  await page.goto("/docs");
  const demo = page.getByRole("region", { name: "Try a claim" });
  await expect(demo.getByRole("status")).toContainText("Doesn’t match");
  for (const [claim, verdict] of [
    ["30 days", "Matches"],
    ["free replacements", "No proof found"],
    ["without a receipt", "Not sure"],
    ["60 days", "Doesn’t match"],
  ]) {
    const choice = demo.getByRole("button", {
      name: new RegExp(claim === "30 days" ? "30 days\\.$" : claim),
    });
    await choice.focus();
    await page.keyboard.press("Enter");
    await expect(choice).toHaveAttribute("aria-pressed", "true");
    await expect(demo.getByRole("status")).toContainText(verdict);
  }
  for (const id of ["quick", "semantic", "deep", "benchmark", "lessons"]) {
    await page.goto("/docs#" + id);
    await expect(
      page.locator("#" + id + " h3, #" + id + " h2").first(),
    ).toBeInViewport();
  }
  expect(calls).toEqual([]);
});

test("keeps the illustrated guide readable in both themes with reduced motion", async ({
  page,
}, info) => {
  for (const [width, colorScheme] of [
    [1440, "dark"],
    [768, "light"],
    [390, "dark"],
    [320, "light"],
  ] as const) {
    await page.setViewportSize({ width, height: 920 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto("/docs");
    await expect(page.locator(".guide-demo")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await expect(
      page.locator(".guide-demo .mascot-contradiction"),
    ).toBeVisible();
    await expect(page.locator(".guide-demo .mascot-nose")).toHaveCSS(
      "animation-name",
      "none",
    );
    await page.screenshot({ path: info.outputPath("docs-" + width + ".png") });
    const nav = page.getByRole("navigation", { name: "Guide chapters" });
    if (width <= 900) await nav.getByRole("combobox").selectOption("sources");
    else await nav.getByRole("link", { name: "Sources" }).click();
    await expect(page.locator("#sources h2")).toBeInViewport();
  }
});

test("protects the prefilled example until Playground can accept edits", async ({
  page,
}) => {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/_next/static/**/*.js", async (route) => {
    await ready;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  const answer = page.getByRole("textbox", { name: "AI answer" });
  const reference = page.getByRole("textbox", { name: "Reference document" });
  try {
    await expect(answer).toBeVisible();
    await expect(answer).not.toBeEditable({ timeout: 1500 });
    await expect(reference).not.toBeEditable();
  } finally {
    release();
  }
  await expect(answer).toBeEditable();
  await expect(reference).toBeEditable();
  await answer.fill("Replacement answer.");
  await expect(answer).toHaveValue("Replacement answer.");
});
