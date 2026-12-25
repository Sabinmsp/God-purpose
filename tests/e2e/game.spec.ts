import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { E2E_PASSWORD } from "../../playwright.config";

const worldReady = (page: Page) => expect(page.locator(`[data-testid="game-canvas"][data-ready="true"] canvas`)).toBeVisible({ timeout: 30_000 });

/** The game opens on either the welcome-back screen or the daily title screen (never both). */
async function dismissOpeners(page: Page) {
  const welcome = page.getByTestId("welcome");
  const title = page.getByTestId("title-screen");
  await welcome.or(title).first().waitFor({ timeout: 2_000 }).catch(() => {});
  if (await welcome.isVisible().catch(() => false)) await welcome.getByRole("button").click();
  if (await title.isVisible().catch(() => false)) await title.getByRole("button", { name: /Continue/ }).click();
  await expect(welcome).toBeHidden();
  await expect(title).toBeHidden();
}

/** Every visit opens in the pixel world; the Today list is one tap away. */
async function enterWorld(page: Page) {
  await worldReady(page);
  await dismissOpeners(page);
}

async function login(page: Page, opens: "world" | "today" = "world") {
  await page.goto("/login");
  await page.getByLabel("Username").fill("sabin");
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: /Enter the world/ }).click();
  await page.waitForURL("/");
  await enterWorld(page);
  if (opens === "world") return;
  await page.getByRole("button", { name: "Today view" }).click();
  await expect(page.getByTestId("today-app")).toBeVisible();
}

async function state(page: Page) {
  const res = await page.request.get("/api/state");
  expect(res.status()).toBe(200);
  return (await res.json()).state;
}

test.describe.configure({ mode: "serial" });

test("unauthenticated visitors only see the login page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Username").fill("sabin");
  await page.getByLabel("Password", { exact: true }).fill("1234");
  await page.getByRole("button", { name: /Enter the world/ }).click();
  await expect(page.locator("#login-error")).toContainText(/isn't right/);
  await expect(page).toHaveURL(/\/login$/);
});

test("protected APIs refuse requests without a session or from another origin", async ({ request, baseURL }) => {
  expect((await request.get("/api/state")).status()).toBe(401);
  expect((await request.get("/api/export")).status()).toBe(401);
  const noOrigin = await request.post("/api/quests/complete", { data: { dailyQuestId: "00000000-0000-4000-8000-000000000000" } });
  expect(noOrigin.status()).toBe(403);
  const sameOrigin = await request.post("/api/quests/complete", {
    data: { dailyQuestId: "00000000-0000-4000-8000-000000000000" },
    headers: { origin: baseURL! },
  });
  expect(sameOrigin.status()).toBe(401);
  // The login page never contains the password or its hash.
  const html = await (await request.get("/login")).text();
  expect(html).not.toMatch(/scrypt\$|correct horse/);
});

test("reminders: the worker and scheduler are reachable without a session, and notification buttons need a signed token", async ({ request, baseURL }) => {
  // A phone must be able to update its service worker after the login has expired.
  const sw = await request.get("/sw.js", { maxRedirects: 0 });
  expect(sw.status()).toBe(200);
  expect(sw.headers()["content-type"]).toContain("javascript");
  expect(sw.headers()["cache-control"]).toContain("no-store");
  expect(await sw.text()).toContain("notificationclick");

  const manifest = await request.get("/manifest.webmanifest", { maxRedirects: 0 });
  expect(manifest.status()).toBe(200);
  expect((await manifest.json()).start_url).toBe("/?view=today");
  for (const icon of ["/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/badge-96.png"]) {
    expect((await request.get(icon, { maxRedirects: 0 })).status(), icon).toBe(200);
  }

  // The scheduler answers with counts only; nobody has reminders on, so nothing is sent.
  const cron = await request.get("/api/cron/nudge/morning");
  expect(cron.status()).toBe(200);
  expect(await cron.json()).toMatchObject({ ok: true, players: 0, sent: 0, delivered: 0 });
  expect((await request.get("/api/cron/nudge/anything-else")).status()).toBe(404);

  const forged = { token: "00000000-0000-4000-8000-000000000000.1900000000.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", action: "complete" };
  expect((await request.post("/api/push/act", { data: forged, headers: { origin: baseURL! } })).status()).toBe(403);
  expect((await request.post("/api/push/act", { data: forged })).status()).toBe(403);
  expect((await request.post("/api/push/subscribe", { data: {}, headers: { origin: baseURL! } })).status()).toBe(401);
});

test("first visit: welcome screen, real progress, and persistence", async ({ page, baseURL }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill("sabin");
  await page.getByLabel("Password", { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: /Enter the world/ }).click();
  await page.waitForURL("/");

  // Session cookie is HttpOnly + SameSite=Strict and invisible to scripts.
  const cookies = await page.context().cookies();
  const session = cookies.find((c) => c.name.includes("fw_session"))!;
  expect(session.httpOnly).toBe(true);
  expect(session.sameSite).toBe("Strict");
  expect(await page.evaluate(() => document.cookie)).not.toContain("fw_session");

  const welcome = page.getByTestId("welcome");
  await expect(welcome).toBeVisible({ timeout: 30_000 });
  await expect(welcome).toContainText("Welcome, Sabin!");
  await expect(welcome).toContainText("Nothing is earned just by logging in");
  await welcome.getByRole("button").click();

  await enterWorld(page);
  await expect(page.getByTestId("hud-name")).toHaveText("Sabin");
  await expect(page.getByTestId("hud-level")).toContainText("LV 1");
  const before = await state(page);
  expect(before.stats.overall.totalXp).toBe(0);
  expect(before.savings.totalBalanceCents).toBe(0);

  // Complete a real quest from the board (Q is handled by the world, so wait for it to be live).
  await worldReady(page);
  await page.keyboard.press("q");
  const board = page.getByRole("dialog", { name: "The Daily Four Wins" });
  await expect(board).toBeVisible();
  await board.getByRole("button", { name: "Complete Read for 20 minutes" }).click();
  await expect(page.getByTestId("toast-xp").first()).toContainText("+20 Mental XP");
  await expect(board.getByRole("button", { name: "Undo Read for 20 minutes" })).toBeVisible();
  // Repeated clicking can't farm XP: the second press is an undo, then a single re-award.
  await board.getByRole("button", { name: "Undo Read for 20 minutes" }).click();
  await board.getByRole("button", { name: "Complete Read for 20 minutes" }).click();
  await expect(board.getByRole("button", { name: "Undo Read for 20 minutes" })).toBeVisible();
  expect((await state(page)).stats.pillars.mental.xp).toBe(20);
  await page.keyboard.press("Escape");

  // Save toward tuition in the Wealth Kingdom.
  await page.getByRole("button", { name: /Financial level/ }).click();
  const wealth = page.getByRole("dialog", { name: "Wealth Kingdom" });
  const tuition = wealth.getByTestId("vault-tuition");
  await tuition.getByRole("button", { name: "+ Deposit" }).click();
  await tuition.getByLabel("Amount saved").fill("1,300");
  await tuition.getByRole("button", { name: "Add to vault" }).click();
  await expect(wealth.getByTestId("vault-tuition-balance")).toHaveText("A$1,300.00");
  await expect(tuition).toContainText("10%");

  // Withdrawals can never exceed the vault, and are allowed below it.
  await tuition.getByRole("button", { name: "− Withdraw" }).click();
  await tuition.getByLabel("Amount withdrawn").fill("5000");
  await tuition.getByRole("button", { name: "Withdraw" }).last().click();
  await expect(page.getByTestId("toast-error")).toContainText("can't withdraw more");
  await expect(wealth.getByTestId("vault-tuition-balance")).toHaveText("A$1,300.00");
  await page.keyboard.press("Escape");

  const after = await state(page);
  expect(after.stats.pillars.financial.xp).toBeGreaterThanOrEqual(30); // savings quest + 10% milestone
  expect(after.achievements.map((a: { key: string }) => a.key)).toEqual(expect.arrayContaining(["first_quest", "first_deposit", "tuition_10"]));

  // Refresh: everything is still there.
  await page.reload();
  await enterWorld(page);
  await expect(page.locator(`[data-testid="game-canvas"][data-ready="true"] canvas`)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("welcome")).toBeHidden();
  const reloaded = await state(page);
  expect(reloaded.stats.pillars.mental.xp).toBe(20);
  expect(reloaded.savings.goals.find((g: { key: string }) => g.key === "tuition").balanceCents).toBe(130000);

  // Tampered requests from the logged-in browser are rejected by the server.
  const tamper = await page.request.post("/api/savings/move", {
    headers: { origin: baseURL! },
    data: { requestId: crypto.randomUUID(), goalId: reloaded.savings.goals[0].id, direction: "deposit", amountCents: -999999 },
  });
  expect(tamper.status()).toBe(400);
  const balanceInjection = await page.request.post("/api/savings/move", {
    headers: { origin: baseURL! },
    data: { requestId: crypto.randomUUID(), goalId: reloaded.savings.goals[0].id, direction: "deposit", amountCents: 1, balanceCents: 1300000 },
  });
  expect(balanceInjection.status()).toBe(200);
  const final = await state(page);
  expect(final.savings.goals.find((g: { key: string }) => g.key === "tuition").balanceCents).toBe(130001);
});

test("another device sees the same character, goals, balances and unlocks", async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await phone.newPage();
  await login(page);
  const s = await state(page);
  // A phone opens straight in the village, ready to walk.
  await expect(page.getByTestId("switch-place")).toHaveText(/Rooms/);
  await expect(page.getByTestId("joystick")).toBeVisible();
  await expect(page.getByTestId("reminder-card")).toBeVisible();
  const [card, bar] = [await page.getByTestId("reminder-card").boundingBox(), await page.getByTestId("phone-strip").boundingBox()];
  expect(card!.y + card!.height, "the reminder card covers the next mission").toBeLessThanOrEqual(bar!.y);
  await page.screenshot({ path: test.info().outputPath("village-phone.png") });
  await page.getByRole("button", { name: "Today view" }).click();

  // Today view: the wins ring matches the server, one next step, no horizontal scroll.
  const wonPillars = new Set(s.today.quests.filter((q: { status: string }) => q.status === "done").map((q: { pillar: string }) => q.pillar));
  await expect(page.getByTestId("today-wins")).toHaveAttribute("aria-label", `${wonPillars.size} of 4`);
  await expect(page.getByTestId("next-step")).toBeVisible();
  // The story chapter and the daily mission board: one featured mission per pillar, the read one already won.
  await expect(page.getByTestId("today-chapter")).toContainText(/Chapter [IV]+/);
  await expect(page.getByTestId("mission-mental")).toHaveText("Read for 20 minutes");
  await expect(page.getByTestId("tick-mental")).toHaveAttribute("aria-label", "Undo Read for 20 minutes");
  await expect(page.getByTestId("board-footer")).toContainText(`XP today ${s.today.xpToday.mental + s.today.xpToday.physical + s.today.xpToday.spiritual + s.today.xpToday.financial}`);
  // One pixel-art look: pillars are drawn as pixel icons, not emoji.
  for (const p of ["mental", "physical", "spiritual", "financial"]) await expect(page.getByTestId("today-app").locator(`svg[data-icon="${p}"]`).first()).toBeVisible();
  await expect(page.getByTestId("mission-board")).not.toContainText(/🧠|💪|🧘|💰/u);
  // The weekly boss: last week's weakest pillar, with its health as the wins still needed.
  await expect(page.getByTestId("boss-card")).toContainText(s.boss.name);
  await expect(page.getByTestId("boss-hp")).toHaveAttribute("aria-valuenow", String(s.boss.hp));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Progress" }).click();
  await expect(page.getByText(`Level ${s.stats.overall.level}`)).toBeVisible();
  // The pixel world is one tap away.
  await page.getByRole("button", { name: "World" }).click();
  await worldReady(page);
  expect(s.stats.pillars.mental.xp).toBe(20);
  expect(s.savings.goals.find((g: { key: string }) => g.key === "tuition").balanceCents).toBe(130001);
  expect(s.today.quests.find((q: { title: string }) => q.title === "Read for 20 minutes").status).toBe("done");
  expect(s.goals.find((g: { linkedSource: string }) => g.linkedSource === "savings:tuition").currentValue).toBeCloseTo(1300.01);

  await page.getByTestId("switch-place").click();

  // Mobile layout: all the rooms side by side with today's next step on one screen; the joystick is for walking, so it waits in the village.
  await expect(page.getByTestId("phone-strip")).toBeVisible();
  await expect(page.getByTestId("joystick")).toHaveCount(0);
  await expect(page.getByTestId("switch-place")).toHaveText(/Village/);
  // The rooms are floors of one tower: the floor buttons ride the lift, a second tap walks in,
  // and inside a room the switcher hops to the next room or back up to the tower.
  await expect(page.getByTestId("tower-nav")).toBeVisible();
  await expect(page.getByTestId("floor-home")).toHaveAttribute("aria-current", "location");
  await page.getByTestId("floor-bank").click();
  await expect(page.getByTestId("floor-bank")).toHaveAttribute("aria-current", "location");
  await page.getByTestId("floor-bank").click();
  await expect(page.getByTestId("room-switcher")).toContainText("Wealth Bank");
  await page.getByTestId("room-next").click();
  await expect(page.getByTestId("room-switcher")).toContainText("Home");
  await page.getByTestId("room-tower").click();
  await expect(page.getByTestId("tower-nav")).toBeVisible();
  await page.getByTestId("switch-place").click();
  await expect(page.getByTestId("joystick")).toBeVisible();
  await expect(page.getByTestId("switch-place")).toHaveText(/Rooms/);
  // The village is shown close up; the map button shows all of it and back.
  await expect(page.getByTestId("zoom-controls")).toBeVisible();
  await page.getByTestId("zoom-map").click();
  await expect(page.getByTestId("zoom-map")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("zoom-in").click();
  await expect(page.getByTestId("zoom-map")).toHaveAttribute("aria-pressed", "false");
  const strip = await page.getByTestId("phone-strip").boundingBox();
  const stick = await page.getByTestId("joystick").boundingBox();
  expect(strip!.y + strip!.height).toBeLessThanOrEqual(stick!.y + 1);
  // Touch joystick + action button, no horizontal scroll.
  await expect(page.getByTestId("joystick")).toBeVisible();
  await expect(page.getByTestId("action-button")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // Nothing floats over the controls (e.g. the reminder prompt): a covered joystick can't be touched.
  for (const id of ["joystick", "action-button"]) {
    const onTop = await page.getByTestId(id).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    expect(onTop, `${id} is covered by another element`).toBe(true);
  }

  // Drag the joystick left: the character walks and the new position is saved.
  const startX = s.player.position.x ?? 512;
  const box = (await page.getByTestId("joystick").boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 60, cy, { steps: 4 });
  await page.waitForTimeout(1500);
  await page.mouse.up();
  await page.waitForTimeout(5000);
  const moved = await state(page);
  expect(moved.player.position.x).toBeLessThan(startX - 20);

  // Left inside a room: opening the app again still shows the village.
  await page.request.post("/api/player/position", { headers: { origin: new URL(page.url()).origin }, data: { scene: "temple", x: 173, y: 178, facing: "up" } });
  await page.goto("about:blank"); // so the old page cannot save its own position again
  const again = await phone.newPage();
  await again.goto("/");
  await enterWorld(again);
  await expect(again.getByTestId("zoom-controls")).toBeVisible();
  await expect(again.getByTestId("room-switcher")).toHaveCount(0);
  await phone.close();
});

test("keyboard movement, interaction and the home scene", async ({ page }) => {
  await login(page);
  // Headless software WebGL can run at a frame or two per second, and Phaser
  // caps each frame's time step, so hold the key until the save lands.
  await page.waitForTimeout(1500);
  const s0 = await state(page);
  await page.keyboard.down("ArrowRight");
  let s1 = s0;
  for (let i = 0; i < 30 && (s1.player.position.x ?? 0) <= (s0.player.position.x ?? 0) + 10; i++) {
    await page.waitForTimeout(1000);
    s1 = await state(page);
  }
  await page.keyboard.up("ArrowRight");
  expect(s1.player.position.x).toBeGreaterThan((s0.player.position.x ?? 0) + 10);
  expect(s1.player.position.facing).toBe("right");

  // Walk back up to the front door and go inside.
  await page.request.post("/api/player/position", {
    headers: { origin: new URL(page.url()).origin },
    data: { scene: "village", x: 512, y: 240, facing: "up" },
  });
  await page.reload();
  await enterWorld(page);
  await expect(page.locator(`[data-testid="game-canvas"][data-ready="true"] canvas`)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("focus-prompt")).toContainText("Your Home", { timeout: 10_000 });
  await page.keyboard.press("e");
  await expect(page.getByTestId("focus-prompt")).not.toContainText("Your Home", { timeout: 5000 });
  // Entering saves the position as the scene changes; walking inside saves it again.
  await page.keyboard.down("ArrowUp");
  let scene = "village";
  for (let i = 0; i < 30 && scene !== "home"; i++) {
    await page.waitForTimeout(1000);
    scene = (await state(page)).player.position.scene;
  }
  await page.keyboard.up("ArrowUp");
  expect(scene).toBe("home");
});

test("winning all four pillars grows the village, celebrates, and is recorded in the journey", async ({ page }) => {
  await login(page);
  // Stand in the village, beside the daily chest (the previous test ended inside the home).
  await page.request.post("/api/player/position", {
    headers: { origin: new URL(page.url()).origin },
    data: { scene: "village", x: 472, y: 404, facing: "up" },
  });
  await page.reload();
  await enterWorld(page);
  await expect(page.locator(`[data-testid="game-canvas"][data-ready="true"] canvas`)).toBeVisible({ timeout: 30_000 });
  const canvas = page.getByTestId("game-canvas");
  const s0 = await state(page);
  const wonToday = new Set(s0.today.quests.filter((q: { status: string }) => q.status === "done").map((q: { pillar: string }) => q.pillar));
  expect(wonToday.size).toBeLessThan(4);
  await expect(canvas).toHaveAttribute("data-decorations", String(wonToday.size));
  await expect(canvas).toHaveAttribute("data-lanterns", "0");

  // The daily chest stays locked until all four pillars are won today.
  const chest = page.getByRole("dialog", { name: "Daily Chest" });
  await expect(page.getByTestId("focus-prompt")).toContainText("Daily Chest", { timeout: 10_000 });
  await page.keyboard.press("e");
  await expect(chest).toContainText("Locked");
  await page.keyboard.press("Escape");
  await expect(chest).toBeHidden();

  // The minimap shows you and a quest marker over each building with missions left today.
  await expect(page.getByTestId("minimap")).toBeVisible();
  await expect(page.getByTestId("minimap-you")).toBeVisible();
  for (const pillar of ["mental", "physical", "spiritual", "financial"]) {
    if (!wonToday.has(pillar)) await expect(page.getByTestId(`minimap-${pillar}`)).toHaveAttribute("data-marker", /^quest(-boss)?$/);
  }

  await page.keyboard.press("q");
  const board = page.getByRole("dialog", { name: "The Daily Four Wins" });
  let ticked = 0;
  for (const pillar of ["mental", "physical", "spiritual", "financial"]) {
    if (wonToday.has(pillar)) continue;
    const quest = s0.today.quests.find((q: { pillar: string; status: string; autoOnly: boolean }) => q.pillar === pillar && q.status === "open" && !q.autoOnly);
    await board.getByRole("button", { name: `Complete ${quest.title}`, exact: true }).click();
    await expect(board.getByRole("button", { name: `Undo ${quest.title}`, exact: true })).toBeVisible();
    // Missions ticked back to back build a combo (shown only; nothing extra is awarded).
    if (++ticked === 2 && wonToday.size + ticked < 4) await expect(page.getByTestId("combo")).toContainText("COMBO x2");
  }

  // The celebration only appears once the fourth pillar is won.
  await expect(page.getByTestId("celebration")).toContainText("FOUR WINS!");
  await expect(page.getByTestId("celebration")).toContainText("Day 1 complete");
  await page.keyboard.press("Escape");
  await expect(canvas).toHaveAttribute("data-decorations", "4");
  await expect(canvas).toHaveAttribute("data-lanterns", "1");
  for (const pillar of ["mental", "physical", "spiritual", "financial"]) await expect(page.getByTestId(`minimap-${pillar}`)).toHaveAttribute("data-marker", "quest-done");

  // Growth is stored, not cosmetic: it survives a reload.
  await page.reload();
  await enterWorld(page);
  await expect(page.locator(`[data-testid="game-canvas"][data-ready="true"] canvas`)).toBeVisible({ timeout: 30_000 });
  await expect(canvas).toHaveAttribute("data-lanterns", "1");
  const s1 = await state(page);
  expect(s1.campaign.progress).toMatchObject({ fourWinsDays: 1, tier: 1 });

  // With four wins recorded, the chest opens (once a day); it celebrates but awards nothing.
  await expect(page.getByTestId("focus-prompt")).toContainText("Daily Chest", { timeout: 10_000 });
  await page.keyboard.press("e");
  await expect(chest).toContainText("The chest swings open!");
  await page.keyboard.press("Escape");
  await expect(chest).toBeHidden();
  await page.keyboard.press("e");
  await expect(chest).toContainText("Already opened today.");
  await page.keyboard.press("Escape");
  expect((await state(page)).stats.overall.totalXp).toBe(s1.stats.overall.totalXp);

  // The journey timeline records the day and its visual upgrades.
  await page.getByTestId("hud-campaign").click();
  const journey = page.getByRole("dialog", { name: "75-Day Journey" });
  await expect(journey.getByTestId("journey-day-number")).toHaveText("Day 1 of 75");
  await expect(journey.getByTestId("journey-fourwins")).toContainText("1 Four Wins day");
  // Story chapter and each room's next upgrade, counted from days won.
  await expect(journey.getByTestId("journey-chapters").locator("[aria-current=step]")).toContainText("Awakening");
  await expect(journey.getByTestId("journey-room-mental")).toContainText("next Reading Lamp in 2 days");
  await expect(journey.getByTestId("journey-day-1")).toHaveAccessibleName("Day 1, Four Wins");
  await expect(journey.getByTestId("journey-changes")).toContainText("Victory lantern #1 lit in the plaza");
  await expect(journey.getByTestId("journey-changes")).toContainText("You evolved into Initiate");
  await journey.getByRole("tab", { name: "Before & after" }).click();
  await expect(journey.getByTestId("before-after")).toBeVisible();
});

test("Four Wins AI: talk to the NPC, chat, approve a mission, manage memory, check location", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"], { origin: "http://localhost:3100" });
  await context.setGeolocation({ latitude: -12.463441, longitude: 130.845642, accuracy: 25 });
  await login(page);

  // Seed a past exchange in which the AI suggested a mission (as the server would store it).
  const db = postgres(process.env.E2E_DATABASE_URL ?? `postgres://${process.env.USER}@localhost:5432/fourwins_e2e`, { max: 1 });
  const [player] = await db`select player_id as id from auth_credentials where username = 'sabin'`;
  const [msg] = await db`insert into ai_messages (player_id, role, content) values (${player.id}, 'assistant', 'Earlier: here is a mission idea.') returning id`;
  await db`insert into ai_proposals (player_id, message_id, kind, payload) values (${player.id}, ${msg.id}, 'mission', ${db.json({ pillar: "spiritual", title: "Ten minutes of quiet breathing", xp: 20, reason: "A calm reset." })})`;
  await db.end();

  // Walk up to the robot and press E.
  await page.request.post("/api/player/position", {
    headers: { origin: new URL(page.url()).origin },
    data: { scene: "village", x: 440, y: 270, facing: "up" },
  });
  await page.reload();
  await enterWorld(page);
  await expect(page.locator(`[data-testid="game-canvas"][data-ready="true"] canvas`)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("focus-prompt")).toContainText("Four Wins AI", { timeout: 10_000 });
  await page.keyboard.press("e");
  const panel = page.getByRole("dialog", { name: "Four Wins AI" });
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("ai-reply")).toContainText("Earlier: here is a mission idea.");

  // Sending a message: the request carries only the message (no location unless ticked).
  let sentBody: { message: string; location?: unknown } | null = null;
  await page.route("**/api/ai/chat", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    sentBody = route.request().postDataJSON();
    await new Promise((r) => setTimeout(r, 1500));
    await route.fulfill({
      json: {
        ok: true,
        messages: [
          { id: crypto.randomUUID(), role: "user", content: sentBody!.message, createdAt: new Date().toISOString() },
          { id: crypto.randomUUID(), role: "assistant", content: "MENTAL: finish your reading quest first.", createdAt: new Date().toISOString() },
        ],
        proposals: [],
        status: { configured: true, provider: "anthropic", model: "test", memoryEnabled: true, remainingToday: 149 },
      },
    });
  });
  await panel.getByRole("button", { name: "What should I focus on today?" }).click();
  await expect(panel.getByTestId("ai-thinking")).toBeVisible();
  await expect(panel.getByTestId("ai-reply").last()).toContainText("finish your reading quest first");
  expect(sentBody).toEqual({ message: "What should I focus on today?", location: null });

  // Approve the suggested mission — only then does it reach the quest board.
  const before = await state(page);
  expect(before.today.quests.some((q: { title: string }) => q.title === "Ten minutes of quiet breathing")).toBe(false);
  const card = panel.getByTestId("ai-mission-proposal");
  await expect(card).toContainText("Ten minutes of quiet breathing");
  await card.getByRole("button", { name: "Add to today" }).click();
  await expect(card).toContainText("Added to your quests");
  const after = await state(page);
  expect(after.today.quests.find((q: { title: string }) => q.title === "Ten minutes of quiet breathing")).toMatchObject({ status: "open", xp: 20 });

  // Memory: add, correct, survive a reload, delete.
  await panel.getByRole("tab", { name: /Memory/ }).click();
  await panel.getByLabel("What should Four Wins AI remember?").fill("I prefer morning workouts");
  await panel.getByRole("button", { name: "Save memory" }).click();
  await expect(panel.getByTestId("ai-memory-list")).toContainText("I prefer morning workouts");
  await panel.getByRole("button", { name: "Edit" }).click();
  await panel.getByLabel("Edit memory").fill("I prefer workouts before 8am");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByTestId("ai-memory-list")).toContainText("before 8am");

  await page.unroute("**/api/ai/chat");
  await page.reload();
  await enterWorld(page);
  await expect(page.locator(`[data-testid="game-canvas"][data-ready="true"] canvas`)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Four Wins AI", exact: true }).click();
  await panel.getByRole("tab", { name: /Memory/ }).click();
  await expect(panel.getByTestId("ai-memory-list")).toContainText("I prefer workouts before 8am");
  await expect(panel.getByTestId("ai-memory-list").getByText("approved from chat")).toHaveCount(0);

  // Location: off by default, explicit opt-in, shown to the player only.
  await panel.getByRole("tab", { name: "Location" }).click();
  await expect(panel.getByTestId("location-check")).toHaveCount(0);
  await panel.getByTestId("location-toggle").click();
  await panel.getByTestId("location-check").click();
  await expect(panel.getByTestId("location-result")).toContainText("-12.4634, 130.8456");
  const settings = (await state(page)).player.settings;
  expect(settings.locationAwareness).toBe(true);
  expect(JSON.stringify(settings)).not.toContain("130.84");
  await panel.getByTestId("location-toggle").click();
  await expect(panel.getByTestId("location-check")).toHaveCount(0);
});

test("one-page HUD: attributes, hotbar and a wellbeing check-in that persists", async ({ page }) => {
  await login(page);
  const s = await state(page);
  const bar = page.getByTestId("character-bar");
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("button", { name: `Intelligence ${s.stats.missionsDone.mental}`, exact: true })).toBeVisible();
  await expect(bar.getByRole("button", { name: `Strength ${s.stats.missionsDone.physical}`, exact: true })).toBeVisible();
  await expect(page.getByTestId("hotbar").getByRole("button", { name: /Backpack/ })).toBeVisible();

  // The AI chat opens as a window beside the player and starts with today's brief.
  await page.getByRole("button", { name: "Four Wins AI", exact: true }).click();
  const chat = page.getByRole("dialog", { name: "Four Wins AI" });
  await expect(chat.getByTestId("ai-brief")).toContainText(`Day ${s.campaign.dayNumber} of your 75-day journey`);
  await chat.getByRole("button", { name: "Close", exact: true }).click();

  const card = page.getByTestId("wellbeing");
  await expect(card.getByTestId("wellbeing-sleepMinutes")).toHaveText("—");
  await card.getByRole("button", { name: /Check in/ }).click();
  await card.getByLabel("🌙 Sleep (hours)").fill("7.5");
  await card.getByRole("radiogroup", { name: "⚡ Energy" }).getByRole("radio", { name: "4" }).click();
  await card.getByRole("radiogroup", { name: "🙂 Mood" }).getByRole("radio", { name: "🙂" }).click();
  await card.getByRole("button", { name: "Save check-in" }).click();
  await expect(card.getByTestId("wellbeing-sleepMinutes")).toHaveText("7.5h");
  await expect(card.getByTestId("wellbeing-energy")).toHaveText("4/5");
  await expect(card.getByTestId("wellbeing-mood")).toHaveText("4/5");

  await page.reload();
  await enterWorld(page);
  await expect(page.locator(`[data-testid="game-canvas"][data-ready="true"] canvas`)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("wellbeing").getByTestId("wellbeing-sleepMinutes")).toHaveText("7.5h");
  const after = await state(page);
  expect(after.stats.overall.totalXp).toBe(s.stats.overall.totalXp);
});

test("pillar mentors: pick Coach Rafa, see his intro, and the message goes to him", async ({ page }) => {
  await login(page);
  let sent: { message: string; mentor?: string } | null = null;
  await page.route("**/api/ai/chat", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    sent = route.request().postDataJSON();
    await route.fulfill({
      json: {
        ok: true,
        messages: [
          { id: crypto.randomUUID(), role: "user", content: sent!.message, createdAt: new Date().toISOString() },
          { id: crypto.randomUUID(), role: "assistant", content: "PHYSICAL: one 20-minute walk today.", createdAt: new Date().toISOString() },
        ],
        proposals: [],
        status: { configured: true, provider: "anthropic", model: "test", memoryEnabled: true, remainingToday: 149 },
      },
    });
  });
  await page.getByRole("button", { name: "Four Wins AI", exact: true }).click();
  const chat = page.getByRole("dialog", { name: "Four Wins AI" });
  await chat.getByTestId("mentor-picker").getByRole("button", { name: /Rafa/ }).click();
  const rafa = page.getByRole("dialog", { name: "Coach Rafa" });
  await expect(rafa.getByTestId("mentor-intro")).toContainText("Physical growth");
  await rafa.getByRole("button", { name: "Give me a 20-minute home workout." }).click();
  await expect(rafa.getByTestId("ai-reply")).toContainText("20-minute walk");
  expect(sent).toMatchObject({ mentor: "rafa", message: "Give me a 20-minute home workout." });
});

test("weekly review: counts the week from recorded progress and points at the next step", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Weekly review" }).click();
  await expect(page.getByTestId("weekly-headline")).toBeVisible();
  await expect(page.getByRole("list", { name: "Days this week" }).getByRole("listitem")).toHaveCount(7);
  await expect(page.getByTestId("weekly-notes")).not.toBeEmpty();
  await expect(page.getByTestId("weekly-focus")).toContainText("A small win there is a good place to start");
  await page.getByRole("button", { name: "Open today's quests" }).click();
  await expect(page.getByTestId("weekly-headline")).toBeHidden();
  await expect(page.getByRole("dialog").first()).toBeVisible();
});

test("study: write a linked note, turn it into flashcards, take the quiz and log it", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Notes & quiz" }).click();
  await page.getByRole("button", { name: "+ New note" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Money basics");
  await page.getByRole("textbox", { name: /^Note Link notes/ }).fill("APR :: Annual percentage rate\nSee [[Habits]] too");
  await page.getByLabel("Tags (comma separated)").fill("Finance, #money");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Money basics");
  await expect(page.getByTestId("note-text")).toContainText("See Habits too");
  await expect(page.getByTestId("note-cards")).toContainText("This note has 1 flashcard");
  await page.getByRole("button", { name: "Add 1 to my quiz" }).click();
  await expect(page.getByTestId("note-cards")).toContainText("1 already added");

  await page.getByRole("button", { name: "← All notes" }).click();
  await page.getByLabel("Search notes").fill("percentage");
  await expect(page.getByTestId("note-list").getByRole("listitem")).toHaveCount(1);
  await page.getByLabel("Search notes").fill("nothing like this");
  await expect(page.getByTestId("note-list")).toHaveCount(0);

  await page.getByRole("tab", { name: /Quiz/ }).click();
  await expect(page.getByTestId("quiz-due-today")).toHaveText("1");
  await page.getByTestId("quiz-start").click();
  await expect(page.getByTestId("quiz-front")).toHaveText("APR");
  await page.getByRole("button", { name: "Show answer" }).click();
  await expect(page.getByTestId("quiz-back")).toHaveText("Annual percentage rate");
  await page.getByRole("button", { name: "I knew it" }).click();
  await expect(page.getByTestId("quiz-done")).toContainText("1/1 correct");
  await page.getByRole("button", { name: "Log this as learning" }).click();
  await expect(page.getByRole("button", { name: /Logged as learning/ })).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByTestId("quiz-due-today")).toHaveText("0");
  await expect(page.getByTestId("quiz-start")).toBeDisabled();

  // It all persists on the server.
  const res = await page.request.get("/api/notes");
  const data = await res.json();
  expect(data.notes[0]).toMatchObject({ title: "Money basics", tags: ["finance", "money"] });
  expect(data.cards[0]).toMatchObject({ front: "APR", box: 1 });
});

test("the four pillar buildings open as interiors you can walk around in", async ({ page }) => {
  await login(page);
  const origin = new URL(page.url()).origin;
  const buildings = [
    { name: "Mind Temple", scene: "temple", x: 208, y: 234 },
    { name: "Strength Arena", scene: "arena", x: 816, y: 234 },
    { name: "Spirit Sanctuary", scene: "sanctuary", x: 208, y: 554 },
    { name: "Wealth Kingdom Bank", scene: "bank", x: 800, y: 554 },
  ];
  for (const b of buildings) {
    // Stand just below the door, in the village.
    await page.request.post("/api/player/position", { headers: { origin }, data: { scene: "village", x: b.x, y: b.y + 8, facing: "up" } });
    await page.reload();
    await enterWorld(page);
    await expect(page.getByTestId("focus-prompt")).toContainText(b.name, { timeout: 10_000 });
    await page.keyboard.press("e");
    await expect(page.getByTestId("focus-prompt").filter({ hasText: b.name })).toHaveCount(0, { timeout: 5000 });
    // Walking inside saves the position in the new scene.
    await page.keyboard.down("ArrowUp");
    let scene = "village";
    for (let i = 0; i < 30 && scene !== b.scene; i++) {
      await page.waitForTimeout(1000);
      scene = (await state(page)).player.position.scene;
    }
    await page.keyboard.up("ArrowUp");
    expect(scene, b.name).toBe(b.scene);
  }
});

test("room stations: the shrine's prayer timer and sacred reading, and the research desk, complete real missions", async ({ page }) => {
  await login(page);
  const origin = new URL(page.url()).origin;
  const before = await state(page);
  const meditate = before.today.quests.find((q: { title: string }) => q.title === "Meditate for 10 minutes");
  // Earlier tests may have won it already; start from an open mission.
  if (meditate.status === "done") await page.request.post("/api/quests/undo", { headers: { origin }, data: { dailyQuestId: meditate.id } });
  // A prayer session that has already run its course (the timer lives in this browser only).
  await page.evaluate((id) => localStorage.setItem("fw-station-session", JSON.stringify({ pillar: "spiritual", questId: id, minutes: 5, endsAt: Date.now() - 1000 })), meditate.id);

  // Stand at the shrine in the Spirit Sanctuary and use it.
  await page.request.post("/api/player/position", { headers: { origin }, data: { scene: "sanctuary", x: 189, y: 120, facing: "up" } });
  await page.reload();
  await enterWorld(page);
  await expect(page.getByTestId("focus-prompt")).toContainText("Shrine", { timeout: 10_000 });
  await page.keyboard.press("e");
  await expect(page.getByRole("heading", { name: "Shrine" })).toBeVisible();
  await expect(page.getByTestId("station-timer")).toContainText("Session complete");
  await page.getByTestId("station-mark-done").click();
  await expect(page.getByTestId("station-setup")).toBeVisible();
  expect((await state(page)).today.quests.find((q: { id: string }) => q.id === meditate.id).status).toBe("done");

  // Sacred reading is saved as today's reflection, which completes "Evening reflection".
  await page.getByRole("tab", { name: "Reading" }).click();
  const reading = page.getByTestId("sacred-reading");
  await reading.getByLabel("Chapter").fill("2");
  await reading.getByLabel("Verse").fill("47");
  await reading.getByLabel("What does it say to me today?").fill("Do the work and let go of the result.");
  await reading.getByRole("button", { name: /Save reading/ }).click();
  await expect(reading.getByLabel("Verse")).toHaveValue("48");
  const after = await state(page);
  expect(after.today.journal.map((j: { body: string }) => j.body)).toContain("Bhagavad Gita 2.47: Do the work and let go of the result.");
  expect(after.today.quests.find((q: { title: string }) => q.title === "Evening reflection").status).toBe("done");
  await page.keyboard.press("Escape");

  // The research desk in the Mind Temple opens a focus session for a Mental mission.
  await page.request.post("/api/player/position", { headers: { origin }, data: { scene: "temple", x: 173, y: 178, facing: "up" } });
  await page.reload();
  await enterWorld(page);
  await expect(page.getByTestId("focus-prompt")).toContainText("Research Desk", { timeout: 10_000 });
  await page.keyboard.press("e");
  await expect(page.getByRole("heading", { name: "Research Desk" })).toBeVisible();
  await page.getByTestId("station-start").click();
  await expect(page.getByTestId("station-timer")).toContainText(/Focus · 50 min/);
  await page.getByTestId("station-stop").click();
  await expect(page.getByTestId("station-setup")).toBeVisible();
  await page.keyboard.press("Escape");

  // A room upgrade that isn't built yet stands as a ghost and says how many days are left.
  await page.request.post("/api/player/position", { headers: { origin }, data: { scene: "temple", x: 198, y: 154, facing: "up" } });
  await page.reload();
  await enterWorld(page);
  await expect(page.getByTestId("focus-prompt")).toContainText("Coding Station", { timeout: 10_000 });
  await page.keyboard.press("e");
  await expect(page.getByText(/Win Mental on \d+ more days? \(14 in all\) and the Coding Station appears here/)).toBeVisible();
});

test("real reward: name a prize, see the ladder, and the run is counted from recorded days", async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await phone.newPage();
  await login(page, "today");
  await expect(page.getByTestId("reward-card")).toHaveAttribute("data-state", "empty");
  await page.getByTestId("reward-set").click();
  await page.getByTestId("reward-title-input").fill("Laptop");
  await expect(page.getByTestId("reward-label-3")).toHaveAttribute("placeholder", "Laptop");
  await page.getByTestId("reward-save").click();
  const card = page.getByTestId("reward-card");
  await expect(card).toHaveAttribute("data-state", "active");
  await expect(page.getByTestId("reward-title")).toHaveText("Laptop");
  await expect(card.getByRole("list", { name: "Reward ladder" }).getByRole("listitem")).toHaveCount(4);
  await expect(page.getByTestId("reward-step-21")).toContainText("Laptop");
  // The run comes from the server's recorded days, never from the page.
  const s = await state(page);
  expect(s.reward.title).toBe("Laptop");
  await expect(page.getByTestId("reward-run")).toHaveAttribute("data-run", String(s.reward.streak.current));
  // Treats are locked until the run reaches them, and nothing awards XP.
  await expect(page.getByTestId("reward-step-3")).toHaveAttribute("data-status", s.reward.streak.best >= 3 ? "earned" : "locked");
  // Edit the name and remove the reward again.
  await page.getByTestId("reward-edit").click();
  await page.getByTestId("reward-title-input").fill("New laptop");
  await page.getByTestId("reward-save").click();
  await expect(page.getByTestId("reward-title")).toHaveText("New laptop");
  await page.getByTestId("reward-edit").click();
  await page.getByTestId("reward-remove").click();
  await page.getByTestId("reward-remove-confirm").click();
  await expect(page.getByTestId("reward-card")).toHaveAttribute("data-state", "empty");
  expect((await state(page)).reward).toBeNull();
});

test("prediction: fill in and import phone data, and the card follows the records", async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await phone.newPage();
  await login(page, "today");
  const before = await state(page);
  const today = before.now.date as string;
  const filled = before.forecast.phoneDays as number;
  const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  await expect(page.getByTestId("forecast-card")).toBeVisible();
  await page.getByTestId("phone-open").click();
  // By hand: a bad value can't be saved, a good one can.
  await page.getByTestId(`phone-steps-${day(1)}`).fill("6500");
  await page.getByTestId(`phone-screenMinutes-${day(1)}`).fill("lots");
  await expect(page.getByTestId("phone-save")).toBeDisabled();
  await page.getByTestId(`phone-screenMinutes-${day(1)}`).fill("4h 10m");
  await page.getByTestId("phone-save").click();
  await expect(page.getByTestId("phone-save")).toHaveText("Nothing changed yet");
  await expect(page.getByTestId(`phone-screenMinutes-${day(1)}`)).toHaveValue("4h 10m");
  expect((await state(page)).forecast.phoneDays).toBe(filled + 1);
  // From a file: what was found is shown first, then saved.
  const csv = ["Date,Step count", ...Array.from({ length: 20 }, (_, i) => `${day(i + 1)},${4000 + i * 100}`)].join("\n");
  await page.getByTestId("phone-file").setInputFiles({ name: "daily.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByTestId("phone-found")).toContainText("Found 20 days");
  expect((await state(page)).forecast.phoneDays).toBe(filled + 1);
  await page.getByTestId("phone-import-save").click();
  await expect(page.getByTestId(`phone-steps-${day(1)}`)).toHaveValue("4000");
  await expect(page.getByTestId(`phone-screenMinutes-${day(1)}`)).toHaveValue("4h 10m");
  expect((await state(page)).forecast.phoneDays).toBe(filled + 20);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("forecast-phone-days")).toBeHidden();
  await page.getByTestId("forecast-more").click();
  await expect(page.getByTestId("forecast-details")).toContainText("(20 days)");
  await phone.close();
});

test("logout ends the session on the server", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL(/\/login$/);
  expect((await page.request.get("/api/state")).status()).toBe(401);
});
