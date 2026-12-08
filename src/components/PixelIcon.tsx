import { OUTLINE as O, PIXEL_ICONS, type Icon, type PixelIconName } from "@/game/art/icons";
import type { Pillar } from "@/lib/shared/pillars";

export { PIXEL_ICONS, type PixelIconName };

/** Pixel-art icons (data in `game/art/icons.ts`) rendered as crisp SVG so they match the game's art at any size. */

/** Horizontal runs of one colour become one rect, so an icon is a few dozen nodes. */
function rects(icon: Icon) {
  const out: { x: number; y: number; w: number; fill: string }[] = [];
  icon.rows.forEach((row, y) => {
    let x = 0;
    while (x < 12) {
      const ch = row[x] ?? ".";
      let w = 1;
      while (x + w < 12 && (row[x + w] ?? ".") === ch) w++;
      const fill = ch === "o" ? O : icon.colors[ch as keyof typeof icon.colors];
      if (ch !== "." && fill) out.push({ x, y, w, fill });
      x += w;
    }
  });
  return out;
}

const CACHE = new Map<string, ReturnType<typeof rects>>();

export function PixelIcon({ name, size = 20, className = "", label }: { name: PixelIconName; size?: number; className?: string; label?: string }) {
  let r = CACHE.get(name);
  if (!r) CACHE.set(name, (r = rects(PIXEL_ICONS[name])));
  return (
    <svg
      viewBox="0 0 12 12"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={`inline-block shrink-0 align-[-0.15em] ${className}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-icon={name}
    >
      {r.map((p, i) => (
        <rect key={i} x={p.x} y={p.y} width={p.w} height={1} fill={p.fill} />
      ))}
    </svg>
  );
}

export const PillarIcon = ({ p, size, className }: { p: Pillar; size?: number; className?: string }) => <PixelIcon name={p} size={size} className={className} />;

/** The emoji each icon replaces, so headers given an emoji still render pixel art. */
export const EMOJI_ICONS: Record<string, PixelIconName> = {
  "🧠": "mental",
  "💪": "physical",
  "🧘": "spiritual",
  "💰": "financial",
  "🔥": "streak",
  "📜": "quests",
  "🗺️": "journey",
  "📊": "weekly",
  "📚": "study",
  "🤖": "ai",
  "🗓️": "goals",
  "🏆": "achievements",
  "⚙️": "settings",
  "👤": "profile",
  "💻": "focus",
  "🪔": "altar",
  "💤": "rest",
};
