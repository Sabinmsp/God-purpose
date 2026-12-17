"use client";

import { useCallback, useEffect, useState } from "react";
import type { SuggestionView } from "@/lib/server/services/harness";
import { AGENT_NAMES, sourceLabel } from "./Suggestions";
import { message, osRequest } from "./request";

interface Overview {
  provider: { mode: "llm" | "deterministic"; id: string | null; model: string | null };
  budget: { dailyTokens: number; usedTokens: number; usedCostMicros: number };
  week: { runs: number; problems: number; tokens: number; costMicros: number };
  agents: {
    id: string;
    name: string;
    purpose: string;
    tools: string[];
    skills: string[];
    triggers: string[];
    state: "running" | "waiting" | "idle" | "unavailable";
    pending: number;
    lastRun: { id: string; status: string; mode: string; at: string; steps: number; error: string | null; model: string | null; tokens: number; costMicros: number; retries: number } | null;
  }[];
  runs: { id: string; agentId: string; trigger: string; status: string; mode: string; at: string; steps: number; tokens: number; costMicros: number; error: string | null; skills: number; tools: number; denied: number }[];
  recommendations: SuggestionView[];
}
interface Detail {
  id: string;
  agentId: string;
  status: string;
  trigger: string;
  error: string | null;
  evidence: { id: string; text: string; observed: boolean; untrusted?: boolean }[];
  decisions: { suppressed?: { action: string; reason: string }[]; deferred?: { action: string; reason: string }[]; conflicts?: { reason: string }[] };
  skills: { skill: string; ok: boolean; denied: boolean; ms: number; summary: string | null; error: string | null }[];
  tools: { tool: string; ok: boolean; denied: boolean; ms: number; error: string | null }[];
}

const STATE_TEXT = { running: "Running now", waiting: "Waiting for you", idle: "Idle", unavailable: "Unavailable" } as const;
const usd = (micros: number) => `$${(micros / 1_000_000).toFixed(4)}`;
const time = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });

export default function AgentsView() {
  const [o, setO] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);

  const load = useCallback(() => osRequest<Overview>("/api/os/agents").then((r) => { setO(r); setError(""); }, (e) => setError(message(e))), []);
  useEffect(() => {
    void load();
  }, [load]);

  if (!o) return <div className="os-wrap">{error ? <p className="os-alert" role="alert">{error}</p> : <p className="os-muted">Loading…</p>}</div>;

  const runNow = async () => {
    setBusy(true);
    try {
      await osRequest("/api/os/agents/run", { body: {} });
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const open = (id: string) => osRequest<{ run: Detail }>(`/api/os/agents/runs/${id}`).then((r) => setDetail(r.run), (e) => setError(message(e)));
  const llm = o.provider.mode === "llm";

  return (
    <div className="os-wrap">
      <header className="os-head">
        <h1>Agents</h1>
        <button className="os-btn primary" disabled={busy} onClick={runNow}>{busy ? "Running…" : "Run the agents now"}</button>
      </header>
      {error && <p className="os-alert" role="alert">{error}</p>}

      <section className="os-card" aria-label="Mode" style={{ marginBottom: 14 }}>
        <h2>How they think</h2>
        {llm ? (
          <p>
            Language model: <b>{o.provider.model}</b> ({o.provider.id}). It is used only to split big tasks and to word your evening reflection. Every answer is checked, and rules take over if it fails.
          </p>
        ) : (
          <p>
            <b>No language model configured: deterministic mode.</b> Everything below runs on plain rules and your own data, for free, and the results are the same every time.
          </p>
        )}
        <p className="os-note" style={{ marginTop: 6 }}>
          Today: {o.budget.usedTokens} of {o.budget.dailyTokens} tokens used, cost {usd(o.budget.usedCostMicros)}. Last 7 days: {o.week.runs} runs, {o.week.problems} with problems, {o.week.tokens} tokens, {usd(o.week.costMicros)}.
        </p>
      </section>

      <div className="os-cols">
        {o.agents.map((a) => (
          <section key={a.id} className="os-card" aria-label={a.name}>
            <h2>{a.name}</h2>
            <p>
              <span className={`os-chip${a.state === "waiting" ? " won" : a.state === "unavailable" ? " warn" : ""}`}>{STATE_TEXT[a.state]}</span>{" "}
              {a.pending > 0 && <span className="os-note">{a.pending} suggestion{a.pending === 1 ? "" : "s"} open</span>}
            </p>
            <p className="os-muted" style={{ marginTop: 6 }}>{a.purpose}</p>
            <p className="os-note" style={{ marginTop: 6 }}>Can read: {a.tools.map((t) => t.replace("get_", "").replaceAll("_", " ")).join(", ")}</p>
            <p className="os-note">Skills: {a.skills.join(", ")}</p>
            <p className="os-note">Wakes for: {a.triggers.join(", ").replaceAll("_", " ")}</p>
            {a.lastRun ? (
              <p className="os-note" style={{ marginTop: 6 }}>
                Last run {time(a.lastRun.at)}: {a.lastRun.status}, {a.lastRun.mode === "llm" ? `model ${a.lastRun.model}` : "rules only"}, {a.lastRun.steps} steps
                {a.lastRun.tokens ? `, ${a.lastRun.tokens} tokens` : ""}{a.lastRun.retries ? `, ${a.lastRun.retries} retries` : ""}.
                {a.lastRun.error ? ` Problem: ${a.lastRun.error}` : ""}
              </p>
            ) : (
              <p className="os-note" style={{ marginTop: 6 }}>Has not run yet.</p>
            )}
          </section>
        ))}
      </div>

      <section className="os-card" aria-label="Recent suggestions" style={{ marginTop: 14 }}>
        <h2>What they suggested</h2>
        {o.recommendations.length === 0 ? (
          <p className="os-muted">Nothing yet. Press “Run the agents now”.</p>
        ) : (
          <ul className="os-list">
            {o.recommendations.map((r) => (
              <li key={r.id} className="os-item" style={{ alignItems: "flex-start" }}>
                <span className="os-chip">{AGENT_NAMES[r.agentId]}</span>
                <span className="grow">
                  <b>{r.action}</b> <span className={`os-chip${r.status === "accepted" ? " won" : ""}`}>{r.status}</span>
                  <br />
                  <span className="os-muted">{r.reason}</span>
                  <br />
                  <span className="os-note">
                    Evidence: {r.evidenceIds.map(sourceLabel).filter((v, i, a) => a.indexOf(v) === i).join(", ")} · confidence {Math.round(r.confidence * 100)}% · priority {r.priority}
                    {r.deferReason ? ` · set aside: ${r.deferReason}` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="os-card" aria-label="Run history" style={{ marginTop: 14 }}>
        <h2>Run history (3 days)</h2>
        <ul className="os-list">
          {o.runs.map((r) => (
            <li key={r.id} className="os-item">
              <span className="grow">
                {time(r.at)} · {AGENT_NAMES[r.agentId]} · {r.trigger.replaceAll("_", " ")}
                <br />
                <span className="os-note">
                  {r.status} · {r.mode === "llm" ? "model" : "rules"} · {r.steps} steps · {r.skills} skills · {r.tools} tool reads
                  {r.denied ? ` · ${r.denied} blocked` : ""}{r.tokens ? ` · ${r.tokens} tokens · ${usd(r.costMicros)}` : ""}{r.error ? ` · ${r.error}` : ""}
                </span>
              </span>
              <button className="os-btn" onClick={() => open(r.id)}>Inspect</button>
            </li>
          ))}
          {o.runs.length === 0 && <li className="os-muted">No runs yet.</li>}
        </ul>
      </section>

      {detail && (
        <section className="os-card" aria-label="Run detail" style={{ marginTop: 14 }}>
          <h2>Inspect · {AGENT_NAMES[detail.agentId]} · {detail.status}</h2>
          <p className="os-note">Text from your tasks and notes is shown as plain data. It is never treated as an instruction.</p>
          <h2 style={{ marginTop: 10 }}>What it read</h2>
          <ul className="os-list">
            {detail.evidence.map((e) => (
              <li key={e.id} className="os-item"><span className="os-note" style={{ minWidth: 130 }}>{e.id}</span><span className="grow">{e.text}{e.observed ? "" : " (a state, not a measurement)"}</span></li>
            ))}
          </ul>
          <h2 style={{ marginTop: 10 }}>Tools and skills it used</h2>
          <ul className="os-list">
            {detail.tools.map((t, i) => (
              <li key={`t${i}`} className="os-item"><span className="grow">tool · {t.tool}</span><span className="os-note">{t.denied ? "BLOCKED" : t.ok ? "ok" : t.error} · {t.ms} ms</span></li>
            ))}
            {detail.skills.map((s, i) => (
              <li key={`s${i}`} className="os-item"><span className="grow">skill · {s.skill}<br /><span className="os-note">{s.summary ?? s.error}</span></span><span className="os-note">{s.denied ? "BLOCKED" : s.ok ? "ok" : "failed"} · {s.ms} ms</span></li>
            ))}
          </ul>
          {detail.agentId === "life-manager" && (
            <>
              <h2 style={{ marginTop: 10 }}>What the Life Manager set aside</h2>
              <ul className="os-list">
                {[...(detail.decisions.suppressed ?? []), ...(detail.decisions.deferred ?? [])].map((d, i) => (
                  <li key={i} className="os-item"><span className="grow">{d.action}<br /><span className="os-note">{d.reason}</span></span></li>
                ))}
                {(detail.decisions.conflicts ?? []).map((c, i) => (
                  <li key={`c${i}`} className="os-item"><span className="grow os-note">Clash settled: {c.reason}</span></li>
                ))}
                {!(detail.decisions.suppressed?.length || detail.decisions.deferred?.length || detail.decisions.conflicts?.length) && <li className="os-muted">Nothing needed setting aside.</li>}
              </ul>
            </>
          )}
          <button className="os-btn" style={{ marginTop: 10 }} onClick={() => setDetail(null)}>Close</button>
        </section>
      )}
      <p className="os-note" style={{ marginTop: 14 }}>
        Agents are roles, not programs that run on their own. They can read your data and suggest; only you can accept. How they work is written in docs/life-os/AGENT_HARNESS.md.
      </p>
    </div>
  );
}
