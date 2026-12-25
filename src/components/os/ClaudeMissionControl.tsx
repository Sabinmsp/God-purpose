"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DeviceAgentV1, LogEntry, SessionView } from "@/lib/shared/lifeos/agentState";
import { drawClaudeScreen, screenFor } from "./claudeScreen";
import { message, osRequest } from "./request";

interface Snapshot {
  now: number;
  sessions: SessionView[];
  events: LogEntry[];
  pinned: string | null;
  shown: string | null;
  device: DeviceAgentV1 | null;
  hooksConfigured: boolean;
}
const LABEL: Record<string, string> = {
  offline: "Offline", idle: "Idle", working: "Working", reading: "Reading", editing: "Editing", testing: "Testing",
  waiting: "Needs you", error: "Step failed", complete: "Reply complete", verified: "Verified",
};
const OUTCOME: Record<string, string> = { verified: "a check passed after the last edit", failed: "the last check failed", unconfirmed: "not verified" };
const ago = (s: number) => (s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`);
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour12: false });

export default function ClaudeMissionControl() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const device = useRef<{ d: DeviceAgentV1 | null; quiet: boolean }>({ d: null, quiet: false });

  const load = useCallback(() => {
    osRequest<Snapshot & { ok: true }>("/api/os/claude").then(
      (r) => {
        setSnap(r);
        setError(null);
        const shown = r.sessions.find((s) => s.id === r.shown);
        device.current = { d: r.device, quiet: Boolean(shown?.quiet) };
      },
      (e) => setError(message(e)),
    );
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(load, 2000);
    return () => clearInterval(id);
  }, [load]);

  // The virtual screen: the planned Claude screens, or a note that the ambient world stays when nothing needs showing.
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    let frame = 0, drawn = 0;
    const loop = (t: number) => {
      frame = requestAnimationFrame(loop);
      if (t - drawn < 100) return;
      drawn = t;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.imageSmoothingEnabled = false;
      const scr = screenFor(device.current.d, device.current.quiet);
      if (scr.kind) drawClaudeScreen(ctx, scr, t);
      else {
        ctx.fillStyle = "#0a0f1e";
        ctx.fillRect(0, 0, 135, 240);
        ctx.fillStyle = "#8c9ac8";
        ctx.font = "9px ui-monospace, Menlo, monospace";
        ctx.textAlign = "center";
        ctx.fillText("Claude is idle:", 67, 100);
        ctx.fillText("the Little Darwin", 67, 114);
        ctx.fillText("world stays on screen", 67, 128);
      }
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);

  const act = (body: object) => osRequest("/api/os/claude", { body }).then(load, (e) => setError(message(e)));
  const shown = snap?.sessions.find((s) => s.id === snap.shown) ?? null;
  const real = snap?.sessions.filter((s) => !s.simulated) ?? [];

  return (
    <div className="os-stack">
      <section className="os-card" aria-label="Connection">
        <h2>Claude Mission Control</h2>
        <p className="os-note">Shows what your Claude Code sessions are really doing, from Claude Code hooks. Only a project name, a tool category and a few flags are received: never your prompts, commands, files or conversation.</p>
        {error && <p role="alert" className="os-error">{error}</p>}
        <p>
          Hooks: {snap ? (snap.hooksConfigured ? <b>set up on this computer</b> : <b>not set up</b>) : "checking..."}
          {" · "}Real sessions seen: <b>{real.length}</b>
        </p>
        {snap && !snap.hooksConfigured && <p className="os-note">To turn it on, in the four-wins folder: <code>node scripts/lg-hooks.mjs init</code>, then <code>allow &lt;project folder&gt;</code>, then <code>install</code>. Remove everything with <code>uninstall</code>; <code>disable</code> is a one-line off switch.</p>}
        {snap?.hooksConfigured && real.length === 0 && <p className="os-note">Nothing yet: open Claude Code in an allowed project and give it a task. Restart sessions that were already open.</p>}
      </section>

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
        <section className="os-card" aria-label="Virtual device" style={{ flex: "0 0 auto" }}>
          <h2>Virtual ESP32 (preview)</h2>
          <canvas ref={canvas} width={270} height={480} style={{ background: "#000", borderRadius: 8, imageRendering: "pixelated", maxWidth: "100%" }} role="img" aria-label={`Preview of the companion screen: ${shown ? LABEL[shown.display] : "idle"}`} />
          <p className="os-note" style={{ maxWidth: 270 }}>This is a preview of the planned screens. The real board does not show Claude status yet; it keeps showing the Little Darwin world.</p>
        </section>

        <div style={{ flex: 1, minWidth: 300, display: "grid", gap: 16 }}>
          <section className="os-card" aria-label="Sessions">
            <h2>Sessions</h2>
            {snap && snap.sessions.length === 0 && <p className="os-note">No sessions.</p>}
            {snap?.sessions.map((s) => (
              <div key={s.id} className="os-row" style={{ alignItems: "baseline", flexWrap: "wrap", borderTop: "1px solid #2a3350", paddingTop: 6 }}>
                <b>{s.project}</b>
                {s.simulated && <span className="os-note" style={{ color: "#b3478f" }}>SIMULATED</span>}
                <span>{LABEL[s.display]}{s.tool ? ` (${s.tool})` : ""}{s.quiet ? ", quiet for a while" : ""}</span>
                {s.attention && <span style={{ color: "#ffb84d" }}>needs you: {s.attentionNote}</span>}
                {s.subagents > 0 && <span className="os-note">{s.subagents} subagent{s.subagents > 1 ? "s" : ""}</span>}
                {s.errors > 0 && <span className="os-note">{s.errors} failed step{s.errors > 1 ? "s" : ""} this turn</span>}
                {s.outcome && <span className="os-note">last reply: {OUTCOME[s.outcome]}</span>}
                <span className="os-note">{ago(s.ageSec)} · {s.turns} replies</span>
                <button type="button" className={`os-btn${snap.pinned === s.id ? " on" : ""}`} aria-pressed={snap.pinned === s.id} onClick={() => act({ pin: snap.pinned === s.id ? null : s.id })}>
                  {snap.pinned === s.id ? "Pinned to the device" : snap.shown === s.id ? "Shown on the device" : "Show on the device"}
                </button>
              </div>
            ))}
          </section>

          <section className="os-card" aria-label="Recent events">
            <h2>Recent events</h2>
            <p className="os-note">Events from Claude Code hooks, newest first. Anything from simulation mode is labelled SIMULATED. Kept in memory only; gone when the app restarts.</p>
            <ul style={{ margin: 0, paddingLeft: 16, maxHeight: 260, overflow: "auto", fontFamily: "ui-monospace, Menlo, monospace", fontSize: 12 }}>
              {snap?.events.map((e, i) => (
                <li key={i}>{clock(e.at)} · {e.project} · {e.label}{e.simulated ? " · SIMULATED" : ""}</li>
              ))}
            </ul>
          </section>

          <section className="os-card" aria-label="Simulation mode">
            <h2>Simulation mode (testing only)</h2>
            <p className="os-note">Creates clearly labelled SIMULATED events so you can see each screen without running Claude. They are never real.</p>
            <div className="os-row">
              {(["working", "attention", "finished", "verified", "failed"] as const).map((k) => <button key={k} type="button" className="os-btn" onClick={() => act({ simulate: k })}>{k}</button>)}
              <button type="button" className="os-btn danger" onClick={() => act({ reset: true })}>Clear everything</button>
            </div>
          </section>

          <section className="os-card" aria-label="Later phases">
            <h2>Not built yet</h2>
            <p className="os-note">Goal alignment, daily accomplishments and the personal MCP tools arrive in the next phases, and the board will show Claude status in the last. Nothing on this page is made up in the meantime.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
