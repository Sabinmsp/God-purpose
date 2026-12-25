import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { proxy } from "@/proxy";

const visit = (path: string) =>
  proxy(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie: "fw_session=x" } })).headers.get("location");

describe("home page", () => {
  afterEach(() => {
    delete process.env.FW_HOME;
  });

  it.each([undefined, "game", "dashboard"])("opens the pixel village by default (FW_HOME=%s)", (home) => {
    if (home) process.env.FW_HOME = home;
    expect(visit("/")).toBeNull();
    expect(visit("/?view=today")).toBeNull(); // the installed app and the reminders
    expect(visit("/os")).toBeNull(); // Rafa's screen is still there
  });

  it("opens Rafa's screen first only with FW_HOME=rafa, and still lets you reach the game", () => {
    process.env.FW_HOME = "rafa";
    expect(visit("/")).toBe("http://localhost:3000/os");
    expect(visit("/?view=today")).toBe("http://localhost:3000/os"); // the installed app and the reminders
    expect(visit("/?game=1")).toBeNull();
    expect(visit("/os")).toBeNull();
  });
});
