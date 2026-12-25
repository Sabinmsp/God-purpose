"use client";

import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { api } from "@/client/api";
import { useGame, useGameState } from "@/client/store";
import { play } from "@/game/audio";
import { PixelIcon } from "@/components/PixelIcon";
import { Bar, Sheet, useBusy } from "@/components/ui";
import { nextSteps } from "@/lib/shared/brief";
import { FORECAST_WINDOW, MIN_PHONE_DAYS, basisText, habitText, patternText, type VaultForecast } from "@/lib/shared/forecast";
import { formatAud } from "@/lib/shared/money";
import { parseMinutes, parsePhoneData, parseSteps, type PhoneImport } from "@/lib/shared/phoneImport";
import { addDays, formatShortDate } from "@/lib/shared/time";
import { WELLBEING_META, formatWellbeing, type PhoneDay, type WellbeingView } from "@/lib/shared/wellbeing";

const date = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function vaultText(v: VaultForecast): string {
  const left = formatAud(v.remainingCents, { whole: true });
  if (v.status === "no-pace") return `Nothing saved in the last 30 days, so there is no finish date yet. ${left} to go.`;
  const pace = `${formatAud(v.savedCents, { whole: true })} saved in 30 days`;
  if (v.status === "too-far") return `${pace}. At this pace it takes over 10 years.`;
  const end = `${pace}. At this pace you finish around ${date(v.finish!)}`;
  if (v.status === "late") return `${end}, after your ${date(v.targetDate!)} target.`;
  if (v.status === "on-time") return `${end}, in time for ${date(v.targetDate!)}.`;
  return `${end}.`;
}

/** Today's chance, one small action, the patterns behind it and where savings are heading. */
export function ForecastCard() {
  const s = useGameState();
  const { openPanel } = useGame();
  const [more, setMore] = useState(false);
  const f = s.forecast;
  const smallest = nextSteps(s)
    .filter((q) => !q.autoOnly)
    .reduce<ReturnType<typeof nextSteps>[number] | null>((low, q) => (!low || q.xp < low.xp ? q : low), null);
  const habit = habitText(f.patterns);

  return (
    <section className="card p-4" aria-labelledby="forecast-title" data-testid="forecast-card">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="forecast-title" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-cream-faint">
          <PixelIcon name="weekly" size={14} /> Today&apos;s prediction
        </h2>
        <button className="px-ghost text-xs" onClick={() => (play("click"), openPanel("phone"))} data-testid="phone-open">
          Phone data
        </button>
      </div>

      {f.wonToday ? (
        <p className="mt-2 text-sm text-cream" data-testid="forecast-chance">
          You already won a mission today. That makes tomorrow&apos;s start easier.
        </p>
      ) : f.chance !== null && f.basis ? (
        <>
          <p className="mt-1 flex items-baseline gap-2" data-testid="forecast-chance" data-chance={f.chance}>
            <span className="font-pixel text-xl text-gold">{f.chance < 35 ? "A harder day" : f.chance < 65 ? "Could go either way" : "Looking good"}</span>
            <span className="text-sm text-cream-dim">about {f.chance}% chance of a win</span>
          </p>
          <Bar value={f.chance / 100} color="#f2c14e" className="mt-1 !h-2 !border-0" label="Chance of a win today" />
          <p className="mt-1.5 text-xs text-cream-faint">{basisText(f.basis)} {f.chance < 65 ? "One small win today beats the odds." : "Keep it going."}</p>
        </>
      ) : (
        <p className="mt-2 text-sm text-cream-dim" data-testid="forecast-chance">
          A daily chance shows up after about a week of recorded days.
        </p>
      )}

      {(habit || (smallest && !f.wonToday)) && (
        <div className="mt-3 rounded-md bg-white/5 p-3 text-sm" data-testid="forecast-action">
          {smallest && !f.wonToday && (
            <p>
              <span className="text-gold">Do this first:</span> {smallest.title}
            </p>
          )}
          {habit && (
            <p className={smallest && !f.wonToday ? "mt-1" : ""}>
              <span className="text-gold">{smallest && !f.wonToday ? "Then try:" : "Try:"}</span> {habit}
            </p>
          )}
        </div>
      )}

      {f.phoneDays < MIN_PHONE_DAYS && (
        <div className="mt-3">
          <Bar value={f.phoneDays / MIN_PHONE_DAYS} color="#7bc96f" className="!h-1.5 !border-0" label="Phone days filled in" />
          <p className="mt-1 text-xs text-cream-faint" data-testid="forecast-phone-days">
            Phone data: {f.phoneDays} of {MIN_PHONE_DAYS} days. Fill in past days to see how steps, screen time and sleep affect you.
          </p>
        </div>
      )}

      <button className="px-ghost mt-3 text-xs" onClick={() => (play("click"), setMore((m) => !m))} aria-expanded={more} data-testid="forecast-more">
        {more ? "Show less" : "Patterns and savings"}
      </button>
      {more && (
        <div className="mt-2 space-y-3 text-sm text-cream-dim" data-testid="forecast-details">
          <div>
            <h3 className="font-semibold text-cream">Patterns, last {FORECAST_WINDOW} days</h3>
            {f.patterns.length ? (
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {f.patterns.map((p) => (
                  <li key={p.key}>{patternText(p)}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1">No clear pattern yet.</p>
            )}
            <p className="mt-1 text-xs text-cream-faint">A hint from a few weeks, not proof that one thing causes the other.</p>
          </div>
          {f.averages.length > 0 && (
            <div>
              <h3 className="font-semibold text-cream">Your average day</h3>
              <ul className="mt-1">
                {f.averages.map((a) => (
                  <li key={a.field}>
                    {WELLBEING_META[a.field].label}: {formatWellbeing(a.field, a.value)} <span className="text-xs text-cream-faint">({a.days} day{a.days === 1 ? "" : "s"})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {f.vaults.length > 0 && (
            <div>
              <h3 className="font-semibold text-cream">Savings</h3>
              <ul className="mt-1 space-y-1">
                {f.vaults.map((v) => (
                  <li key={v.name}>
                    <span className="text-cream">{v.name}:</span> {vaultText(v)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// ── Phone data: fill in or import past days ───────────────────────────────

type Cell = "steps" | "screenMinutes" | "sleepMinutes";
type Row = Record<Cell, string>;
const CELLS: Cell[] = ["steps", "screenMinutes", "sleepMinutes"];
const HEAD: Record<Cell, string> = { steps: "Steps", screenMinutes: "Screen", sleepMinutes: "Sleep" };

const clock = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
const show = (c: Cell, v: number | null) => (v === null ? "" : c === "steps" ? String(v) : clock(v));
const read = (c: Cell, raw: string) => (raw.trim() === "" ? null : c === "steps" ? parseSteps(raw) : parseMinutes(raw, "hours"));
const isBad = (c: Cell, raw: string) => raw.trim() !== "" && read(c, raw) === null;

export function PhoneDataPanel({ onClose }: { onClose: () => void }) {
  const [days, setDays] = useState<WellbeingView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    api<{ days: WellbeingView[] }>("/api/wellbeing/history")
      .then((r) => live && (setDays(r.days), setFailed(false)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [version]);

  return (
    <Sheet title="Phone data" subtitle="Steps, screen time and sleep" icon="📱" onClose={onClose}>
      <div className="space-y-4">
        <ImportForm onSaved={() => setVersion((v) => v + 1)} />
        {days ? (
          <DaysGrid key={version} saved={days} onSaved={() => setVersion((v) => v + 1)} />
        ) : (
          <p className="text-sm text-cream-dim">{failed ? "Your saved days could not be loaded. Close this and try again." : "Loading your days…"}</p>
        )}
        <p className="text-xs text-cream-faint">Private to you and never worth XP. Leave anything blank that you don&apos;t know: a blank is never counted as zero.</p>
      </div>
    </Sheet>
  );
}

function DaysGrid({ saved, onSaved }: { saved: WellbeingView[]; onSaved: () => void }) {
  const today = useGameState().now.date;
  const { act, toast } = useGame();
  const { busy, run } = useBusy();
  const [all, setAll] = useState(false);
  const [edits, setEdits] = useState<Record<string, Partial<Row>>>({});
  const stored = useMemo(() => new Map(saved.map((d) => [d.date, d])), [saved]);
  const dates = Array.from({ length: all ? 30 : 7 }, (_, i) => addDays(today, -i));

  const value = (d: string, c: Cell) => edits[d]?.[c] ?? show(c, stored.get(d)?.[c] ?? null);
  const bad = Object.values(edits).some((r) => CELLS.some((c) => r[c] !== undefined && isBad(c, r[c]!)));
  const changed: PhoneDay[] = Object.entries(edits).flatMap(([d, r]) => {
    const diff = CELLS.filter((c) => r[c] !== undefined && read(c, r[c]!) !== (stored.get(d)?.[c] ?? null));
    return diff.length ? [{ date: d, ...Object.fromEntries(diff.map((c) => [c, read(c, r[c]!)])) }] : [];
  });

  const save = () =>
    run(async () => {
      if (await act("/api/wellbeing/history", { days: changed })) {
        play("win");
        toast({ kind: "info", title: `Saved ${changed.length} day${changed.length === 1 ? "" : "s"}` });
        onSaved();
      }
    });

  return (
    <form
      className="px-card p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!bad && changed.length) void save();
      }}
      data-testid="phone-grid"
    >
      <h3 className="font-semibold">Fill in by hand</h3>
      <p className="mt-1 text-xs text-cream-faint">Steps are in your health app. Screen time is in Settings → Digital Wellbeing. Type hours like 3h 20m or 3.5.</p>
      <div className="mt-2 grid grid-cols-[4.5rem_1fr_1fr_1fr] items-center gap-1.5 text-sm">
        <span />
        {CELLS.map((c) => (
          <span key={c} className="text-center text-xs text-cream-dim">
            {HEAD[c]}
          </span>
        ))}
        {dates.map((d) => (
          <div key={d} className="contents">
            <span className="text-xs text-cream-dim">{d === today ? "Today" : formatShortDate(d)}</span>
            {CELLS.map((c) => (
              <input
                key={c}
                className="px-input !px-1.5 !py-1 text-center text-sm"
                inputMode={c === "steps" ? "numeric" : "text"}
                value={value(d, c)}
                onChange={(e) => setEdits((x) => ({ ...x, [d]: { ...x[d], [c]: e.target.value } }))}
                aria-label={`${HEAD[c]} on ${formatShortDate(d)}`}
                aria-invalid={isBad(c, value(d, c))}
                data-testid={`phone-${c}-${d}`}
              />
            ))}
          </div>
        ))}
      </div>
      {bad && (
        <p className="mt-2 text-xs text-[#ff9a8a]" role="status">
          Check the marked boxes. Use whole steps, and hours up to 24.
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button className="px-btn flex-1" disabled={busy || bad || !changed.length} data-testid="phone-save">
          {changed.length ? `Save ${changed.length} day${changed.length === 1 ? "" : "s"}` : "Nothing changed yet"}
        </button>
        {!all && (
          <button type="button" className="px-btn secondary" onClick={() => setAll(true)} data-testid="phone-show-30">
            Show 30 days
          </button>
        )}
      </div>
    </form>
  );
}

const MAX_FILE = 2_000_000;

function ImportForm({ onSaved }: { onSaved: () => void }) {
  const today = useGameState().now.date;
  const { act, toast } = useGame();
  const { busy, run } = useBusy();
  const [text, setText] = useState("");
  const [found, setFound] = useState<PhoneImport | null>(null);

  const look = (t: string) => setFound(t.trim() ? parsePhoneData(t, today) : null);
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > MAX_FILE) setFound({ days: [], skipped: 0, error: "That file is too big. Choose the daily summary file, not the full export." });
    else {
      const t = await file.text();
      setText("");
      look(t);
    }
    input.value = "";
  };
  const save = () =>
    run(async () => {
      if (found && (await act("/api/wellbeing/history", { days: found.days }))) {
        play("win");
        toast({ kind: "info", title: `Added ${found.days.length} day${found.days.length === 1 ? "" : "s"} of phone data` });
        setText("");
        setFound(null);
        onSaved();
      }
    });
  const count = (c: Cell) => found?.days.filter((d) => d[c] != null).length ?? 0;

  return (
    <section className="px-card p-3" aria-labelledby="phone-import-title" data-testid="phone-import">
      <h3 id="phone-import-title" className="font-semibold">
        Import many days at once
      </h3>
      <p className="mt-1 text-xs text-cream-faint">Choose a daily CSV file exported from your health app, or paste a table. The first line needs a date column and steps, screen time or sleep.</p>
      <label className="px-btn secondary mt-2 block cursor-pointer text-center">
        Choose a CSV file
        <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" className="sr-only" onChange={(e) => void pick(e)} data-testid="phone-file" />
      </label>
      <textarea
        className="px-input mt-2 min-h-20 font-mono text-xs"
        value={text}
        onChange={(e) => (setText(e.target.value), look(e.target.value))}
        placeholder={"date,steps,screen time,sleep\n21/12/2026,6500,4h 10m,7h"}
        aria-label="Paste phone data"
        data-testid="phone-paste"
      />
      {found?.error && (
        <p className="mt-2 text-xs text-[#ff9a8a]" role="status" data-testid="phone-import-error">
          {found.error}
        </p>
      )}
      {found && !found.error && (
        <div className="mt-2 text-sm" data-testid="phone-found">
          <p>
            Found {found.days.length} day{found.days.length === 1 ? "" : "s"}, {formatShortDate(found.days[found.days.length - 1].date)} to {formatShortDate(found.days[0].date)}:{" "}
            {CELLS.filter((c) => count(c)).map((c) => `${HEAD[c].toLowerCase()} on ${count(c)}`).join(", ")}.
          </p>
          <p className="mt-1 text-xs text-cream-faint">
            Newest: {CELLS.filter((c) => found.days[0][c] != null).map((c) => `${HEAD[c].toLowerCase()} ${show(c, found.days[0][c]!)}`).join(", ")}. {found.skipped > 0 && `${found.skipped} row${found.skipped === 1 ? "" : "s"} skipped. `}Saving replaces these values on those days.
          </p>
          <button className="px-btn mt-2 w-full" disabled={busy} onClick={save} data-testid="phone-import-save">
            Add {found.days.length} day{found.days.length === 1 ? "" : "s"}
          </button>
        </div>
      )}
    </section>
  );
}
