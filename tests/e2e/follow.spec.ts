import { expect, test } from "@playwright/test";
import { E2E_PASSWORD } from "../../playwright.config";

test("the Earn card: one income action, a promise, and I'm stuck", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("sabin");
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: /Enter the world/ }).click();
  await page.waitForURL("/os");
  await page.goto("/os/day"); // the Earn card lives on the Day page, behind Rafa's Menu

  const card = page.getByRole("region", { name: "Follow through" });
  await expect(card).toContainText("Find one business to help"); // nobody on the list yet

  // A potential client who is interested. The name stays on this card.
  await card.getByText(/People you could earn from/).click();
  await card.getByLabel("Who (a business or a person)").fill("Joe's Plumbing");
  await card.getByLabel("Stage", { exact: true }).selectOption("interested");
  await card.getByRole("button", { name: "Add" }).click();
  await expect(card).toContainText("Build client demo");
  await expect(card).toContainText("For Joe's Plumbing (Interested)");
  await card.screenshot({ path: test.info().outputPath("earn-card.png") });

  // Promise it: two hours.
  await card.getByLabel("How long").selectOption("120");
  await card.getByLabel("Why it matters (optional)").fill("Towards the MacBook");
  await card.getByRole("button", { name: "Promise it" }).click();
  await expect(card).toContainText("Your promise");
  await expect(card).toContainText("First step: Build one working feature");
  await card.screenshot({ path: test.info().outputPath("promise-card.png") });

  // Stuck: a smaller step of its own, five minutes, started at once.
  await card.getByRole("button", { name: "I'm stuck" }).click();
  await expect(card).toContainText("Smaller step now: Build one working feature");
  await card.screenshot({ path: test.info().outputPath("stuck-card.png") });

  // What the board would get (the same answer Device Studio reads): the step's timer, and never the client's name.
  const s = await (await page.request.get("/api/os/device-state")).json();
  expect(s.focus.plannedSeconds).toBe(300);
  expect(s.task.title).toBe("Build one working feature");
  expect(JSON.stringify(s)).not.toContain("Joe");
  expect(JSON.stringify(s)).not.toContain("Towards the MacBook");
});
