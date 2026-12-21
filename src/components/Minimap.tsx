"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useGameState } from "@/client/store";
import { play } from "@/game/audio";
import { T, TILE } from "@/game/art/tiles";
import { bridge } from "@/game/bridge";
import { PILLAR_BUILDING } from "@/game/world/growth";
import { BOSS_OFFSET, SPOTS, buildVillage } from "@/game/world/village";
import { questMarker } from "@/lib/shared/markers";
import { PILLARS, PILLAR_META } from "@/lib/shared/pillars";
import { PixelIcon } from "@/components/PixelIcon";

/** Minimap pixels per village tile. */
const PX = 3;
const KEY = "fw-minimap";

const TILE_COLOR: Record<number, string> = {
  [T.GRASS]: "#4c8b45",
  [T.GRASS_TUFT]: "#4c8b45",
  [T.GRASS_FLOWERS]: "#4f8f47",
  [T.GRASS_FLOWERS_B]: "#4f8f47",
  [T.GRASS_DARK]: "#3f7439",
  [T.MEADOW]: "#5d9e50",
  [T.PATH]: "#c98a5a",
  [T.PATH_PEBBLE]: "#c98a5a",
  [T.STONE]: "#d9cba4",
  [T.STONE_ALT]: "#d9cba4",
  [T.GOLD_STONE]: "#e3c77a",
  [T.WATER_A]: "#3f7fc4",
  [T.WATER_B]: "#3f7fc4",
  [T.SHORE_A]: "#5a9ad6",
  [T.SHORE_B]: "#5a9ad6",
  [T.GRAVEL]: "#cfc5a8",
  [T.GRAVEL_RAKED]: "#cfc5a8",
  [T.WOOD]: "#8a5a36",
  [T.WOOD_ALT]: "#8a5a36",
  [T.BRIDGE]: "#8a5a36",
  [T.WALL]: "#6b6b7a",
  [T.WALL_BASE]: "#55556a",
  [T.CLAY]: "#b86a45",
  [T.TATAMI]: "#c9b77a",
};

function loadShown() {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

/**
 * A corner map of the village, like the ones in adventure games: you, the
 * buildings with today's quest markers, and this week's boss. Click it for the
 * whole-village view; M hides or shows it.
 */
export function Minimap() {
  const s = useGameState();
  const layout = useMemo(() => buildVillage(), []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [shown, setShown] = useState(loadShown);
  const [where, setWhere] = useState<{ x: number; y: number } | null>(() =>
    s.player.position?.scene === "village" && s.player.position.x != null && s.player.position.y != null ? { x: s.player.position.x, y: s.player.position.y } : null,
  );
  const cols = layout.ground[0].length;
  const rows = layout.ground.length;
  const scale = PX / TILE;

  useEffect(() => bridge.on("where", (w) => w.scene === "village" && setWhere({ x: w.x, y: w.y })), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "m" && e.key !== "M") return;
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? "")) return;
      setShown((v) => {
        try {
          localStorage.setItem(KEY, v ? "off" : "on");
        } catch {
          /* per-device convenience only */
        }
        return !v;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !shown) return;
    layout.ground.forEach((row, y) =>
      row.forEach((t, x) => {
        ctx.fillStyle = TILE_COLOR[t] ?? "#4c8b45";
        ctx.fillRect(x * PX, y * PX, PX, PX);
      }),
    );
    for (const b of layout.buildings) {
      const [tx, ty, tw, th] = b.tiles;
      const pillar = PILLARS.find((p) => PILLAR_BUILDING[p] === b.id);
      ctx.fillStyle = "#1b1424";
      ctx.fillRect(tx * PX - 1, ty * PX - 1, tw * PX + 2, th * PX + 2);
      ctx.fillStyle = pillar ? PILLAR_META[pillar].color : b.id === "home" ? "#f2c14e" : "#8a7a6a";
      ctx.fillRect(tx * PX, ty * PX, tw * PX, th * PX);
    }
  }, [layout, shown]);

  if (!shown) return null;
  const boss = s.boss;
  const bossSpot = !boss.beaten ? SPOTS[PILLAR_BUILDING[boss.pillar]] : null;
  return (
    <button
      type="button"
      className="minimap px-panel relative hidden !p-1 sm:block"
      onClick={() => (play("click"), bridge.emit("zoom", "map"))}
      aria-label="Village map: show the whole village (M hides the map)"
      title="Click for the whole village · M hides the map"
      data-testid="minimap"
    >
      <div className="relative overflow-hidden rounded-sm" style={{ width: cols * PX, height: rows * PX }}>
        <canvas ref={canvas} width={cols * PX} height={rows * PX} className="block [image-rendering:pixelated]" aria-hidden />
        {PILLARS.map((p) => {
          const kind = questMarker(s, p);
          const b = layout.buildings.find((x) => x.id === PILLAR_BUILDING[p]);
          if (!kind || !b) return null;
          const [tx, ty, tw] = b.tiles;
          return (
            <span key={p} className={`absolute -translate-x-1/2 -translate-y-full ${kind === "quest-done" ? "" : "minimap-bob"}`} style={{ left: (tx + tw / 2) * PX, top: ty * PX + 2 }} data-testid={`minimap-${p}`} data-marker={kind}>
              <PixelIcon name={kind} size={12} />
            </span>
          );
        })}
        {bossSpot && (
          <span className="absolute -translate-x-1/2 -translate-y-full" style={{ left: (bossSpot.x + BOSS_OFFSET[boss.pillar].x) * scale, top: (bossSpot.y + BOSS_OFFSET[boss.pillar].y) * scale }} data-testid="minimap-boss">
            <PixelIcon name={`boss-${boss.pillar}`} size={14} label={boss.name} />
          </span>
        )}
        {where && (
          <span className="minimap-you absolute block h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-navy-950 bg-cream" style={{ left: where.x * scale, top: where.y * scale }} data-testid="minimap-you" />
        )}
      </div>
      <span className="font-pixel pointer-events-none absolute bottom-1.5 left-2 text-[10px] leading-none text-cream/80 drop-shadow-[0_1px_0_#04061a]">MAP · M</span>
    </button>
  );
}
