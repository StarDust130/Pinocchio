import { test, expect } from "@playwright/test";

test("v2 review exports and restores a decision without running an engine", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/deep")) calls.push(r.url());
  });
  await page.goto("/benchmark/review");
  await expect(
    page.getByRole("heading", { name: "Review the labels" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Freeze dataset" }),
  ).toBeDisabled();
  await page.getByLabel("Reviewer", { exact: true }).fill("Test reviewer");
  await page.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(page.getByText(/1 of 63 reviewed/)).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Set 2, passage 3" }),
  ).toBeChecked();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export review" }).click();
  const download = await saving;
  await page.reload();
  await expect(page.getByText(/0 of 63 reviewed/)).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator('input[type="file"]').setInputFiles(await download.path());
  await expect(page.getByText(/1 of 63 reviewed/)).toBeVisible();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 820 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  expect(calls).toHaveLength(0);
});
