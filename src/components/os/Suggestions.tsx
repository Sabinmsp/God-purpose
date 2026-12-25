"use client";

import { useState } from "react";
import type { SuggestionView } from "@/lib/server/services/harness";
import { message, osRequest } from "./request";

export const AGENT_NAMES: Record<string, string> = {
  "life-manager": "Life Manager",
  mental: "Mental",
  physical: "Physical",
  spiritual: "Spiritual",
  financial: "Financial",
};

const ACCEPT: Record<string, string> = {
  start_focus: "Start focus",
  take_break: "Start break",
  plan: "Save this plan",
  return_to_task: "Got it",
  do_task: "Got it",
  break_down: "Got it",
  log_record: "Got it",
  wind_down: "Got it",
};

const SOURCE_WORDS: [RegExp, string][] = [
  [/^task:/, "a task of yours"],
  [/^score:/, "today's score"],
  [/^focus:/, "your focus minutes"],
  [/^plan:/, "today's plan"],
  [/^time:/, "the time of day"],
  [/^activity:/, "computer activity"],
  [/^goal:/, "a goal"],
  [/^finance:/, "today's records"],
  [/^savings:/, "a savings goal"],
  [/^context:/, "your confirmed context"],
  [/^wellbeing:/, "your check-in"],
  [/^memory:/, "a memory you approved"],
  [/^review:/, "a past review"],
];
export const sourceLabel = (id: string) => SOURCE_WORDS.find(([re]) => re.test(id))?.[1] ?? id;

export default function Suggestions({
  items,
  busy,
  onChange,
}: {
  items: SuggestionView[];
  busy: boolean;
  onChange: (reply: { today?: unknown; suggestions?: SuggestionView[] }) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  if (!items.length) return null;

  const act = async (id: string, action: "accept" | "dismiss", confirmed = false) => {
    setWorking(true);
    try {
      onChange(await osRequest(`/api/os/recommendations/${id}`, { body: { action, confirmed } }));
      setError("");
    } catch (e) {
      setError(message(e));
    } finally {
      setWorking(false);
    }
  };

  return (
    <section className="os-card" aria-label="Suggestions">
      <h2>Suggestions</h2>
      <p className="os-note">Your helpers only suggest. Nothing happens until you say so.</p>
      {error && <p className="os-alert" role="alert">{error}</p>}
      <ul className="os-list">
        {items.map((s) => (
          <li key={s.id} className="os-item" style={{ alignItems: "flex-start" }}>
            <span className="os-chip">{AGENT_NAMES[s.agentId] ?? s.agentId}</span>
            <span className="grow">
              <b>{s.action}</b>
              <br />
              <span className="os-muted">{s.reason}</span>
              <br />
              <button className="os-note" style={{ background: "none", border: 0, padding: 0, cursor: "pointer", textDecoration: "underline" }} onClick={() => setOpen(open === s.id ? null : s.id)}>
                {open === s.id ? "Hide why" : "Why am I seeing this?"}
              </button>
              {open === s.id && (
                <span className="os-note" style={{ display: "block", marginTop: 4 }}>
                  Based on: {s.evidenceIds.map(sourceLabel).filter((v, i, a) => a.indexOf(v) === i).join(", ")}. Goal: {s.goal}. About {s.estimatedMinutes} min.
                  Confidence {Math.round(s.confidence * 100)}%. {s.requiresConfirmation ? "Needs your confirmation." : ""}
                </span>
              )}
            </span>
            <span className="os-row">
              <button className="os-btn primary" disabled={busy || working} onClick={() => act(s.id, "accept", s.requiresConfirmation)}>
                {ACCEPT[s.kind] ?? "Got it"}
              </button>
              <button className="os-btn" disabled={busy || working} onClick={() => act(s.id, "dismiss")}>Not now</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
