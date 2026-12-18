"use client";

import { useState } from "react";
import type { YesterdayOut } from "@/lib/shared/lifeos/yesterday";
import { message, osRequest } from "./request";

/**
 * The look-back part of the morning briefing. Only recorded facts; one lesson at most, remembered only when
 * you press Save (it goes into your Memory as a "procedural" lesson, where you can edit or delete it).
 */
export default function YesterdayCard({ y }: { y: YesterdayOut }) {
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    if (!y.lesson) return;
    try {
      await osRequest("/api/os/memory", { body: { layer: "procedural", body: y.lesson.text } });
      setSaved(true);
    } catch (e) {
      setError(message(e));
    }
  };
  return (
    <div aria-label="Learning from yesterday" style={{ marginTop: 10 }}>
      <h3 style={{ margin: "0 0 4px" }}>Looking back</h3>
      <p style={{ margin: "0 0 6px" }}>{y.headline}</p>
      {y.wentWell.length > 0 && (
        <>
          <p className="os-note" style={{ margin: "6px 0 2px" }}>What went well</p>
          <ul style={{ margin: 0 }}>{y.wentWell.map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      )}
      {y.toTryDifferently.length > 0 && (
        <>
          <p className="os-note" style={{ margin: "6px 0 2px" }}>Worth trying differently</p>
          <ul style={{ margin: 0 }}>{y.toTryDifferently.map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      )}
      {y.firstStep && <p style={{ margin: "8px 0 0" }}><b>First step today:</b> {y.firstStep.minutes} min on “{y.firstStep.title}”, left open yesterday.</p>}
      {y.savedLesson && <p className="os-note" style={{ margin: "8px 0 0" }}>A lesson you saved: “{y.savedLesson}”</p>}
      {y.lesson && (
        <div style={{ marginTop: 8 }}>
          <p style={{ margin: 0 }}>A possible lesson from {y.lesson.evidenceDates[0]}: “{y.lesson.text}”</p>
          <p className="os-note" style={{ margin: "2px 0 6px" }}>One day is a hint, not proof. It is only remembered if you save it.</p>
          {saved ? <span className="os-note">Saved to your Memory.</span> : <button type="button" className="os-btn" onClick={save}>Save as a lesson</button>}
          {error && <p role="alert" className="os-alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
