import { expect, test } from "@playwright/test";

// The test server has no Groq key, so the Copilot answers with rules and must say so.
test("the Copilot answers by rules, clients open as a map, and guests see what needs an account", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${page.url()} ${e.message.slice(0, 80)}`));
  await page.goto("/");
  await page.getByRole("button", { name: "Explore with sample data" }).first().click();
  // A guest lands on the dashboard (people get the tour there; automated browsers skip it).
  await expect(page).toHaveURL(/\/app$/);

  await page.goto("/app/copilot");
  await page.getByRole("button", { name: "Which deals are at risk?" }).click();
  await expect(page.getByText("Answered by rules, no AI").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Umbrella Reporting Upgrade/ }).first()).toBeVisible();
  // A second question keeps the page working (a scroll effect once crashed it on re-render).
  await page.getByLabel("Ask the Copilot").fill("What’s waiting for approval?");
  await page.getByLabel("Ask the Copilot").press("Enter");
  await expect(page.getByText("Answered by rules, no AI")).toHaveCount(2);

  await page.goto("/app/clients");
  await page.getByRole("link", { name: /Acme Manufacturing/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Acme Manufacturing" })).toBeVisible();
  await expect(page.getByText("Client map")).toBeVisible();

  await page.goto("/app/settings");
  await expect(page.getByText("Guest workspaces can’t connect a calendar.", { exact: false })).toBeVisible();
  await expect(page.getByText("Guest workspaces can’t create tokens", { exact: false })).toBeVisible();
  expect(errors).toEqual([]);
});
