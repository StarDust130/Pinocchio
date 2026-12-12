import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { pagePdf } from "./pdf-fixture";

test("checks an example, selects evidence, exports the report and clears stale results", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Example library", { exact: false }).click();
  await page.getByRole("button", { name: /Mixed verdicts/ }).click();
  await page.getByRole("button", { name: "Check claims" }).click();
  await expect(
    page.getByRole("heading", { name: "Review claims" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("link", { name: "Review claims" }).click();
  await expect(page).toHaveURL(/#evidence-inspector$/u);
  await page.getByRole("button", { name: /^Doesn’t match:/ }).click();
  await expect(page.locator(".source-text mark")).toHaveText(
    "Returns are allowed within 30 days.",
  );
  const rows = page
    .getByRole("list", { name: "Evaluated claims" })
    .getByRole("listitem");
  await expect(rows.first()).toHaveAttribute("data-verdict", "contradicted");
  await expect(
    rows
      .first()
      .getByRole("button", { name: /Doesn’t match/ })
      .first(),
  ).toHaveAttribute("aria-expanded", "true");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download JSON" }).click();
  const download = await downloadPromise;
  const path = await download.path();
  const report = JSON.parse(await readFile(path, "utf8"));
  expect(report.counts).toMatchObject({ supported: 1, contradicted: 1 });
  expect(report.groundedness).toBe(0.5);
  expect(report.sources[0]).toMatchObject({
    id: "notes",
    name: "Pasted reference",
  });
  await page
    .locator(".answer-panel")
    .getByRole("button", { name: "Edit" })
    .click();
  await page
    .getByRole("textbox", { name: "AI answer" })
    .fill("Returns are allowed within 25 days.");
  await expect(
    page.getByRole("heading", { name: "Review claims" }),
  ).toHaveCount(0);
  await page.getByRole("textbox", { name: "AI answer" }).press("Control+Enter");
  await expect(page.getByText("0 of 1 claims verified.")).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Evaluation summary" })
      .locator(".finding-note"),
  ).toContainText("could not verify");
});

test("maps mixed PDF and TXT evidence to the right page and document", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Reset" }).click();
  await page.getByLabel("Upload reference files").setInputFiles([
    {
      name: "fees.pdf",
      mimeType: "application/pdf",
      buffer: pagePdf(["The entry fee is EUR 10.", "The entry fee is EUR 20."]),
    },
    {
      name: "duplicate.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("The entry fee is EUR 10."),
    },
  ]);
  await expect(
    page.getByRole("button", { name: /fees.pdf.*Ready/ }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "AI answer" })
    .fill("The entry fee is EUR 10.");
  await page.getByRole("button", { name: "Check claims" }).click();
  await expect(page.locator(".claim-toggle")).toContainText("Not sure");
  await expect(page.locator(".claim-detail:visible")).toContainText(
    "Inconclusive source context",
  );
  await page
    .getByRole("button", {
      name: /View source context.*fees\.pdf · Page 2/u,
    })
    .click();
  const viewer = page.getByRole("dialog");
  await expect(
    viewer.locator('canvas[aria-label="Original PDF page 2"]'),
  ).toBeVisible();
  await expect(viewer.getByText("The entry fee is EUR 20.")).toBeVisible();
  await expect(viewer.getByLabel("Evidence navigation")).toHaveCount(0);
  expect(await page.evaluate(() => CSS.highlights.has("notebook-pdf-evidence"))).toBe(false);
  await viewer.getByRole("button", { name: "Close preview" }).click();
  await page.getByRole("button", { name: "Actions for fees.pdf" }).click();
  await page.getByRole("menuitem", { name: "Remove document" }).click();
  await expect(
    page.getByRole("heading", { name: "Review claims" }),
  ).toHaveCount(0);
});

test("keeps a single proof highlight separate from ordinary previews and clears it after edits", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Reset" }).click();
  await page.getByLabel("Upload reference files").setInputFiles({
    name: "returns.pdf", mimeType: "application/pdf",
    buffer: pagePdf(["Returns are allowed within 30 days."]),
  });
  const preview = page.getByTitle("Preview returns.pdf", { exact: true });
  await preview.click();
  const viewer = page.getByRole("dialog");
  await expect(viewer.locator("canvas")).toBeVisible();
  await expect(viewer.getByLabel("Evidence navigation")).toHaveCount(0);
  await expect(viewer.locator(".viewer-evidence")).toHaveCount(0);
  await viewer.getByRole("button", { name: "Close preview" }).click();

  const answer = page.getByRole("textbox", { name: "AI answer" });
  await answer.fill("Returns are allowed within 30 days. Customers receive a gift.");
  await page.getByRole("button", { name: "Check claims" }).click();
  await page.locator(".claim-toggle").filter({ hasText: "Returns are allowed within 30 days." }).click();
  await page.getByRole("button", { name: /View original evidence.*returns\.pdf/ }).click();
  await expect(viewer.locator('.notebook-pdf-text[data-verdict="supported"]')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => CSS.highlights.has("notebook-pdf-evidence"))).toBe(true);
  await expect(viewer.getByLabel("Evidence navigation")).toHaveCount(0);
  await viewer.getByRole("button", { name: "Close preview" }).click();

  await page.locator(".claim-toggle").filter({ hasText: "Customers receive a gift." }).click();
  await expect(page.locator("[data-source-preview]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /View original evidence/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await answer.fill("Returns are allowed within 20 days.");
  await preview.click();
  await expect(viewer.locator(".viewer-evidence")).toHaveCount(0);
  expect(await page.evaluate(() => CSS.highlights.has("notebook-pdf-evidence"))).toBe(false);
});

test("rejects corrupt and partially scanned PDFs and recovers with a valid source", async ({
  page,
}) => {
  await page.goto("/");
  const upload = page.getByLabel("Upload reference files");
  await upload.setInputFiles({
    name: "broken.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("corrupt"),
  });
  await expect(page.locator(".workspace-error")).toContainText(
    "could not be read",
  );
  await upload.setInputFiles({
    name: "mixed.pdf",
    mimeType: "application/pdf",
    buffer: pagePdf(["The entry fee is EUR 10.", ""]),
  });
  await expect(page.locator(".workspace-error")).toContainText(
    "Page 2 has no extractable text",
  );
  await expect(page.locator(".document-list")).toHaveCount(0);
  await upload.setInputFiles({
    name: "valid.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Guests may borrow bikes."),
  });
  await expect(
    page.getByRole("button", { name: /valid.txt.*Ready/ }),
  ).toBeVisible();
  await expect(page.locator(".workspace-error")).toHaveCount(0);
});

test("cancels a PDF before its worker is ready and discards the late result", async ({
  page,
}) => {
  let release: () => void = () => {};
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/*pdf.worker*.mjs", async (route) => {
    await paused;
    await route.continue().catch(() => {});
  });
  await page.goto("/");
  await page.getByLabel("Upload reference files").setInputFiles({
    name: "pending.pdf",
    mimeType: "application/pdf",
    buffer: pagePdf(["The entry fee is EUR 10."]),
  });
  try {
    await expect(
      page.getByRole("button", { name: "Cancel", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
  } finally {
    release();
  }
  await expect(page.getByText("Operation cancelled.")).toBeVisible();
  await page.getByLabel("Upload reference files").setInputFiles({
    name: "replacement.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("The entry fee is EUR 20."),
  });
  await expect(
    page.getByRole("button", { name: /replacement.txt.*Ready/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /pending.pdf.*Ready/ }),
  ).toHaveCount(0);
});

test("uses static mascots under reduced motion and keeps mobile dark mode usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await page.goto("/");
  await expect
    .poll(async () =>
      page
        .locator(".mascot img")
        .evaluate((image: HTMLImageElement) => image.currentSrc),
    )
    .toContain("/mascot/static/welcome.svg");
  await page.getByRole("button", { name: "Switch color theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();
});

test("accepts a dropped TXT, replaces it, and copies the exact source evidence", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("button", { name: "Reset" }).click();
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(
      new File(["The entry fee is EUR 10."], "dropped.txt", {
        type: "text/plain",
      }),
    );
    return data;
  });
  await page
    .locator(".source-drop")
    .dispatchEvent("drop", { dataTransfer: transfer });
  await transfer.dispose();
  await expect(
    page.getByRole("button", { name: /dropped.txt.*Ready/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Actions for dropped.txt" }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("menuitem", { name: "Replace document" }).click(),
  ]);
  await chooser.setFiles({
    name: "new-fee.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("The entry fee is EUR 12."),
  });
  await expect(
    page.getByRole("button", { name: /new-fee.txt.*Ready/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /dropped.txt.*Ready/ }),
  ).toHaveCount(0);
  await page
    .getByRole("textbox", { name: "AI answer" })
    .fill("The entry fee is EUR 12.");
  await page.getByRole("button", { name: "Check claims" }).click();
  await page
    .getByRole("button", {
      name: "Matches: The entry fee is EUR 12.",
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "Copy original evidence" }).click();
  await expect(page.getByText("Evidence copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "The entry fee is EUR 12.",
  );
});

test("filters expandable claims and grows the nose from contradictions only", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "AI answer" });
  await input.fill(
    "Returns are allowed within 30 days. Returns are allowed within 60 days. Customers receive free maps. Returns are allowed within 10 days.",
  );
  await page.getByRole("button", { name: "Check claims" }).click();
  const nose = page.locator(".mascot-contradiction");
  const scale = 0.34 + (1 - 0.34) / 4;
  await expect(nose).toHaveAttribute("data-nose-scale", String(scale));
  expect(
    await nose
      .locator(".mascot-nose")
      .evaluate((element) => getComputedStyle(element).animationName),
  ).toBe("none");
  const comparison = page.locator('.claim-comparison[data-quantity="true"]');
  await expect(
    page.locator('.claim-row[data-verdict="contradicted"] .claim-title'),
  ).toContainText("60 days");
  await expect(comparison.locator(".source-block")).toContainText("30 days");
  await page
    .getByRole("group", { name: "Filter by verdict" })
    .getByRole("button", { name: "No proof found 1" })
    .click();
  await expect(page.locator(".claim-row")).toHaveCount(1);
  const toggle = page.locator(".claim-toggle");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".claim-detail:visible")).toContainText(
    "Quick has no source quote",
  );
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: /^Matches:/ }).click();
  await expect(page.locator(".claim-row")).toHaveCount(4);
  await page
    .locator(".claim-detail:visible")
    .getByText("Technical details", { exact: true })
    .click();
  await expect(
    page
      .locator(".claim-detail:visible")
      .getByText("exact-fact", { exact: true }),
  ).toBeVisible();
});

for (const colorScheme of ["light", "dark"] as const) {
  for (const width of [360, 1440]) {
    test(`keeps the ${colorScheme} notebook and mascot in bounds at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme });
      await page.goto("/");
      const mascot = await page.locator(".mascot img").boundingBox();
      const toolbar = await page.locator(".notebook-toolbar").boundingBox();
      expect(mascot).toBeTruthy();
      expect(toolbar).toBeTruthy();
      expect((mascot?.y ?? 0) + (mascot?.height ?? 0)).toBeLessThan(
        toolbar?.y ?? 0,
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    });
  }
}
