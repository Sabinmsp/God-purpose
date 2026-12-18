"use client";

import { useCallback, useEffect, useState } from "react";
import type { DeviceToken } from "@/lib/server/services/devices";
import type { DeviceStateV1 } from "@/lib/shared/lifeos/device";
import type { LifeToday } from "@/lib/shared/lifeos/types";
import { message, osRequest } from "./request";
import VirtualDevice from "./VirtualDevice";
import WorldSimulator from "./WorldSimulator";

const noop = () => {};
const FIELDS: [string, string][] = [
  ["version", "Contract version. The device ignores a version it does not know."],
  ["generatedAt, date, time", "When this answer was made, in your local day."],
  ["score, provisional", "0 to 100, or null when nothing could be measured. provisional = part of the day is unmeasured."],
  ["energy, pet", "The poodle's energy (0 to 100) and mood."],
  ["focus", "Running or paused timer with seconds left, or null."],
  ["focusSessions, focusMinutes", "Completed sessions and minutes focused today."],
  ["task", "One task title (40 characters at most) and its pillar."],
  ["wins", "Four booleans: Mental, Physical, Spiritual, Financial."],
  ["weather", "Real weather at the configured place (Open-Meteo, fetched by the app every 15 minutes): temperature, cloud, rain, storm, wind, sunrise and sunset, and how old the reading is. null when switched off or never fetched. An estimate, not a measurement."],
  ["world", "What mini-you is doing, today's XP, a bit mask of unlocks and the home level. No amounts of money."],
];

type OutlookDay = { date: string; words: string; storm: boolean; mm: number; chance: number | null; maxC: number | null };
type WeatherView = { weather: { words: string; tempC: number; rain: number } | null; override: { rain: number; minutesLeft: number } | null; outlook?: OutlookDay[]; radar?: { enabled: boolean; used: boolean; level: number | null; ageMin: number | null; why: string } };
const dayName = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", timeZone: "UTC" });

/** The forecast can miss a local shower, so you can tell the board what the sky is really doing. */
function WeatherControl({ onChange }: { onChange: () => void }) {
  const [w, setW] = useState<WeatherView | null>(null);
  const [err, setErr] = useState("");
  const refresh = useCallback(() => osRequest<WeatherView>("/api/os/weather").then(setW, (e) => setErr(message(e))), []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const set = async (rain: "none" | "light" | "heavy" | "auto") => {
    try {
      setW(await osRequest<WeatherView>("/api/os/weather", { body: { rain } }));
      setErr("");
      onChange();
    } catch (e) {
      setErr(message(e));
    }
  };
  return (
    <section className="os-card" aria-label="Weather at the board">
      <h2>Weather at the board</h2>
      <p className="os-note">
        {w?.weather ? `Now: ${w.weather.words}, ${w.weather.tempC} °C.` : "No weather reading yet."}{" "}
        {w?.override ? `Set by you for about ${w.override.minutesLeft} more minutes.` : "From the forecast model (an estimate; it can miss a local shower)."}
      </p>
      {w?.radar?.enabled && (
        <p className="os-note">
          Rain radar (Berrimah): {w.radar.used ? `${["no rain", "light rain", "heavy rain"][w.radar.level ?? 0]} over you, picture ${w.radar.ageMin} min old` : w.radar.why}. © Bureau of Meteorology.
        </p>
      )}
      {err && <p className="os-alert" role="alert">{err}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="os-btn" onClick={() => void set("light")}>It is raining</button>
        <button type="button" className="os-btn" onClick={() => void set("heavy")}>Heavy rain</button>
        <button type="button" className="os-btn" onClick={() => void set("none")}>Not raining</button>
        <button type="button" className="os-btn" onClick={() => void set("auto")}>Use the forecast</button>
      </div>
      <p className="os-note" style={{ marginTop: 6 }}>Lasts 60 minutes, then the forecast takes over again. Nothing is saved.</p>
      {w?.outlook && w.outlook.length > 0 && (
        <>
          <h3 style={{ marginTop: 12 }}>Next {w.outlook.length} days (forecast)</h3>
          <ul className="os-list">
            {w.outlook.map((d) => (
              <li key={d.date} className="os-item">
                <span style={{ minWidth: 64 }}>{dayName(d.date)}</span>
                <span className="grow">{d.words}{d.storm ? " ⚡" : ""}</span>
                <span className="os-muted">{d.maxC ?? "?"}°C · {d.mm} mm{d.chance != null ? ` · ${d.chance}% chance` : ""}</span>
              </li>
            ))}
          </ul>
          <p className="os-note">From Open-Meteo forecast models: an estimate, not a promise. Rain totals are for the whole day.</p>
        </>
      )}
    </section>
  );
}

export default function DeviceStudio() {
  const [data, setData] = useState<{ state: DeviceStateV1; today: LifeToday; at: number } | null>(null);
  const [tokens, setTokens] = useState<DeviceToken[]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [control, setControl] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);

  const load = useCallback(
    () =>
      Promise.all([osRequest<DeviceStateV1>("/api/os/device-state"), osRequest<{ today: LifeToday }>("/api/os/today")]).then(
        ([state, t]) => {
          setData({ state, today: t.today, at: Date.now() });
          setNow(Date.now());
        },
        (e) => setError(message(e)),
      ),
    [],
  );
  useEffect(() => {
    void load();
    osRequest<{ tokens: DeviceToken[] }>("/api/os/device-tokens").then((r) => setTokens(r.tokens), (e) => setError(message(e)));
    const a = setInterval(() => void load(), 30_000);
    const b = setInterval(() => setNow(Date.now()), 500);
    return () => {
      clearInterval(a);
      clearInterval(b);
    };
  }, [load]);

  if (!data) return <div className="os-wrap">{error ? <p className="os-alert" role="alert">{error}</p> : <p className="os-muted">Loading…</p>}</div>;
  const t = data.today;
  const f = t.focus;
  const remaining = !f ? 0 : f.status === "paused" ? f.remainingSeconds : Math.max(0, f.remainingSeconds - Math.floor((now - data.at) / 1000));
  const task = t.tasks.find((x) => x.title.slice(0, 40) === data.state.task?.title) ?? null;
  const active = tokens.filter((k) => !k.revokedAt);

  const create = async () => {
    try {
      const r = await osRequest<{ token: string; tokens: DeviceToken[] }>("/api/os/device-tokens", { body: { label, canControl: control } });
      setFresh(r.token);
      setTokens(r.tokens);
      setLabel("");
      setControl(false);
      setError("");
    } catch (e) {
      setError(message(e));
    }
  };

  return (
    <div className="os-wrap">
      <header className="os-head">
        <h1>Device Studio</h1>
        <span className="os-chip warn">No hardware connected</span>
      </header>
      {error && <p className="os-alert" role="alert">{error}</p>}
      <p className="os-note" style={{ marginBottom: 12 }}>
        Everything here works without the board. The picture is a simulation drawn from the same answer a real ESP32 would receive later. Nothing on this page flashes or connects to hardware.
      </p>
      <div className="os-grid">
        <div className="os-col">
          <WorldSimulator
            real={{ world: data.state.world, minute: data.state.time.hour * 60 + data.state.time.minute, pet: data.state.pet, focusRunning: data.state.focus?.status === "running", remaining, weather: data.state.weather, score: data.state.score, vision: data.state.vision ?? null, companion: data.state.agents[0]?.say ?? null }}
            task={data.state.task?.title ?? null}
          />
          <WeatherControl onChange={() => void load()} />
          <section className="os-card" aria-label="The answer a device would get">
            <h2>What the device would receive (version {data.state.version})</h2>
            <pre style={{ overflow: "auto", fontSize: 12, background: "#101215", padding: 10, borderRadius: 8 }}>{JSON.stringify(data.state, null, 2)}</pre>
            <p className="os-note">About {JSON.stringify(data.state).length} bytes. No context, no memories, no window titles, no amounts of money. Refreshes every 30 seconds.</p>
          </section>
          <section className="os-card" aria-label="Contract">
            <h2>The contract</h2>
            <ul className="os-list">{FIELDS.map(([k, v]) => <li key={k} className="os-item"><code style={{ minWidth: 150 }}>{k}</code><span className="grow os-muted">{v}</span></li>)}</ul>
            <p className="os-note" style={{ marginTop: 6 }}>Full write-up: docs/life-os/DEVICE_CONTRACT.md</p>
          </section>
          <section className="os-card" aria-label="Device tokens">
            <h2>Device tokens (for later)</h2>
            <p className="os-note">A token lets one device read the answer above. If you tick the box it can also press three buttons: start/pause/resume focus, stop, and mark the shown task done. It cannot read your context or activity, or do anything else, and you can revoke it any time. Only a hash is stored here.</p>
            {fresh && (
              <div className="os-alert" style={{ borderColor: "var(--amber)", color: "var(--amber)", marginTop: 8 }} role="status">
                Copy this now. It is shown once: <code style={{ wordBreak: "break-all" }}>{fresh}</code>
                <br /><button className="os-btn" onClick={() => setFresh(null)}>I have saved it</button>
              </div>
            )}
            <ul className="os-list" style={{ margin: "8px 0" }}>
              {tokens.map((k) => (
                <li key={k.id} className={`os-item${k.revokedAt ? " os-off" : ""}`}>
                  <span className="grow">{k.label} <span className="os-note">{k.prefix}… · {k.canControl ? "buttons control the app" : "read-only"} · {k.revokedAt ? "revoked" : k.lastUsedAt ? `last used ${new Date(k.lastUsedAt).toLocaleString()}` : "never used"}</span></span>
                  {!k.revokedAt && <button className="os-btn danger" onClick={() => osRequest<{ tokens: DeviceToken[] }>(`/api/os/device-tokens/${k.id}`, { method: "DELETE" }).then((r) => setTokens(r.tokens), (e) => setError(message(e)))}>Revoke</button>}
                </li>
              ))}
              {tokens.length === 0 && <li className="os-muted">No tokens. You do not need one until you connect a board.</li>}
            </ul>
            <form className="os-row" onSubmit={(e) => { e.preventDefault(); void create(); }}>
              <input value={label} maxLength={40} placeholder="Name, e.g. Desk board" aria-label="Token name" onChange={(e) => setLabel(e.target.value)} />
              <label className="os-row"><input type="checkbox" checked={control} onChange={(e) => setControl(e.target.checked)} /> let the buttons control the app</label>
              <button className="os-btn" disabled={!label.trim() || active.length >= 5}>Create token</button>
            </form>
          </section>
        </div>
        <aside className="os-col" aria-label="Virtual device">
          <VirtualDevice
            view={{ today: t, remainingSeconds: remaining, plannedSeconds: f?.plannedSeconds ?? 0, taskTitle: task?.title ?? data.state.task?.title ?? null, taskPillar: data.state.task?.pillar ?? null, celebrating: false }}
            actions={{ next: noop, stop: noop, toggle: noop, complete: noop }}
          />
        </aside>
      </div>
    </div>
  );
}
