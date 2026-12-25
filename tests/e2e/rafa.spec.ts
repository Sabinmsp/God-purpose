import { devices, expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { E2E_PASSWORD } from "../../playwright.config";

const sql = postgres(process.env.E2E_DATABASE_URL ?? `postgres://${process.env.USER ?? "postgres"}@localhost:5432/fourwins_e2e`, { max: 1 });
test.afterAll(() => sql.end());
const phone = devices["Pixel 7"];
test.use({ viewport: phone.viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
/** Nothing may stick out sideways on a phone. */
const fits = async (page: Page) => expect(await page.locator("main.os").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

test("one goal, one task: choose, start, finish honestly", async ({ page, baseURL }) => {
  // Its own account, so the game tests still start from zero.
  const created = await page.request.post("/api/auth/signup", { headers: { origin: baseURL! }, data: { displayName: "Sam", username: "rafa_walker", password: E2E_PASSWORD } });
  expect(created.ok()).toBe(true);
  const [{ id: me }] = await sql`select player_id as id from auth_credentials where username = 'rafa_walker'`;
  // Near bedtime Rafa says "rest" (a real rule), so use the latest bedtime there is: 4:59 at night.
  // A day runs from 5:00 to 4:59, so only its very last hour still reads as late.
  await sql`insert into day_plans (player_id, local_date, focus_target_minutes, bedtime_minute)
    values (${me}, (now() at time zone 'Australia/Darwin')::date, 50, ${4 * 60 + 59})`;
  await page.goto("/os");

  // Choose the goal, say why and when. Amounts in its title stay covered here.
  const goal = page.getByRole("region", { name: "Your main goal" });
  await goal.getByRole("button", { name: /for a car/ }).click();
  await expect(goal).toContainText("Save ••• for a car");
  await goal.getByLabel("Why does this matter to you?").fill("Freedom to work anywhere");
  await goal.getByRole("button", { name: "Save", exact: true }).click();
  await expect(goal).toContainText("Freedom to work anywhere");
  if (await goal.getByRole("button", { name: "In a week" }).isVisible()) await goal.getByRole("button", { name: "In a week" }).click();
  await expect(goal).toContainText(/days left/);

  // Write the next step. It becomes the one task.
  await page.getByRole("button", { name: "Write the next step for this goal" }).click();
  await page.getByLabel("What will exist when you finish?").fill("A one-page offer");
  await page.getByLabel("First small step (optional)").fill("Write one customer problem");
  await page.getByRole("button", { name: "This is my task" }).click();
  const task = page.getByRole("region", { name: "Your one task" });
  await expect(task).toContainText("A one-page offer");
  await task.getByRole("button", { name: "How long do you have today?" }).click();
  await page.getByRole("button", { name: "two hours" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sam, you have two hours. Let's finish something.");
  await fits(page);
  await shot(page, "home");
  // The whole decision is on the first screen: no scrolling to reach Start.
  await expect(task.getByRole("button", { name: "Start working" })).toBeInViewport({ ratio: 1 });

  // Stuck: one practical change, then work.
  await task.getByRole("button", { name: "I'm stuck" }).click();
  await shot(page, "stuck");
  await page.getByRole("button", { name: "I don't know where to start" }).click();
  await expect(page.getByRole("status", { name: "One change" })).toContainText("Do only this: Write one customer problem");
  await page.getByRole("button", { name: "Start 5 minutes" }).click();
  const working = page.getByRole("region", { name: "Working" });
  await expect(working.getByRole("timer")).toHaveText(/^0[45]:\d\d$/);
  await shot(page, "working");

  // The timer ends. It asks, and does not tick anything by itself.
  await sql`update focus_sessions set started_at = now() - interval '301 seconds' where status = 'running' and player_id = ${me}`;
  await page.reload();
  const finish = page.getByRole("form", { name: "What did you finish" });
  await expect(finish).toContainText("A one-page offer");
  await shot(page, "finish");
  await expect(finish.getByRole("button", { name: "It's finished" })).toBeDisabled();
  await finish.getByRole("button", { name: "Not finished yet" }).click();
  await expect(task).toContainText("A one-page offer");

  await task.getByRole("button", { name: "I finished" }).click();
  await finish.getByLabel("What did you actually finish?").fill("The offer, one page, sent to one person");
  await finish.getByRole("button", { name: "It's finished" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("You finished something real for your goal. Well done.");
  await expect(page.getByRole("list", { name: "Your four pillars today" })).toContainText("Financial done");
  await shot(page, "done");

  // A change made elsewhere shows up when the phone restores the page.
  await sql`update goals set reason = 'Time with my family' where player_id = ${me} and is_primary`;
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(goal).toContainText("Time with my family");

  // Everything else is behind the menu, and the record is there to correct.
  await page.getByText("Menu", { exact: true }).click();
  await shot(page, "menu");
  await page.getByRole("link", { name: "Goals and what you finished" }).click();
  await expect(page.getByRole("region", { name: "What actually happened" })).toContainText("The offer, one page, sent to one person");
  await fits(page);
  await page.getByRole("link", { name: "← Rafa" }).click();
  await expect(goal).toBeVisible();
});
