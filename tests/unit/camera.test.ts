import { describe, expect, it } from "vitest";
import { chooseZoom, clampUserZoom, fitAllZoom, frame, USER_ZOOM } from "@/game/camera";

const phone = { width: 390, height: 664, top: 168, bottom: 212 };
const desk = { width: 940, height: 800, top: 0, bottom: 0 };
const village = { w: 1024, h: 768 };
const room = { w: 320, h: 232 };

describe("camera", () => {
  it("a phone no longer shrinks the whole village onto one screen", () => {
    expect(fitAllZoom(phone, village)).toBeLessThan(0.4);
    expect(chooseZoom(2, 1, phone, village)).toBe(2);
    // The map button still shows all of it.
    expect(chooseZoom(2, 1, phone, village, true)).toBe(Math.floor(fitAllZoom(phone, village) * 100) / 100);
  });

  it("the player's zoom multiplies the default, within limits", () => {
    expect(chooseZoom(2, 1.25, phone, village)).toBe(2.5);
    expect(chooseZoom(2, USER_ZOOM.min, phone, village)).toBe(1);
    expect(clampUserZoom(99)).toBe(USER_ZOOM.max);
    expect(clampUserZoom(0.01)).toBe(USER_ZOOM.min);
    expect(clampUserZoom(Number.NaN)).toBe(1);
    // Zooming out never goes past "whole world in view".
    expect(chooseZoom(2.5, 0.5, desk, room)).toBeGreaterThanOrEqual(Math.floor(fitAllZoom(desk, room) * 100) / 100);
  });

  it("a room smaller than the screen sits in the middle, not the top-left corner", () => {
    const z = 2.5;
    const f = frame(desk, room, z);
    const shownW = desk.width / z;
    expect(f.bounds.x).toBeCloseTo(-(shownW - room.w) / 2);
    expect(f.bounds.w).toBeCloseTo(shownW);
    // Same gap above and below.
    const shownH = desk.height / z;
    expect(-f.bounds.y).toBeCloseTo(shownH - room.h + f.bounds.y);
    expect(f.followOffsetY).toBe(0);
  });

  it("on a phone a big world can scroll its edges out from under the HUD and controls", () => {
    const z = 2;
    const f = frame(phone, village, z);
    expect(f.bounds.y).toBeCloseTo(-phone.top / z);
    expect(f.bounds.h).toBeCloseTo(village.h + (phone.top + phone.bottom) / z);
    // The player stays in the middle of the band between them.
    expect(f.followOffsetY).toBeCloseTo((phone.top - phone.bottom) / 2 / z);
  });
});
