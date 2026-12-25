import { describe, expect, it } from "vitest";
import { parseDay, parseMinutes, parsePhoneData, parseSteps } from "@/lib/shared/phoneImport";

const T = "2026-12-23";
const read = (t: string) => parsePhoneData(t, T);

describe("reading values", () => {
  it("reads dates, day first when written with slashes", () => {
    expect(parseDay("2026-12-21 08:00:00.000")).toBe("2026-12-21");
    expect(parseDay("5/12/2026")).toBe("2026-12-05");
    expect(parseDay("1798156800000")).toBe("2026-12-25");
    for (const bad of ["31/02/2026", "Monday", "", "2026"]) expect(parseDay(bad), bad).toBeNull();
  });
  it("reads times and steps, refusing nonsense", () => {
    expect(["3h 20m", "3:20", "3h20", "200 min"].map((x) => parseMinutes(x, "hours"))).toEqual([200, 200, 200, 200]);
    expect(parseMinutes("3.5", "hours")).toBe(210);
    expect(parseMinutes("25200000", "ms")).toBe(420);
    for (const bad of ["", "lots", "25h", "-3"]) expect(parseMinutes(bad, "hours"), bad).toBeNull();
    expect(parseSteps("12,345")).toBe(12345);
    for (const bad of ["", "-5", "999999", "abc"]) expect(parseSteps(bad), bad).toBeNull();
  });
});

describe("reading a file", () => {
  it("reads a pasted table with all three", () => {
    expect(read("date,steps,screen time,sleep\n21/12/2026,6500,4h 10m,7h\n22/12/2026,,190,6.5").days).toEqual([
      { date: "2026-12-22", screenMinutes: 190, sleepMinutes: 390 },
      { date: "2026-12-21", steps: 6500, screenMinutes: 250, sleepMinutes: 420 },
    ]);
  });
  it("picks the right columns out of a wide export", () => {
    const r = read('Date,Move Minutes count,Calories (kcal),Distance (m),Step goal,Step count\n2026-12-21,40,1800,3200,8000,"4,321"');
    expect(r).toEqual({ days: [{ date: "2026-12-21", steps: 4321 }], skipped: 0, error: null });
  });
  it("skips a title line, uses units from headings and keeps the fullest count for a day", () => {
    const r = read("com.example.steps,1,2\nstep_count;day_time;sleep duration (ms)\n3000;2026-12-20;25200000\n5200;2026-12-20;\n");
    expect(r.days).toEqual([{ date: "2026-12-20", steps: 5200, sleepMinutes: 420 }]);
  });
  it("leaves out future, very old and unreadable rows, and counts them", () => {
    const r = read("date\tsteps\n2026-12-24\t1\n2020-01-01\t1\nTotal\t9\n2026-12-22\tn/a\n2026-12-21\t10");
    expect(r).toMatchObject({ days: [{ date: "2026-12-21", steps: 10 }], skipped: 4 });
  });
  it("explains what is missing", () => {
    expect(read("").error).toMatch(/nothing to read/i);
    expect(read("a,b\n1,2").error).toMatch(/needs "date"/);
    expect(read("date,steps\nx,y").error).toMatch(/no row/);
  });
});
