import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { proxy } from "@/proxy";

const visit = (path: string) =>
  proxy(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie: "fw_session=x" } })).headers.get("location");

describe("home page", () => {
  afterEach(() => {
    delete process.env.FW_HOME;
  });

  it("goes back to the game with FW_HOME=game", () => {
    process.env.FW_HOME = "game";
    expect(visit("/")).toBeNull();
  });

  it.each([undefined, "dashboard"])("opens Rafa's screen by default (FW_HOME=%s), and still lets you reach the game", (home) => {
    if (home) process.env.FW_HOME = home;
    expect(visit("/")).toBe("http://localhost:3000/os");
    expect(visit("/?view=today")).toBe("http://localhost:3000/os"); // the installed app and the reminders
    expect(visit("/?game=1")).toBeNull();
    expect(visit("/os")).toBeNull();
  });
});
