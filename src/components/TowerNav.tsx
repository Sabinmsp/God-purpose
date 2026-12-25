"use client";

import { useGameState } from "@/client/store";
import { play } from "@/game/audio";
import { bridge, INTERIOR_SCENES } from "@/game/bridge";
import { ROOM_PILLAR, floorStatus } from "@/game/world/tower";
import { PILLAR_META } from "@/lib/shared/pillars";
import { PixelIcon } from "@/components/PixelIcon";

/** One button per room, with today's mark: one tap walks in. */
export function TowerNav() {
  const s = useGameState();
  return (
    <nav
      className="px-panel pointer-events-auto absolute inset-x-2 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-20 grid grid-cols-5 gap-1.5 !rounded-md p-1.5 sm:inset-x-auto sm:left-1/2 sm:w-[32rem] sm:-translate-x-1/2"
      aria-label="Rooms"
      data-testid="tower-nav"
    >
      {INTERIOR_SCENES.map((room) => {
        const pillar = ROOM_PILLAR[room];
        const { mark } = floorStatus(s, room);
        return (
          <button key={room} className="px-btn secondary relative min-w-0 flex-col !gap-1 !px-0 !py-2 text-[11px]" onClick={() => (play("door"), bridge.emit("go", room))} data-testid={`room-${room}`}>
            <PixelIcon name={pillar ?? "home"} size={22} />
            {pillar ? PILLAR_META[pillar].name : "Home"}
            {mark && (
              <span className="absolute right-0.5 top-0.5" aria-hidden>
                <PixelIcon name={mark} size={14} />
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
