import { describe, expect, it } from "vitest";
import { timerMinutes } from "@/lib/shared/lifeos/score";

const task = (title: string, minutes = 15, autoOnly = false) => ({ title, minutes, autoOnly });

describe("how long the board times a task", () => {
  it("uses the length in your own title", () => {
    expect(timerMinutes(task("Code for 60 minutes"))).toBe(60);
    expect(timerMinutes(task("Meditate for 10 minutes", 25))).toBe(10);
  });
  it("otherwise uses the planned length", () => {
    expect(timerMinutes(task("Complete a gym workout", 45))).toBe(45);
    expect(timerMinutes(task("Study for the exam", 30))).toBe(30);
    expect(timerMinutes(task("Create a great demo", 15))).toBe(15); // "eat" inside a word is not food
  });
  it("never asks for a longer session than the timer accepts", () => expect(timerMinutes(task("Study for 240 minutes"))).toBe(180));
  it("gives food, logging and auto-checked tasks no timer", () => {
    for (const title of ["Meet your nutrition goal", "Record today's expenses", "Log today's spending", "Drink enough water"]) expect(timerMinutes(task(title))).toBe(0);
    expect(timerMinutes(task("Hit your savings target", 15, true))).toBe(0);
  });
});
