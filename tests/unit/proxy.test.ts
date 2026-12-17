import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { proxy } from "@/proxy";

const visit = (path: string) =>
  proxy(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie: "fw_session=x" } })).headers.get("location");

describe("home page", () => {
  afterEach(() => {
    delete process.env.FW_HOME;
  });

  it("stays on the game unless the dashboard is chosen", () => {
    expect(visit("/")).toBeNull();
  });

  it("opens the dashboard when chosen, and still lets you reach the game", () => {
    process.env.FW_HOME = "dashboard";
    expect(visit("/")).toBe("http://localhost:3000/os");
    expect(visit("/?game=1")).toBeNull();
    expect(visit("/os")).toBeNull();
  });
});
