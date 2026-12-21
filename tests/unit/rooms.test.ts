import { describe, expect, it } from "vitest";
import { STAGE_THRESHOLDS } from "@/lib/shared/campaign";
import { PILLARS } from "@/lib/shared/pillars";
import { ROOM_UPGRADES, nextRoomUpgrade, roomUpgradesBuilt, upgradeDays } from "@/lib/shared/rooms";

describe("room upgrades", () => {
  it("gives every pillar room three upgrades at real building stages", () => {
    for (const p of PILLARS) {
      const ups = ROOM_UPGRADES.filter((u) => u.pillar === p);
      expect(ups.map((u) => upgradeDays(u))).toEqual([STAGE_THRESHOLDS[1], STAGE_THRESHOLDS[3], STAGE_THRESHOLDS[4]]);
    }
  });

  it("builds upgrades from days won and says what comes next", () => {
    expect(roomUpgradesBuilt("mental", 0)).toEqual([]);
    expect(nextRoomUpgrade("mental", 0)).toMatchObject({ upgrade: { name: "Reading Lamp" }, daysLeft: 3 });
    expect(roomUpgradesBuilt("mental", 14).map((u) => u.name)).toEqual(["Reading Lamp", "Coding Station"]);
    expect(nextRoomUpgrade("mental", 14)).toMatchObject({ upgrade: { name: "AI Laboratory" }, daysLeft: 16 });
    expect(roomUpgradesBuilt("spiritual", 30)).toHaveLength(3);
    expect(nextRoomUpgrade("spiritual", 30)).toBeNull();
  });
});
