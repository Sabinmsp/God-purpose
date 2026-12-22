"use client";

import { useEffect, useState } from "react";
import { WEIGHTS } from "@/lib/shared/lifeos/score";
import type { LifeSettings } from "@/lib/shared/lifeos/settings";
import { message, osRequest } from "./request";

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const toMin = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return Number.isFinite(h + m) ? h * 60 + m : 0;
};

export default function SettingsView() {
  const [s, setS] = useState<LifeSettings | null>(null);
  const [w, setW] = useState<Record<string, number>>({ ...WEIGHTS });
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    osRequest<{ settings: LifeSettings }>("/api/os/settings").then(
      (r) => {
        setS(r.settings);
        if (r.settings.scoreWeights) setW({ ...r.settings.scoreWeights });
      },
      (e) => setError(message(e)),
    );
  }, []);

  if (!s) return <div className="os-wrap">{error ? <p className="os-alert" role="alert">{error}</p> : <p className="os-muted">Loading…</p>}</div>;
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  const custom = JSON.stringify(w) !== JSON.stringify(WEIGHTS);

  const save = async () => {
    try {
      const r = await osRequest<{ settings: LifeSettings }>("/api/os/settings", {
        method: "PATCH",
        body: {
          distractionBudgetMinutes: s.distractionBudgetMinutes,
          nudgeThresholdMinutes: s.nudgeThresholdMinutes,
          nudgeCooldownMinutes: s.nudgeCooldownMinutes,
          quietStartMinute: s.quietStartMinute,
          quietEndMinute: s.quietEndMinute,
          scoreWeights: custom ? w : null,
          workGoalMinutes: s.workGoalMinutes,
          weeklySavingCents: s.weeklySavingCents,
        },
      });
      setS(r.settings);
      setError("");
      setSaved(true);
    } catch (e) {
      setError(message(e));
      setSaved(false);
    }
  };
  const num = (key: keyof LifeSettings, label: string, hint: string, max: number, min = 0) => (
    <label className="os-item" style={{ display: "flex" }}>
      <span className="grow">{label}<br /><span className="os-note">{hint}</span></span>
      <input type="number" min={min} max={max} value={s[key] as number} onChange={(e) => { setSaved(false); setS({ ...s, [key]: Number(e.target.value) }); }} />
    </label>
  );

  return (
    <div className="os-wrap">
      <header className="os-head"><h1>Settings</h1></header>
      {error && <p className="os-alert" role="alert">{error}</p>}

      <section className="os-card" style={{ marginBottom: 14 }}>
        <h2>Daily goal and savings</h2>
        <label className="os-item" style={{ display: "flex" }}>
          <span className="grow">Focused work goal (hours a day)<br /><span className="os-note">Rafa on the board counts your timers against this. It does not change your score.</span></span>
          <input type="number" min={0.5} max={16} step={0.5} value={s.workGoalMinutes / 60} onChange={(e) => { setSaved(false); setS({ ...s, workGoalMinutes: Math.round(Number(e.target.value) * 60) }); }} />
        </label>
        <label className="os-item" style={{ display: "flex" }}>
          <span className="grow">What I can save each week (A$)<br /><span className="os-note">Shown on the Today page. The board never gets amounts.</span></span>
          <input type="number" min={0} max={1000000} step={10} value={s.weeklySavingCents / 100} onChange={(e) => { setSaved(false); setS({ ...s, weeklySavingCents: Math.round(Number(e.target.value) * 100) }); }} />
        </label>
      </section>

      <section className="os-card" style={{ marginBottom: 14 }}>
        <h2>Distraction and nudges</h2>
        {num("distractionBudgetMinutes", "Daily screen budget (minutes)", "Entertainment and distraction beyond this lowers the Digital balance part.", 1440)}
        {num("nudgeThresholdMinutes", "Nudge after (minutes)", "Only during a focus session. Away from the computer never counts.", 60, 1)}
        {num("nudgeCooldownMinutes", "Wait between nudges (minutes)", "So it never nags.", 240, 1)}
        <label className="os-item" style={{ display: "flex" }}>
          <span className="grow">Quiet hours<br /><span className="os-note">No nudges between these times.</span></span>
          <input type="time" value={hhmm(s.quietStartMinute)} onChange={(e) => { setSaved(false); setS({ ...s, quietStartMinute: toMin(e.target.value) }); }} />
          <input type="time" value={hhmm(s.quietEndMinute)} onChange={(e) => { setSaved(false); setS({ ...s, quietEndMinute: toMin(e.target.value) }); }} />
        </label>
      </section>

      <section className="os-card" style={{ marginBottom: 14 }}>
        <h2>Score weights</h2>
        <p className="os-note">Must add up to 100. Default is 40 / 30 / 20 / 10.</p>
        {(["tasks", "wins", "focus", "balance"] as const).map((k) => (
          <label key={k} className="os-item" style={{ display: "flex" }}>
            <span className="grow">{{ tasks: "Planned tasks", wins: "Four Wins", focus: "Focus target", balance: "Digital balance" }[k]}</span>
            <input type="number" min={0} max={100} value={w[k]} onChange={(e) => { setSaved(false); setW({ ...w, [k]: Number(e.target.value) }); }} />
          </label>
        ))}
        <p style={{ color: sum === 100 ? "var(--mint)" : "var(--amber)" }}>Total {sum}</p>
        <button className="os-btn" style={{ marginTop: 8 }} onClick={() => { setSaved(false); setW({ ...WEIGHTS }); }}>Back to default</button>
      </section>

      <div className="os-row">
        <button className="os-btn primary" disabled={sum !== 100} onClick={save}>Save</button>
        {saved && <span className="os-note" role="status">Saved</span>}
      </div>
    </div>
  );
}
