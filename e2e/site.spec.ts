import { expect, test } from "@playwright/test";

test("a new user signs up, starts empty without sample data buttons, and has no theme switch", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login?tab=signup");
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeDisabled();
  await page.getByLabel("Your name").fill("Test Person");
  await page.getByLabel("Company or team").fill("Test Team");
  await page.getByLabel("Email").fill("new.person@example.com");
  await page.getByLabel("Password (at least 10 characters)").fill("a-long-test-password");
  await page.getByText("Sales manager", { exact: true }).click();
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/app$/);
  // The chosen role decides the home page: a sales manager sees the team view.
  await expect(page.getByRole("heading", { level: 1, name: "Team today" })).toBeVisible();
  // Sample data lives in the guest workspace on the home page; a real account starts empty.
  await expect(page.getByRole("heading", { name: "Let’s set up your workspace" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Load (sample companies|showcase data)/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Owner console" })).toHaveCount(0);
  // The status is 200 because the page is streamed; what matters is that no owner data is rendered.
  await page.goto("/app/owner");
  await expect(page.getByRole("heading", { name: "Off course" })).toBeVisible();
  expect(await page.content()).not.toContain("Contact messages");

  await page.goto("/app");
  // One light theme: there is no switch.
  await expect(page.getByRole("button", { name: /dark mode|light mode/i })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("Beam says hi, answers a written question and the contact form works", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/I’m Beam/)).toBeVisible();
  await page.getByRole("button", { name: "Ask me something" }).click();
  await page.getByRole("button", { name: "Can it change my CRM on its own?" }).last().click();
  await expect(page.getByRole("status").getByRole("button", { name: "Questions" })).toBeVisible();
  await page.getByRole("button", { name: "Close Beam’s message" }).click();

  const contact = page.locator("#contact");
  await contact.getByLabel("Name").fill("Visitor");
  await contact.getByLabel("Email").fill("visitor@example.com");
  await contact.getByLabel("Message").fill("Hello there");
  await contact.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Message received")).toBeVisible();
});

test.describe("cookie choice", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("is asked once, and the answer is kept", async ({ page }) => {
    await page.goto("/");
    const banner = page.getByRole("dialog", { name: "Cookies on SalesPilot" });
    await expect(banner).toBeVisible();
    await banner.getByRole("button", { name: "Decline" }).click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(banner).toHaveCount(0);
    expect((await page.context().cookies()).find((c) => c.name === "sp_consent")?.value).toBe("declined");
  });
});

test("the site owner signs up without a code; the owner console waits for the email confirmation", async ({ page }) => {
  await page.goto("/login?tab=signup");
  await expect(page.getByText("I own this site")).toHaveCount(0);
  await expect(page.getByLabel("Owner setup code")).toHaveCount(0);
  await page.getByLabel("Your name").fill("Site Owner");
  await page.getByLabel("Company or team").fill("Owner Team");
  await page.getByLabel("Email").fill("owner@example.com");
  await page.getByLabel("Password (at least 10 characters)").fill("a-long-test-password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app$/);
  // The test server sends no email, so the address stays unconfirmed: no owner rights yet, and the page says why.
  await expect(page.getByText("Confirm your email to open the Owner console")).toBeVisible();
  await expect(page.getByRole("link", { name: "Owner console" })).toHaveCount(0);
  await page.getByRole("button", { name: "Send the email again" }).click();
  await expect(page.getByText(/Email isn’t set up on this server/)).toBeVisible();
  await page.goto("/app/owner");
  await expect(page.getByRole("heading", { name: "Off course" })).toBeVisible();
});

test("the boarding pass code opens Flight SP-101, which plays as a cartoon that pauses and steps like a video", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${page.url()} ${e.message.slice(0, 80)}`));
  await page.goto("/");
  const code = page.getByRole("link", { name: /Watch Flight SP-101/ });
  // A real QR code is drawn for this site's own address.
  await expect(code.locator("svg path").first()).toBeAttached();
  await code.click();
  await expect(page).toHaveURL(/\/flight$/);
  const clip = page.getByRole("region", { name: /Flight SP-101, scene 1 of 10: Kestrel & Vale/ });
  await expect(clip.locator("svg").first()).toBeVisible();
  await expect(page.getByText(/brilliant with clients, and buried in admin/).first()).toBeVisible();
  await expect(clip).toHaveAttribute("aria-label", /Playing/);
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(clip).toHaveAttribute("aria-label", /Paused/);
  await clip.press("ArrowRight");
  await expect(page.getByRole("region", { name: /scene 2 of 10: Buried in admin/ })).toBeVisible();
  await page.getByRole("button", { name: /8\. The approval/ }).click();
  await expect(page.getByText(/approves it with a one-time code/).first()).toBeVisible();
  await page.getByRole("button", { name: /10\. Landing/ }).click();
  await expect(page.getByRole("button", { name: "Try it with sample data" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Get started free" }).last()).toBeVisible();
  // The whole story is also there as text.
  await page.getByText("Read the story as text").click();
  await expect(page.getByText("Kestrel & Vale, Larkspur Foods and everyone in the story are made up.")).toBeVisible();
  expect(errors).toEqual([]);
});
