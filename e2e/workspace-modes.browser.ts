import { expect, test, type Page } from "@playwright/test";
import { pagePdf } from "./pdf-fixture";

const notes = (page: Page) =>
  page.getByRole("textbox", { name: "Reference document" });
const answer = (page: Page) => page.getByRole("textbox", { name: "AI answer" });
const mode = (page: Page, name: RegExp) =>
  page
    .getByRole("group", { name: "Evaluation modes" })
    .getByRole("button", { name });
const pdf = (name: string, text: string) => ({
  name,
  mimeType: "application/pdf",
  buffer: pagePdf([text, "The policy is reviewed annually."]),
});

test("keeps references, PDF attachments and completed checks in their own modes", async ({
  page,
}) => {
  await page.goto("/");
  await notes(page).fill("The standard return window is 30 days.");
  await page
    .getByLabel("Upload reference files")
    .setInputFiles(
      pdf("quick-policy.pdf", "Returns are accepted within 30 days."),
    );
  await expect(
    page.getByRole("list", { name: "Attached sources" }),
  ).toContainText("quick-policy.pdf");
  await answer(page).fill("The standard return window is 30 days.");
  await page.getByRole("button", { name: "Check claims" }).click();
  await expect(
    page.getByRole("region", { name: "Evaluation summary" }),
  ).toBeVisible();

  await mode(page, /^Semantic/).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(
    page.getByRole("list", { name: "Attached sources" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Evaluation summary" }),
  ).toHaveCount(0);
  await notes(page).fill("The workshop starts at eight.");
  await page
    .getByLabel("Upload reference files")
    .setInputFiles(pdf("semantic-policy.pdf", "The workshop starts at eight."));
  await expect(
    page.getByRole("list", { name: "Attached sources" }),
  ).toContainText("semantic-policy.pdf");
  await answer(page).fill("The workshop starts at eight.");

  await mode(page, /^Quick/).click();
  await expect(
    page.getByRole("list", { name: "Attached sources" }),
  ).toContainText("quick-policy.pdf");
  await expect(
    page.getByRole("region", { name: "Evaluation summary" }),
  ).toBeVisible();
  await expect(notes(page)).toHaveValue(
    "The standard return window is 30 days.",
  );

  await mode(page, /^Semantic/).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(
    page.getByRole("list", { name: "Attached sources" }),
  ).toContainText("semantic-policy.pdf");
  await expect(notes(page)).toHaveValue("The workshop starts at eight.");
  await expect(answer(page)).toHaveValue("The workshop starts at eight.");
  await page
    .getByRole("button", { name: /semantic-policy.pdf.*Ready/ })
    .click();
  await expect(
    page.locator('canvas[aria-label="Original PDF page 1"]'),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await mode(page, /^Deep/).click();
  await page.getByRole("button", { name: /Agree & continue/ }).click();
  const deepSources = page.getByRole("list", { name: "Attached sources" });
  await expect(deepSources.getByRole("listitem")).toHaveCount(1);
  await expect(deepSources).not.toContainText(/quick-policy|semantic-policy/);
});

test("limits hosted Deep evaluations in browser storage", async ({ page }) => {
  let posts = 0;
  await page.addInitScript(() =>
    localStorage.setItem("pinocchio-deep-cloud-consent-v3", "accepted"),
  );
  await page.route("**/api/deep", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          available: true,
          hosted: true,
          state: "ready",
          embeddingsAvailable: false,
        },
      });
      return;
    }
    posts++;
    await route.fulfill({ status: 422, json: { error: "Mock Deep failure." } });
  });

  await page.goto("/");
  await mode(page, /^Deep/).click();
  await expect(answer(page)).not.toHaveValue("", { timeout: 10_000 });
  await page.getByRole("button", { name: "Reset" }).click();
  await page.getByLabel("Upload reference files").setInputFiles({
    name: "returns.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("The return window is 30 days."),
  });
  await expect(page.getByRole("list", { name: "Attached sources" })).toContainText("returns.txt");
  await answer(page).fill("The return window is 30 days.");
  await expect(page.getByRole("button", { name: "Check claims" })).toBeEnabled();

  await page.getByRole("button", { name: "Check claims" }).click();
  await expect(page.getByText("Mock Deep failure.", { exact: true })).toBeVisible();
  expect(posts).toBe(1);
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("pinocchio-deep-daily-evaluations") ?? "null"),
    ),
  ).toMatchObject({ count: 1 });

  await page.evaluate(() => {
    const key = "pinocchio-deep-daily-evaluations";
    const saved = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...saved, count: 3 }));
  });
  await page.getByRole("button", { name: "Check claims" }).click();
  const limit = page.getByRole("dialog", { name: "Deep is taking a little break" });
  await expect(limit).toBeVisible();
  const reset = await page.evaluate(() => {
    const next = new Date();
    next.setUTCHours(24, 0, 0, 0);
    return new Intl.DateTimeFormat(undefined, {
      weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    }).format(next);
  });
  await expect(limit).toContainText(reset);
  await expect(limit.locator(".mascot")).toBeVisible();
  await limit.getByRole("button", { name: "Got it" }).click();
  await expect(limit).toHaveCount(0);
  expect(posts).toBe(1);
});

async function savedDocuments(page: Page) {
  return page.evaluate(async () => {
    const name = "pinocchio-deep-index-v1";
    if (!(await indexedDB.databases()).some((db) => db.name === name)) return 0;
    return new Promise<number>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction("indexes", "readonly");
        const count = transaction.objectStore("indexes").count();
        count.onsuccess = () => resolve(count.result);
        count.onerror = () => reject(count.error);
        transaction.oncomplete = () => db.close();
      };
    });
  });
}

test("returns to Quick on outside dismissal and asks again on Deep reentry", async ({ page }) => {
  await page.goto("/");
  await mode(page, /^Deep/).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await page.mouse.click(5, 5);
  await expect(dialog).toHaveCount(0);
  await expect(mode(page, /^Quick/)).toHaveAttribute("aria-pressed", "true");
  await mode(page, /^Deep/).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Not now" }).click();
  await expect(mode(page, /^Quick/)).toHaveAttribute("aria-pressed", "true");
  await mode(page, /^Deep/).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /Agree & continue/ }).click();
  await expect(mode(page, /^Deep/)).toHaveAttribute("aria-pressed", "true");
  await mode(page, /^Quick/).click();
  await mode(page, /^Deep/).click();
  await expect(dialog).toHaveCount(0);
});

test("keeps Deep onboarding, private cache choices and text examples inside Deep", async ({
  page,
}) => {
  let paidRequests = 0;
  await page.route("**/api/deep", async (route) => {
    if (route.request().method() !== "GET") paidRequests++;
    await route.fulfill({ json: { available: false, state: "disabled" } });
  });
  await page.goto("/");
  await mode(page, /^Deep/).click();
  const onboarding = page.getByRole("dialog");
  await expect(onboarding).toContainText("Look a little deeper.");
  const remember = onboarding.getByRole("checkbox", {
    name: /Remember my documents/,
  });
  await expect(onboarding.getByRole("checkbox")).toHaveCount(1);
  await expect(remember).not.toBeChecked();
  await remember.check();
  await onboarding.getByRole("button", { name: /Agree & continue/ }).click();
  await page.getByRole("button", { name: "+ Add text" }).click();

  const privateNote = "The emergency exit is inspected each Friday.";
  await notes(page).fill(privateNote);
  await page
    .getByLabel("Upload reference files")
    .setInputFiles(pdf("private-handbook.pdf", privateNote));
  await expect(
    page.getByRole("button", { name: /^private-handbook\.pdf.*Text ready/ }),
  ).toBeVisible();
  expect(await savedDocuments(page)).toBe(0);

  await page.getByRole("button", { name: /Example library/ }).click();
  await page.getByRole("tab", { name: /Text examples/ }).click();
  await page.getByRole("button", { name: "Fully supported" }).click();
  await expect(notes(page)).toHaveValue(new RegExp(privateNote));
  await expect(
    page.getByRole("button", { name: /^private-handbook\.pdf.*Text ready/ }),
  ).toBeVisible();
  const cloudAction = page.getByRole("button", { name: /^(?:Prepare search index|Check claims)$/ });
  await expect(cloudAction).toBeDisabled();
  await expect(cloudAction).toHaveAccessibleDescription("Cloud checks are disabled here. You can still explore examples.");

  await mode(page, /^Quick/).click();
  await expect(
    page.getByRole("button", { name: "Deep privacy settings" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Reset" }).click();
  await mode(page, /^Deep/).click();
  await expect(onboarding).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /^private-handbook\.pdf.*Text ready/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Deep privacy settings" }).click();
  await page.getByRole("button", { name: "Clear saved documents" }).click();
  await expect.poll(() => savedDocuments(page)).toBe(0);
  await expect(
    page.getByRole("checkbox", { name: /Remember my documents/ }),
  ).not.toBeChecked();
  await page.keyboard.press("Escape");
  await page
    .getByLabel("Upload reference files")
    .setInputFiles(pdf("session-only.pdf", "The warehouse opens at 08:00."));
  await expect(
    page.getByRole("button", { name: /^session-only\.pdf.*Text ready/ }),
  ).toBeVisible();
  expect(await savedDocuments(page)).toBe(0);
  await page.reload();
  await mode(page, /^Deep/).click();
  await expect(
    page.getByRole("list", { name: "Attached sources" }).getByRole("listitem"),
  ).toHaveCount(1);
  await expect(onboarding).toHaveCount(0);
  await page.getByRole("button", { name: "Deep privacy settings" }).click();
  await page.getByRole("button", { name: "Revoke cloud consent" }).click();
  await mode(page, /^Quick/).click();
  await mode(page, /^Deep/).click();
  await expect(onboarding).toBeVisible();
  expect(paidRequests).toBe(0);
});

test("aligns the notebook editors and puts labeled icon actions beside the answer heading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 850, height: 900 });
  await page.goto("/");
  for (const name of [/^Quick/, /^Semantic/, /^Deep/]) {
    if (!name.test("Quick")) {
      await mode(page, name).click();
      await page.getByRole("button", {
        name: name.test("Deep") ? /Agree & continue/ : "Not now",
      }).click();
    }
    if (name.test("Deep"))
      await page.getByRole("button", { name: "+ Add text" }).click();
    const reference = (await notes(page).boundingBox())!;
    const response = (await answer(page).boundingBox())!;
    expect(reference.y).toBe(response.y);
    expect(reference.height).toBe(response.height);
  }
  const paste = page.getByRole("button", { name: "Paste answer" });
  await paste.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Paste answer");
  expect(
    await paste.evaluate(
      (button) =>
        button.parentElement?.closest(".panel-title")?.querySelector("h2")
          ?.textContent,
    ),
  ).toBe("AI answer");
  await page.setViewportSize({ width: 390, height: 820 });
  expect((await notes(page).boundingBox())!.height).toBe(
    (await answer(page).boundingBox())!.height,
  );
});
