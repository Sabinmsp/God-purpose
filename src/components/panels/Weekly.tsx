"use client";

import { useMemo } from "react";
import { useGame, useGameState } from "@/client/store";
import { PILLARS, PILLAR_META } from "@/lib/shared/pillars";
import { weeklyReview } from "@/lib/shared/weekly";
import { Bar, Section, Sheet } from "../ui";
import { PillarIcon, PixelIcon } from "@/components/PixelIcon";
import { BossCard } from "../Boss";

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayName = (date: string) => DAY[new Date(`${date}T00:00:00Z`).getUTCDay()];

/** The last seven days, counted from recorded progress only. */
export function WeeklyPanel({ onClose }: { onClose: () => void }) {
  const s = useGameState();
  const { openPanel } = useGame();
  const r = useMemo(() => weeklyReview(s), [s]);
  const focus = PILLAR_META[r.focus];
  const maxXp = Math.max(1, ...r.days.map((d) => d.xp));

  return (
    <Sheet title="Weekly Review" subtitle="The last 7 days, from what you actually logged" icon="📊" onClose={onClose}>
      <div className="px-card mb-4 p-3" data-testid="weekly-headline">
        <div className="font-pixel text-2xl text-gold">{r.headline}</div>
        <div className="mt-1 grid grid-cols-3 gap-2 text-center text-sm">
          <div className="px-card p-2">
            <div className="font-pixel text-lg">{r.activeDays}/7</div>
            <div className="text-xs text-cream-dim">active days</div>
          </div>
          <div className="px-card p-2">
            <div className="font-pixel text-lg">{r.xp}</div>
            <div className="text-xs text-cream-dim">XP earned</div>
          </div>
          <div className="px-card p-2">
            <div className="font-pixel text-lg">★ {r.fourWinsDays}</div>
            <div className="text-xs text-cream-dim">Four Wins days</div>
          </div>
        </div>
      </div>

      <div className="mb-4">
        <BossCard className="px-card" />
      </div>

      <Section title="Day by day">
        <ul className="grid grid-cols-7 gap-1" aria-label="Days this week">
          {r.days.map((d) => (
            <li key={d.date} className="px-card flex flex-col items-center gap-1 p-1.5 text-center">
              <span className="text-xs text-cream-dim">{dayName(d.date)}</span>
              <Bar value={d.xp / maxXp} className="!h-1.5 !border" label={`${d.xp} XP on ${d.date}`} />
              <span className="flex min-h-4 flex-wrap justify-center gap-px text-[10px] leading-none" aria-label={d.rest ? "Rest day" : `${d.pillars.length} pillars won`}>
                {d.rest && d.pillars.length === 0 ? <PixelIcon name="rest" size={16} label="Rest day" /> : d.pillars.map((p) => <PillarIcon key={p} p={p} size={16} />)}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Pillars won">
        <div className="space-y-2">
          {PILLARS.map((p) => (
            <div key={p}>
              <div className="flex justify-between text-sm">
                <span>
                  <PillarIcon p={p} /> {PILLAR_META[p].name}
                </span>
                <span className="text-cream-dim">{r.pillarWins[p]}/7 days</span>
              </div>
              <Bar value={r.pillarWins[p] / 7} color={PILLAR_META[p].color} className="mt-0.5 !h-2" label={`${PILLAR_META[p].name} wins`} />
            </div>
          ))}
        </div>
      </Section>

      <Section title="What stood out">
        <ul className="space-y-1.5 text-sm" data-testid="weekly-notes">
          {r.notes.map((n) => (
            <li key={n} className="px-card px-3 py-2">
              {n}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Next week">
        <p className="px-card px-3 py-2 text-sm" data-testid="weekly-focus">
          <PillarIcon p={r.focus} size={16} /> {r.pillarWins[r.focus] === 0 ? `${focus.name} had no wins this week.` : `${focus.name} had the fewest wins (${r.pillarWins[r.focus]}).`} A small win there is a good place to start.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="px-btn" onClick={() => openPanel("quests")}>
            Open today&apos;s quests
          </button>
          <button className="px-btn secondary" onClick={() => openPanel("ai")}>
            Talk it through with the AI
          </button>
        </div>
      </Section>
    </Sheet>
  );
}
