import { expect, test, type Page } from "@playwright/test";

const shot = async (page: Page, name: string, fullPage = false) => {
  if (!process.env.E2E_SCREENSHOTS) return;
  await page.waitForTimeout(1600); // let entrance animations finish
  await page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage });
};

async function openDemo(page: Page) {
  await page.goto("/");
  if ((page.viewportSize()?.width ?? 0) > 500) await shot(page, "landing");
  await page.getByRole("button", { name: "Explore with sample data" }).first().click();
  // A guest lands on the dashboard (people get the tour there; automated browsers skip it).
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { level: 1, name: "Team today" })).toBeVisible();
  // These tests start from After the call.
  await page.goto("/app/workspace");
}

async function analyze(page: Page, sampleTitle: RegExp) {
  await page.goto("/app/workspace");
  await page.getByRole("button", { name: sampleTitle }).click();
  await page.getByRole("button", { name: "Analyze transcript" }).click();
  await expect(page).toHaveURL(/\/app\/meetings\/[0-9a-f-]+/);
}

test("visitor goes from transcript to audited CRM update", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openDemo(page);
  await page.getByRole("button", { name: /Discovery call/ }).click();
  await page.getByRole("button", { name: "Check speakers" }).click();
  await expect(page.getByLabel("Side of Daniel Reed")).toHaveValue("customer");
  await shot(page, "workspace");

  await page.getByRole("button", { name: "Analyze transcript" }).click();
  await expect(page).toHaveURL(/\/app\/meetings\//);
  await expect(page.getByText("Rules engine", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: /^Budget E\d/ }).click();
  await expect(page.locator("mark")).toContainText("$50,000");
  await shot(page, "evidence");

  const review = page.locator("#review");
  await expect(review.getByText("Awaiting approval")).toBeVisible();
  await review.scrollIntoViewIfNeeded();
  await shot(page, "proposal");
  await review.getByRole("button", { name: "Get confirmation code" }).click();
  const code = await page.getByTestId("confirmation-code").innerText();
  await review.getByLabel("Type the code to confirm").fill(code);
  await review.getByRole("checkbox", { name: /I have reviewed/ }).check();
  await review.getByRole("button", { name: "Approve and apply" }).click();

  await expect(page.getByText(/SalesPilot CRM write-back: succeeded/)).toBeVisible();
  await expect(page.getByText("What changed in the CRM")).toBeVisible();
  await expect(page.getByText("crm.write_succeeded")).toBeVisible();
  await page.getByText("What changed in the CRM").scrollIntoViewIfNeeded();
  await shot(page, "applied");

  await page.goto("/app/activity");
  await expect(page.getByText(/Hash chain intact/)).toBeVisible();
  for (const [path, heading, name] of [["/app", "Team today", "dashboard"], ["/app/pipeline", "Pipeline health", "pipeline"], ["/app/reliability", "CRM reliability", "reliability"]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await shot(page, name);
  }
  for (const path of ["/app/meetings", "/app/proposals", "/app/approvals", "/app/accounts", "/app/contacts", "/app/deals", "/app/integrations", "/app/settings", "/docs", "/login", "/demo"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
  }
  await page.goto("/app/prep");
  await page.getByRole("button", { name: "Generate brief" }).click();
  await expect(page.getByRole("heading", { name: "Sources" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a sales representative cannot approve, and conflicts block approval", async ({ page }) => {
  await openDemo(page);
  await analyze(page, /Pricing review/);
  await expect(page.getByText("Approval is blocked by validation:")).toBeVisible();
  await expect(page.getByRole("button", { name: "Get confirmation code" })).toBeDisabled();
  // Switching role goes to the dashboard, where that role's tour starts; come back to the meeting.
  const meeting = page.url();
  await page.getByLabel("View as").selectOption("rep");
  await expect(page.getByRole("heading", { level: 1, name: "Your day" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Approval center" })).toHaveCount(0);
  await page.goto(meeting);
  await expect(page.getByText("Your role cannot approve proposals.")).toBeVisible();
});

test("adversarial transcript is flagged, and a replay creates nothing", async ({ page }) => {
  await openDemo(page);
  await analyze(page, /Safety check/);
  await expect(page.getByText(/Guardrail: suspected prompt injection/)).toBeVisible();
  await shot(page, "guardrails");
  await expect(page.locator("#review").getByText("Deal stage")).toHaveCount(0);
  await analyze(page, /Safety check/);
  await expect(page.getByText(/already processed for this deal/)).toBeVisible();
});

test("unsupported uploads are refused and the layout works on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await openDemo(page);
  await page.locator('input[type="file"]').setInputFiles({ name: "malware.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") });
  await expect(page.getByRole("alert").filter({ hasText: "Unsupported file type" })).toBeVisible();
  await analyze(page, /Discovery call/);
  await expect(page.getByRole("heading", { name: "Original transcript" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await shot(page, "mobile");
});
