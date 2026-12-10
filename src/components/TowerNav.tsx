"use client";

import { useEffect, useRef, useState } from "react";
import { useGameState } from "@/client/store";
import { useScene } from "@/client/scene";
import { play } from "@/game/audio";
import { bridge, INTERIOR_SCENES, type InteriorScene } from "@/game/bridge";
import { ROOM_PILLAR, TOWER_FLOORS, TOWER_NAMES, floorStatus, type TowerFloor } from "@/game/world/tower";
import { PILLAR_META } from "@/lib/shared/pillars";
import { PixelIcon, type PixelIconName } from "@/components/PixelIcon";

const SHORT: Record<TowerFloor, string> = { home: "Home", temple: "Mind", arena: "Body", sanctuary: "Spirit", bank: "Bank", village: "Village" };
const ICON: Record<TowerFloor, PixelIconName> = { home: "profile", temple: "mental", arena: "physical", sanctuary: "spiritual", bank: "financial", village: "journey" };
const color = (f: TowerFloor) => (f === "village" ? "#f2c14e" : f === "home" ? "#ffd166" : PILLAR_META[ROOM_PILLAR[f]!].color);

/**
 * The tower's lift buttons: one per floor, with today's marker. Tapping a
 * floor rides there; tapping the floor you're on walks in.
 */
export function TowerNav() {
  const s = useGameState();
  const [focus, setFocus] = useState<TowerFloor>("home");
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => bridge.on("rooms-focus", setFocus), []);
  // Keep the current floor's button in view as you swipe through the tower.
  useEffect(() => {
    row.current?.querySelector(`[data-floor="${focus}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [focus]);

  const press = (f: TowerFloor) => {
    if (f === focus) {
      play("door");
      bridge.emit("go", f);
    } else {
      play("click");
      bridge.emit("rooms-goto", f);
    }
  };
  return (
    <nav
      className="pointer-events-auto absolute inset-x-3 bottom-[calc(4.6rem+env(safe-area-inset-bottom))] z-20 sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-36 sm:w-max sm:max-w-[calc(100%-1.5rem)] sm:-translate-x-1/2"
      aria-label="Tower floors"
      data-testid="tower-nav"
    >
      <div ref={row} className="px-panel flex gap-1.5 overflow-x-auto !rounded-md p-1.5 [scrollbar-width:none]">
        {TOWER_FLOORS.map((f) => {
          const on = f === focus;
          const { mark } = floorStatus(s, f);
          return (
            <button
              key={f}
              type="button"
              data-floor={f}
              data-testid={`floor-${f}`}
              aria-current={on ? "location" : undefined}
              aria-label={on ? `Enter ${f === "village" ? "the village" : TOWER_NAMES[f]}` : `Ride to ${f === "village" ? "the lobby" : TOWER_NAMES[f]}`}
              onClick={() => press(f)}
              className={`relative flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-semibold transition-colors ${on ? "bg-navy-950 text-cream" : "border-transparent text-cream-dim hover:text-cream"}`}
              style={on ? { borderColor: color(f), boxShadow: `0 0 10px ${color(f)}66` } : undefined}
            >
              <PixelIcon name={ICON[f]} size={16} />
              <span>{on ? (f === "village" ? "Go out ▶" : `Enter ${SHORT[f]} ▶`) : SHORT[f]}</span>
              {mark && (
                <span className="absolute -right-1 -top-1.5" aria-hidden>
                  <PixelIcon name={mark} size={12} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** Inside a room: hop to the next or previous room, or back up to the tower, without walking out. */
export function RoomSwitcher({ scene }: { scene: ReturnType<typeof useScene> }) {
  if (!scene || !(INTERIOR_SCENES as readonly string[]).includes(scene)) return null;
  const here = scene as InteriorScene;
  const i = INTERIOR_SCENES.indexOf(here);
  const prev = INTERIOR_SCENES[(i + INTERIOR_SCENES.length - 1) % INTERIOR_SCENES.length];
  const next = INTERIOR_SCENES[(i + 1) % INTERIOR_SCENES.length];
  const go = (to: InteriorScene | "rooms") => (play("door"), bridge.emit("go", to));
  const btn = "px-btn secondary !h-9 !min-w-9 !px-2 !py-0 text-sm leading-none";
  return (
    <div
      className="pointer-events-auto absolute left-2 top-[calc(10.75rem+env(safe-area-inset-top))] z-20 flex items-center gap-1 sm:left-1/2 sm:top-36 sm:-translate-x-1/2"
      role="group"
      aria-label="Rooms"
      data-testid="room-switcher"
    >
      <button className={btn} onClick={() => go(prev)} aria-label={`Previous room: ${TOWER_NAMES[prev]}`} title={TOWER_NAMES[prev]} data-testid="room-prev">
        ◀
      </button>
      <button className="px-panel flex h-9 items-center gap-1.5 !rounded-md px-2.5 text-xs font-semibold" onClick={() => go("rooms")} aria-label="Back to the tower: all rooms" title="All rooms" data-testid="room-tower">
        <PixelIcon name={ICON[here]} size={16} />
        <span className="font-pixel text-sm" style={{ color: color(here) }}>
          {TOWER_NAMES[here]}
        </span>
      </button>
      <button className={btn} onClick={() => go(next)} aria-label={`Next room: ${TOWER_NAMES[next]}`} title={TOWER_NAMES[next]} data-testid="room-next">
        ▶
      </button>
    </div>
  );
}
