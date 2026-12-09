import { expect, test, type Page } from "@playwright/test";

const shot = async (page: Page, name: string, fullPage = false) => {
  if (!process.env.E2E_SCREENSHOTS) return;
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage });
};

test("plan a meeting, read the brief, add the transcript, follow up and see deals at risk", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Explore with sample data" }).first().click();
  // A guest lands on the dashboard (people get the tour there; automated browsers skip it).
  await expect(page).toHaveURL(/\/app$/);

  // Before the meeting
  await page.goto("/app/plans/new");
  await page.getByLabel("Deal").selectOption({ label: "Acme Manufacturing — Acme Cloud Transformation" });
  await page.getByLabel("Meeting title").fill("Budget walkthrough");
  await page.getByRole("button", { name: /Daniel Reed/ }).click();
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByLabel("Attendee 2 name").fill("Arjun Mehta");
  await page.getByLabel("Attendee 2 role").fill("Finance Director");
  await page.getByLabel(/^Agenda for you/).fill("Downtime plan\nBudget and sign-off");
  await page.getByRole("button", { name: "Save and prepare brief" }).click();
  await expect(page).toHaveURL(/\/app\/plans\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Budget walkthrough" })).toBeVisible();
  await expect(page.getByText("What is Arjun Mehta’s role in this decision?")).toBeVisible();
  await expect(page.getByText("Not in the CRM yet")).toBeVisible();
  await expect(page.getByText("Source of truth")).toBeVisible();
  await shot(page, "brief", true);

  // After the call
  await page.getByRole("link", { name: "The call is done — add the transcript" }).click();
  await expect(page.getByLabel("Which planned meeting was this?")).not.toHaveValue("");
  await page.getByRole("button", { name: /Discovery call/ }).click();
  const select = page.getByLabel("Which planned meeting was this?");
  await select.selectOption((await select.locator("option", { hasText: "Budget walkthrough" }).getAttribute("value"))!);
  await page.getByRole("button", { name: "Analyze transcript" }).click();
  await expect(page).toHaveURL(/\/app\/meetings\/[0-9a-f-]+/);
  await expect(page.getByRole("link", { name: "Budget walkthrough" })).toBeVisible();

  // Follow-ups, then back round the loop
  await page.getByRole("tab", { name: "Short message" }).click();
  await expect(page.getByLabel("For a chat app or text message")).toHaveValue(/thanks for the time today/);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "I’ve sent it — log to CRM" }).click();
  await expect(page.getByText(/Logged to the CRM by Guest/)).toBeVisible();
  // The debrief drafts the next meeting from what is still open; the rep reviews and confirms it.
  await expect(page.getByText("The next meeting is drafted")).toBeVisible();
  await page.getByRole("link", { name: "Review the next meeting" }).click();
  await expect(page).toHaveURL(/\/app\/plans\/[0-9a-f-]{36}$/);

  // Leaders
  await page.goto("/app/forecast");
  await expect(page.getByRole("heading", { level: 1, name: "Deals at risk of slipping" })).toBeVisible();
  await expect(page.getByText("Main reason:").first()).toBeVisible();
  await shot(page, "forecast", true);
  expect(errors).toEqual([]);
});
