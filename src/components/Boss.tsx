"use client";

import { useGame, useGameState } from "@/client/store";
import { play } from "@/game/audio";
import { BOSSES, type WeeklyBoss } from "@/lib/shared/boss";
import { PILLAR_META } from "@/lib/shared/pillars";
import { PillarIcon, PixelIcon } from "@/components/PixelIcon";

const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

function status(b: WeeklyBoss) {
  const pillar = PILLAR_META[b.pillar].name;
  if (b.beaten) return `${BOSSES[b.pillar].defeat} The ${BOSSES[b.pillar].trophy} is on your shelf at home.`;
  if (b.canStillWin) return `Win ${pillar} on ${b.hp} more day${b.hp === 1 ? "" : "s"} by Sunday to beat it.`;
  return "Not this week, and that's fine: losing costs nothing. A new boss arrives on Monday.";
}

/** This week's boss: its health is the wins still needed, and each day of the week is a pip. */
export function BossCard({ className = "card", compact = false }: { className?: string; compact?: boolean }) {
  const s = useGameState();
  const { openPanel } = useGame();
  const b = s.boss;
  const meta = PILLAR_META[b.pillar];
  const today = s.now.date;
  return (
    <section className={`${className} p-4`} aria-labelledby="boss-title" data-testid="boss-card" data-beaten={b.beaten}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-cream-faint">Weekly boss</h2>
        <span className="text-xs text-cream-faint">{b.beaten ? "Beaten" : `${b.daysLeft} day${b.daysLeft === 1 ? "" : "s"} left`}</span>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <span className={`grid h-14 w-14 shrink-0 place-items-center rounded-xl ${b.beaten ? "opacity-40 grayscale" : "anim-bob"}`} style={{ background: meta.soft }}>
          <PixelIcon name={`boss-${b.pillar}`} size={44} label={b.name} />
        </span>
        <div className="min-w-0 flex-1">
          <p id="boss-title" className="font-semibold leading-tight" style={{ color: meta.color }}>
            {b.name}
          </p>
          {!compact && <p className="text-xs text-cream-dim">{b.taunt}</p>}
          <div className="mt-1.5 flex items-center gap-1" role="meter" aria-label="Boss health" aria-valuemin={0} aria-valuemax={b.needed} aria-valuenow={b.hp} data-testid="boss-hp">
            {Array.from({ length: b.needed }, (_, i) => (
              <span key={i} className="h-2.5 flex-1 rounded-sm" style={{ background: i < b.hp ? "#d24a4a" : "rgba(255,255,255,0.08)" }} />
            ))}
          </div>
        </div>
      </div>
      <ol className="mt-3 grid grid-cols-7 gap-1" aria-label={`${meta.name} wins this week`}>
        {b.days.map((d, i) => (
          <li
            key={d.date}
            className={`grid h-8 place-items-center rounded-md text-[11px] font-semibold ${d.date === today ? "ring-1 ring-gold/70" : ""}`}
            style={{ background: d.won ? meta.color : "rgba(255,255,255,0.05)", color: d.won ? "#10152e" : undefined }}
            aria-label={`${d.date}: ${d.won ? "won" : d.rest ? "rest day" : d.future ? "still to come" : "not won"}`}
          >
            {d.won ? "✓" : d.rest ? <PixelIcon name="rest" size={14} /> : <span className={d.future ? "text-cream-faint" : "text-cream-dim"}>{DAY_LETTERS[i]}</span>}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-cream-dim" data-testid="boss-status">
        {status(b)}
      </p>
      {!compact && <p className="mt-1 text-xs text-cream-faint">{b.reason}</p>}
      {!b.beaten && b.canStillWin && (
        <button className="px-btn secondary small mt-3 w-full" onClick={() => (play("click"), openPanel(b.pillar))}>
          <PillarIcon p={b.pillar} size={14} /> Fight with a {meta.name} win
        </button>
      )}
      {b.trophies.length > 0 && !compact && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-cream-faint" data-testid="boss-trophies">
          <PixelIcon name="trophy" size={14} /> {b.trophies.length} boss{b.trophies.length === 1 ? "" : "es"} beaten so far · latest: {b.trophies[0].name}
        </p>
      )}
    </section>
  );
}
