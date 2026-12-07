import type { Pillar } from "@/lib/shared/pillars";

/**
 * Pixel-art icons, drawn on a 12×12 grid and rendered as crisp SVG so they
 * match the game's art at any size. One letter per pixel; "." is empty and
 * "o" is the shared dark outline.
 */
type Icon = { rows: string[]; colors: Record<string, string> };

const O = "#1b1424";

export const PIXEL_ICONS = {
  mental: {
    rows: [
      "............",
      "...oooooo...",
      "..oaabaaao..",
      ".oaabaabaao.",
      ".oabaaabaao.",
      ".oaababaaao.",
      ".oaabaabbao.",
      ".oabaaabaao.",
      "..oaabaaao..",
      "...oooooo...",
      ".....oco....",
      "......o.....",
    ],
    colors: { a: "#b4a6ff", b: "#7a62e0", c: "#8f7cf0" },
  },
  physical: {
    rows: [
      "............",
      "............",
      "............",
      ".oo......oo.",
      "oaao....oaao",
      "oaaoooooobao",
      "oaabbccbbbao",
      "oaaoooooobao",
      "oaao....oaao",
      ".oo......oo.",
      "............",
      "............",
    ],
    colors: { a: "#e8eef6", b: "#8a98aa", c: "#e0794f" },
  },
  spiritual: {
    rows: [
      "............",
      ".....oo.....",
      "....obbo....",
      "..o.obbo.o..",
      ".obooaaoobo.",
      ".obbaaaabbo.",
      "..obaaaabo..",
      ".ooobbbbooo.",
      "occcccccccco",
      ".oooooooooo.",
      "............",
      "............",
    ],
    colors: { a: "#ffd6e8", b: "#f2a0c8", c: "#5fc4a4" },
  },
  financial: {
    rows: [
      "............",
      "...oooooo...",
      "..oaaaaaao..",
      ".oaabbbbaao.",
      ".oabaaaabao.",
      ".oabacaabao.",
      ".oabaacabao.",
      ".oabaaaabao.",
      ".oaabbbbaao.",
      "..oaaaaaao..",
      "...oooooo...",
      "............",
    ],
    colors: { a: "#ffe27a", b: "#c9942e", c: "#fff6c8" },
  },
  streak: {
    rows: [
      ".....o......",
      "....oao.....",
      "....oaao....",
      "...oaaao.o..",
      "..oaabaaoao.",
      "..oabbbaaao.",
      ".oabbcbbaao.",
      ".oabcccbbao.",
      ".oabcccbbao.",
      "..oabcbbao..",
      "...oooooo...",
      "............",
    ],
    colors: { a: "#e0794f", b: "#f2c14e", c: "#fff1b0" },
  },
  xp: {
    rows: [
      ".....oo.....",
      ".....oao....",
      "....oaao....",
      "oooooabaoooo",
      "oaaaabbbaaao",
      ".oaabbbbaao.",
      "..oabbbbao..",
      "..oaabbaao..",
      ".oaaoooaaao.",
      ".oaoo..ooao.",
      ".oo......oo.",
      "............",
    ],
    colors: { a: "#f2c14e", b: "#fff1b0" },
  },
  quests: {
    rows: [
      "............",
      ".oooooooooo.",
      "oaabbbbbbbbo",
      ".oobccccccbo",
      "...bcdddccbo",
      "...bccccccbo",
      "...bcddddcbo",
      "...bccccccbo",
      "...bcdddccbo",
      ".oobccccccbo",
      "oaabbbbbbbbo",
      ".oooooooooo.",
    ],
    colors: { a: "#c9942e", b: "#8a5a36", c: "#f3e6c0", d: "#8a7a5a" },
  },
  journey: {
    rows: [
      "............",
      "oooooooooooo",
      "oaabbccaabbo",
      "oaabbcdaabbo",
      "oabbccaadbbo",
      "oabdccaabbbo",
      "oabbcdaabbbo",
      "oaabbcaaebbo",
      "oaabbcaabbbo",
      "oaabbcaabbbo",
      "oooooooooooo",
      "............",
    ],
    colors: { a: "#7ad9a0", b: "#5b9ad0", c: "#e8d8a8", d: "#c25a5a", e: "#c25a5a" },
  },
  weekly: {
    rows: [
      "............",
      "........ooo.",
      "........oco.",
      ".....ooooco.",
      ".....obooco.",
      ".ooo.oboocoo",
      ".oao.obo.co.",
      ".oao.obo.co.",
      ".oao.obo.co.",
      "oooooooooooo",
      "oddddddddddo",
      "oooooooooooo",
    ],
    colors: { a: "#8f7cf0", b: "#5fc4a4", c: "#f2c14e", d: "#3a3a46" },
  },
  study: {
    rows: [
      "............",
      "..oooooooo..",
      "..oaaaaaao..",
      "..oooooooo..",
      ".obbbbbbbbo.",
      ".oooooooooo.",
      "..occccccco.",
      "..oooooooo..",
      ".oddddddddo.",
      ".oeeeeeeeeo.",
      ".oooooooooo.",
      "............",
    ],
    colors: { a: "#c25a5a", b: "#5b7bc0", c: "#e0b44e", d: "#5fa47a", e: "#f3e6c0" },
  },
  ai: {
    rows: [
      ".....oo.....",
      ".....oc.....",
      "..oooooooo..",
      ".oaaaaaaaao.",
      ".oabbaabbao.",
      ".oabcaabcao.",
      ".oaaaaaaaao.",
      ".oaadddddao.",
      ".oaaaaaaaao.",
      "..oooooooo..",
      "...oaoaao...",
      "...oooooo...",
    ],
    colors: { a: "#b8c4d2", b: "#1c2a44", c: "#5fd0ff", d: "#8a98aa" },
  },
  goals: {
    rows: [
      "..o.....o...",
      ".oaoooooaoo.",
      ".obbbbbbbbo.",
      ".obbbbbbbbo.",
      ".oooooooooo.",
      ".occcccccco.",
      ".occdcccdco.",
      ".occcccccco.",
      ".ocdcccdcco.",
      ".occcccccco.",
      ".oooooooooo.",
      "............",
    ],
    colors: { a: "#8a98aa", b: "#c25a5a", c: "#f3e6c0", d: "#5b7bc0" },
  },
  achievements: {
    rows: [
      "............",
      ".oooooooooo.",
      "oaobbbbbboao",
      "oaobbbcbboao",
      ".oaobbcbboa.",
      "..oobbbboo..",
      "....obbo....",
      ".....oo.....",
      "....obbo....",
      "...oddddo...",
      "...oooooo...",
      "............",
    ],
    colors: { a: "#c9942e", b: "#f2c14e", c: "#fff1b0", d: "#8a5a36" },
  },
  settings: {
    rows: [
      ".....oo.....",
      "..oo.oao.oo.",
      "..oaoaaaoao.",
      "...oaaaaao..",
      ".ooaaoooaaoo",
      "oaaaaobboaao",
      "oaaaobbboaao",
      ".ooaaoooaaoo",
      "...oaaaaao..",
      "..oaoaaaoao.",
      "..oo.oao.oo.",
      ".....oo.....",
    ],
    colors: { a: "#b8c4d2", b: "#3a3a46" },
  },
  profile: {
    rows: [
      "............",
      "....oooo....",
      "...oaaaao...",
      "...obbbbo...",
      "...obbbbo...",
      "....obbo....",
      "..oooooooo..",
      ".occcccccco.",
      ".occcccccco.",
      ".occcccccco.",
      ".oooooooooo.",
      "............",
    ],
    colors: { a: "#5e3d24", b: "#e0a070", c: "#5b7bc0" },
  },
  focus: {
    rows: [
      "............",
      "oooooooooooo",
      "oaaaaaaaaaao",
      "oabbbabbbbao",
      "oabcccbbbbao",
      "oabbbbbccbao",
      "oabccbbbbbao",
      "oaaaaaaaaaao",
      "oooooooooooo",
      ".....oo.....",
      "...oooooo...",
      "............",
    ],
    colors: { a: "#3a3a46", b: "#1c2a44", c: "#5fd0ff" },
  },
  altar: {
    rows: [
      ".....o......",
      ".....oo.....",
      "....oabo....",
      "....oabo....",
      ".....oo.....",
      "o....oo....o",
      "ooccccccccoo",
      ".occddddcco.",
      "..occcccco..",
      "...oooooo...",
      "............",
      "............",
    ],
    colors: { a: "#f2c14e", b: "#fff1b0", c: "#c9942e", d: "#e0794f" },
  },
  rest: {
    rows: [
      "............",
      "...oooo.....",
      "..oaaaoo....",
      ".oaaao......",
      ".oaao.......",
      ".oaao.......",
      ".oaaao....o.",
      "..oaaaooooo.",
      "...oaaaaao..",
      "....ooooo...",
      "............",
      "............",
    ],
    colors: { a: "#f3e6c0" },
  },
  "boss-mental": {
    rows: [
      "............",
      "...oooo.....",
      "..oaaaaoooo.",
      ".oaaaaaaaaao",
      "oaaboaaboaao",
      "oaabbaabbaao",
      "oaaaaaaaaaao",
      "oaaaoooaaaao",
      ".oaaaaaaaao.",
      "..oaoaaoao..",
      "...o.oo.o...",
      "............",
    ],
    colors: { a: "#9a8fbe", b: "#f2e04e" },
  },
  "boss-physical": {
    rows: [
      "............",
      "...oooooo...",
      "..oaaaaaao..",
      "..oabaabao..",
      "..oaaaaaao..",
      ".ooacccaaoo.",
      "oaoaaaaaaoao",
      "oaoaaaaaaoao",
      ".ooaaaaaaoo.",
      "...oaaoaao..",
      "...oaao.oao.",
      "...ooo..ooo.",
    ],
    colors: { a: "#9a7652", b: "#ff6a3a", c: "#3a2a1a" },
  },
  "boss-spiritual": {
    rows: [
      "............",
      "....oooo....",
      "...oaaaao...",
      "..oaaaaaao..",
      "..oabaabao..",
      "..oaaaaaao..",
      ".oaaaooaaao.",
      ".oaaaaaaaao.",
      ".oaaaaaaaao.",
      ".oaoaaoaoao.",
      ".oo.oo.oo.o.",
      "............",
    ],
    colors: { a: "#4a3f7a", b: "#b4f0ff" },
  },
  "boss-financial": {
    rows: [
      ".o........o.",
      ".oo.oooo.oo.",
      "..oaaaaaao..",
      "..oabaabao..",
      "..oaaaaaao..",
      "..oaacccao..",
      "...oaaaao...",
      "..oaaaaaaooo",
      ".oaoaaaaoddo",
      ".o.oaaaaoddo",
      "...oaooaoooo",
      "...oo..oo...",
    ],
    colors: { a: "#d24a4a", b: "#ffe27a", c: "#3a1a1a", d: "#f2c14e" },
  },
  trophy: {
    rows: [
      "............",
      "..oooooooo..",
      ".oaobbbboao.",
      ".oaobcbboao.",
      "..oobcbboo..",
      "....obbo....",
      ".....oo.....",
      "....obbo....",
      "...oddddo...",
      "...oooooo...",
      "............",
      "............",
    ],
    colors: { a: "#c9942e", b: "#f2c14e", c: "#fff1b0", d: "#8a5a36" },
  },
} satisfies Record<string, Icon>;

export type PixelIconName = keyof typeof PIXEL_ICONS;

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
