import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { E2E_PASSWORD } from "../../playwright.config";

const sql = postgres(process.env.E2E_DATABASE_URL ?? `postgres://${process.env.USER ?? "postgres"}@localhost:5432/fourwins_e2e`, { max: 1 });
test.afterAll(() => sql.end());

/** A timer on one of today's tasks that has just run out. The app closes it the next time it looks. */
const timerRanOut = (title: string, minutes: number) => sql`
  insert into focus_sessions (player_id, daily_quest_id, local_date, planned_seconds, started_at, status)
  select player_id, id, local_date, ${minutes * 60}, now() - ${minutes * 60 + 1}::int * interval '1 second', 'running'
  from daily_quests where title = ${title} and player_id = (select player_id from auth_credentials where username = 'done_walker') and local_date = (now() at time zone 'Australia/Darwin')::date
`;

test("a finished timer asks Done?, and only your answer ticks the task", async ({ page, baseURL }) => {
  // Its own account, so the game tests still start from zero.
  const created = await page.request.post("/api/auth/signup", { headers: { origin: baseURL! }, data: { displayName: "Walker", username: "done_walker", password: E2E_PASSWORD } });
  expect(created.ok()).toBe(true);
  await page.goto("/os/day");
  const achieved = page.getByRole("region", { name: "Achievements" });
  await expect(achieved).toBeVisible();
  const ask = page.getByRole("status", { name: "Done?" });
  await expect(ask).toHaveCount(0);

  expect((await timerRanOut("Code for 60 minutes", 60)).count).toBe(1);
  await page.reload();
  await expect(ask).toContainText("60 minutes today on “Code for 60 minutes”");
  await expect(achieved).not.toContainText("✓ Code");
  await page.screenshot({ path: test.info().outputPath("done-question.png") });
  await ask.getByRole("button", { name: "Not yet" }).click();
  await expect(ask).toHaveCount(0);
  await expect(achieved).not.toContainText("✓ Code");

  expect((await timerRanOut("Code for 60 minutes", 25)).count).toBe(1);
  await page.reload();
  await expect(ask).toContainText("85 minutes today");
  await ask.getByRole("button", { name: "Yes, it's done" }).click();
  await expect(ask).toHaveCount(0);
  await expect(achieved).toContainText("✓ Code for 60 minutes");
});
