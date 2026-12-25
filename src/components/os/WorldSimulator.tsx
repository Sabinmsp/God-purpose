"use client";

import { useEffect, useRef, useState } from "react";
import type { PetState } from "@/lib/shared/lifeos/score";
import { UNLOCK, UNLOCK_NAMES, type UnlockName, type WorldAct, type WorldV1 } from "@/lib/shared/lifeos/world";
import { WorldScene, type SceneInput } from "./worldScene";
import type { DogState } from "./journey/dogFsm";
import { seedFromDate, hash32 } from "./journey/rng";
import { BIOMES, BIOME_NAME, seasonOfMonth, type Biome, type Season } from "./journey/worldGen";
import { describe, type WeatherV1 } from "@/lib/shared/lifeos/weather";
import { FACTORS, FACTOR_IDS, type FactorId } from "@/lib/shared/lifeos/purpose";
import { VISION, goalsOf, type VisionV1 } from "@/lib/shared/lifeos/vision";

const IDLE_SECONDS = 10; // the board goes to the world after this long without a button press
const ACTS: WorldAct[] = ["idle", "coding", "reading", "exercise", "reflect", "sleep"];
const DOG_STATES: DogState[] = ["walk", "run", "sit", "play", "chase", "stretch", "sleep", "celebrate", "rest"];
/** Pretend weather for testing every environment without waiting for it. Darwin-like sun times (06:00 / 18:45). */
const SUN = { sunrise: 6 * 60, sunset: 18 * 60 + 45 };
const WEATHERS = {
  sunny: { label: "Sunny", w: { tempC: 33, cloud: 10, rain: 0, storm: false, windKmh: 8, windDir: 90 } },
  cloudy: { label: "Cloudy", w: { tempC: 29, cloud: 85, rain: 0, storm: false, windKmh: 12, windDir: 90 } },
  light: { label: "Light rain", w: { tempC: 27, cloud: 90, rain: 1, storm: false, windKmh: 12, windDir: 90 } },
  heavy: { label: "Heavy rain", w: { tempC: 26, cloud: 100, rain: 2, storm: false, windKmh: 22, windDir: 90 } },
  storm: { label: "Thunderstorm", w: { tempC: 25, cloud: 100, rain: 2, storm: true, windKmh: 32, windDir: 90 } },
  windy: { label: "Windy", w: { tempC: 30, cloud: 40, rain: 0, storm: false, windKmh: 45, windDir: 270 } },
} as const;
type Kind = keyof typeof WEATHERS;
/** A date ("2026-12-17") or any word becomes a seed number: the same text always gives the same world. */
function seedOf(text: string): number {
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return seedFromDate(text);
  let h = 7;
  for (let i = 0; i < text.length; i++) h = hash32(h, text.charCodeAt(i), i);
  return h;
}
/** Little Darwin shortcuts: each sets the weather, the time of day (and for the dry season, the season) in one click. */
const DARWIN: { label: string; kind: Kind; minute: number; season?: Season; place?: Biome | "auto" }[] = [
  { label: "Tropical rain", kind: "heavy", minute: 15 * 60 + 30, season: "wet" },
  { label: "Thunderstorm", kind: "storm", minute: 16 * 60 + 40, season: "wet" },
  { label: "Mindil Beach sunset", kind: "sunny", minute: 18 * 60 + 25, place: "mindil" },
  { label: "Dry season day", kind: "sunny", minute: 11 * 60, season: "dry" },
  { label: "Darwin at night", kind: "cloudy", minute: 22 * 60 },
];
const PRESETS: [string, number][] = [["Sunrise", SUN.sunrise + 5], ["Morning", 9 * 60], ["Afternoon", 14 * 60], ["Sunset", SUN.sunset - 10], ["Night", SUN.sunset + 150]];
const UNLOCK_WHY: Record<UnlockName, string> = {
  ball: "complete a focus session",
  accessory: "complete Four Wins once",
  books: "win Mental on 5 days",
  tree: "be active on 5 of the last 7 days",
  macbook: "fill the MacBook vault",
  graduation: "save the tuition target",
  chest: "save any money",
  desk: "complete 20 focus sessions (board only)",
  car: "fill the Car vault (board only)",
};

/** The same scene the board draws, with every state and event available as a switch. */
export default function WorldSimulator({ real, task }: { real: { world: WorldV1; minute: number; pet: PetState; focusRunning: boolean; remaining: number; weather: WeatherV1 | null; score: number | null; vision?: VisionV1 | null; companion?: string | null } | null; task: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [useReal, setUseReal] = useState(false);
  const [minute, setMinute] = useState(8 * 60);
  const [act, setAct] = useState<WorldAct>("idle");
  const [pet, setPet] = useState<PetState>("idle");
  const [unlocks, setUnlocks] = useState(UNLOCK.ball | UNLOCK.chest);
  const [home, setHome] = useState<0 | 1 | 2>(0);
  const [xp, setXp] = useState(0);
  const [coin, setCoin] = useState(false);
  const [celebrateUntil, setCelebrateUntil] = useState(0);
  const [seedText, setSeedText] = useState("2026-12-17");
  const [kind, setKind] = useState<Kind>("sunny");
  const [temp, setTemp] = useState<number | null>(null); // null = the preset's own
  const [wind, setWind] = useState<number | null>(null);
  const [windDir, setWindDir] = useState<number | null>(null);
  const [stale, setStale] = useState(false);
  const [noData, setNoData] = useState(false);
  const [biome, setBiome] = useState<Biome | "auto">("auto");
  const [seasonSel, setSeasonSel] = useState<Season | "auto">("auto");
  /** Which weather is on the screen: the real reading from Open-Meteo, or a pretend one. Never mixed up. */
  const [source, setSource] = useState<"actual" | "simulated">("simulated");
  const [mode, setMode] = useState<"world" | "dashboard">("dashboard");
  const lastPress = useRef(0);
  /** The living vision board: which of your purposes appear as scenery (pretend ones here), and a pretend reminder. */
  const [visionOn, setVisionOn] = useState(true);
  const [pretendGoals, setPretendGoals] = useState<FactorId[]>([...FACTOR_IDS]);
  const [pretendFocus, setPretendFocus] = useState<FactorId>("macbook");
  const [pretendPhase, setPretendPhase] = useState<"remember" | "next">("remember");

  const live = useRef<SceneInput | null>(null);
  const scene = useRef(new WorldScene());
  const modeRef = useRef(mode);

  const build = (nowMs: number): SceneInput => {
    const season: Season = seasonSel === "auto" ? seasonOfMonth(new Date().getMonth() + 1) : seasonSel;
    if (useReal && real) {
      const rv = real.vision;
      const vision = rv ? { goals: goalsOf(rv.goals), focus: rv.focus !== null ? FACTOR_IDS[rv.focus] : null, line: rv.focus !== null ? real.companion ?? null : null } : null;
      return { minute: real.minute, act: real.world.act, unlocks: real.world.unlocks, home: real.world.home, xp: real.world.xp, pet: real.pet, celebrating: celebrateUntil > nowMs, coin: real.world.coin, task, focusRunning: real.focusRunning, remaining: real.remaining, seed: seedOf(seedText), weather: real.weather, score: real.score, goal: real.world.goal, season, simulated: false, biome, vision };
    }
    const running = act !== "idle" && act !== "sleep";
    const base = WEATHERS[kind].w;
    const actual = source === "actual" && real?.weather ? real.weather : null;
    const pretend: WeatherV1 | null = actual ?? (noData ? null : { ...base, tempC: temp ?? base.tempC, windKmh: wind ?? base.windKmh, windDir: windDir ?? base.windDir, ...SUN, ageMin: stale ? 75 : 3, stale });
    const def = FACTORS.find((f) => f.id === pretendFocus);
    const pretendLine = def ? (pretendPhase === "remember" ? def.say : `Next: ${def.action.minutes} min on it`.slice(0, 34)) : null;
    const vision = visionOn && pretendGoals.length > 0 ? { goals: pretendGoals, focus: pet === "grumpy" && pretendGoals.includes(pretendFocus) ? pretendFocus : null, line: pet === "grumpy" ? pretendLine : null } : null;
    return { minute, act, unlocks, home, xp, pet: act === "sleep" ? "sleeping" : pet, celebrating: celebrateUntil > nowMs, coin, task: task ?? "Code for 60 minutes", focusRunning: running, remaining: 25 * 60 - 7 * 60, seed: seedOf(seedText), weather: pretend, score: 72, goal: 15, season, simulated: actual === null, biome, vision };
  };

  useEffect(() => {
    live.current = build(Date.now());
  });
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // The 10 second rule: only a button press counts, never what the computer is doing.
  useEffect(() => {
    const id = setInterval(() => {
      if (modeRef.current === "dashboard" && performance.now() - lastPress.current > IDLE_SECONDS * 1000) setMode("world");
    }, 250);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    lastPress.current = performance.now();
  }, []);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0, drawn = 0;
    const loop = (t: number) => {
      frame = requestAnimationFrame(loop);
      if (t - drawn < 50) return;
      drawn = t;
      ctx.setTransform(3, 0, 0, 3, 0, 0);
      const s = live.current;
      if (!s) return;
      if (modeRef.current === "world") scene.current.draw(ctx, { ...s, celebrating: s.celebrating }, t, still);
      else drawDashboard(ctx, s, Math.max(0, IDLE_SECONDS - Math.floor((t - lastPress.current) / 1000)));
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);

  /** A button press: wakes the dashboard and does nothing else (the same rule as the board). */
  const press = (label: string, at: number) => {
    lastPress.current = at;
    setLog((l) => [mode === "world" ? `${label}: woke the dashboard, nothing else happened` : `${label}: on the dashboard`, ...l].slice(0, 4));
    setMode("dashboard");
  };
  const [log, setLog] = useState<string[]>([]);
  const toggle = (name: UnlockName) => setUnlocks((u) => u ^ UNLOCK[name]);
  const disabled = useReal && real !== null;
  const realWx = real?.weather ?? null;
  const banner = useReal || (source === "actual" && realWx)
    ? realWx
      ? `ACTUAL weather: ${describe(realWx)}, ${realWx.stale ? "OLD" : `${realWx.ageMin} min old`} (Open-Meteo, Darwin)`
      : "ACTUAL weather: none yet (calm and clear)"
    : "SIMULATED weather: pretend, not what is outside";

  return (
    <section className="os-card" aria-label="Living World simulator">
      <h2>Living World simulator</h2>
      <p className="os-note">
        After {IDLE_SECONDS} seconds without a button press the dashboard gives way to your little world. Press either button and you are back on the dashboard, and that press does nothing else.
      </p>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div>
          <div className="os-note" role="status" style={{ marginBottom: 4, fontWeight: 600, color: useReal || source === "actual" ? "#2f7d5b" : "#b3478f" }}>{banner}</div>
          <canvas ref={canvas} width={405} height={720} style={{ background: "#000", borderRadius: 8, maxWidth: "100%", imageRendering: "pixelated" }} role="img" aria-label={`Virtual board in ${mode} mode`} />
          <div className="os-row" style={{ marginTop: 6 }}>
            <button type="button" className="os-btn" onClick={(e) => press("Left button", e.timeStamp)}>Left button</button>
            <button type="button" className="os-btn" onClick={(e) => press("Right button", e.timeStamp)}>Right button</button>
          </div>
          <ul className="os-note" style={{ margin: "6px 0 0", paddingLeft: 16 }} aria-live="polite">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
        <div style={{ flex: 1, minWidth: 220, display: "grid", gap: 10 }}>
          <label className="os-row">
            <input type="checkbox" checked={useReal} disabled={!real} onChange={(e) => setUseReal(e.target.checked)} /> Use my real data (what the board gets)
          </label>
          <div>
            <div className="os-note">The world (a seed always makes the same landscape)</div>
            <div className="os-row">
              <input aria-label="World seed" value={seedText} onChange={(e) => setSeedText(e.target.value.slice(0, 24))} style={{ width: 130 }} />
              <button type="button" className="os-btn" onClick={() => setSeedText(String(Math.floor(Math.random() * 99999)))}>New world</button>
            </div>

            <div className="os-row">
              <span className="os-note">place</span>
              {(["auto", ...BIOMES] as const).map((b) => <button key={b} type="button" className={`os-btn${biome === b ? " on" : ""}`} aria-pressed={biome === b} onClick={() => setBiome(b)}>{b === "auto" ? "auto (journey)" : BIOME_NAME[b]}</button>)}
            </div>
            <div className="os-row">
              <span className="os-note">season</span>
              {(["auto", "wet", "dry"] as const).map((x) => <button key={x} type="button" className={`os-btn${seasonSel === x ? " on" : ""}`} aria-pressed={seasonSel === x} onClick={() => setSeasonSel(x)}>{x === "auto" ? "auto (this month)" : x === "wet" ? "Wet (Nov-Apr)" : "Dry (May-Oct)"}</button>)}
            </div>
            <div className="os-note">Little Darwin shortcuts (pretend weather)</div>
            <div className="os-row">
              <button type="button" className={`os-btn${source === "actual" ? " on" : ""}`} disabled={!realWx} aria-pressed={source === "actual"} onClick={() => { setSource("actual"); setUseReal(false); if (real) setMinute(real.minute); }}>Current weather snapshot</button>
              {DARWIN.map((d) => <button key={d.label} type="button" className="os-btn" onClick={() => { setSource("simulated"); setKind(d.kind); setTemp(null); setWind(null); setWindDir(null); setStale(false); setNoData(false); setMinute(d.minute); if (d.season) setSeasonSel(d.season); if (d.place) setBiome(d.place); }}>{d.label}</button>)}
            </div>
            <div className="os-note">Make the dog do something</div>
            <div className="os-row">
              {DOG_STATES.map((d) => <button key={d} type="button" className="os-btn" onClick={() => scene.current.force(d, performance.now())}>{d}</button>)}
              <button type="button" className="os-btn" onClick={() => scene.current.goCamp()}>go to camp now</button>
              <button type="button" className="os-btn" onClick={() => scene.current.spawnBirds(performance.now())}>birds</button>
              <button type="button" className="os-btn" onClick={() => scene.current.spawnButterfly(performance.now())}>butterfly</button>
            </div>
          </div>
          <fieldset disabled={disabled} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 10 }}>
            <div>
              <div className="os-note">Pretend weather outside (real weather comes from Open-Meteo through the app; this tests every case without waiting)</div>
              <div className="os-row">
                {(Object.keys(WEATHERS) as Kind[]).map((k) => <button key={k} type="button" className={`os-btn${kind === k ? " on" : ""}`} aria-pressed={kind === k} onClick={() => { setSource("simulated"); setKind(k); setTemp(null); setWind(null); setWindDir(null); }}>{WEATHERS[k].label}</button>)}
              </div>
              <label className="os-note" htmlFor="ws-temp">Temperature: {temp ?? WEATHERS[kind].w.tempC}C</label>
              <input id="ws-temp" type="range" min={-5} max={50} value={temp ?? WEATHERS[kind].w.tempC} onChange={(e) => setTemp(Number(e.target.value))} style={{ width: "100%" }} />
              <label className="os-note" htmlFor="ws-wind">Wind: {wind ?? WEATHERS[kind].w.windKmh} km/h, from the {(windDir ?? WEATHERS[kind].w.windDir) === 270 ? "west (blows right)" : "east (blows left)"}</label>
              <input id="ws-wind" type="range" min={0} max={60} value={wind ?? WEATHERS[kind].w.windKmh} onChange={(e) => setWind(Number(e.target.value))} style={{ width: "100%" }} />
              <div className="os-row">
                <button type="button" className="os-btn" onClick={() => setWindDir(270)}>wind from west</button>
                <button type="button" className="os-btn" onClick={() => setWindDir(90)}>wind from east</button>
                <label className="os-row"><input type="checkbox" checked={stale} onChange={(e) => setStale(e.target.checked)} /> data is old (stale)</label>
                <label className="os-row"><input type="checkbox" checked={noData} onChange={(e) => setNoData(e.target.checked)} /> no weather data</label>
              </div>
              <div className="os-note">Now: {noData ? "no data (calm, clear, header shows --)" : describe({ ...WEATHERS[kind].w, tempC: 0, ...SUN, ageMin: 0, stale: false, windKmh: wind ?? WEATHERS[kind].w.windKmh })}. Sunrise 06:00, sunset 18:45.</div>
            </div>
            <div>
              <label className="os-note" htmlFor="ws-time">Time of day: {String(Math.floor(minute / 60)).padStart(2, "0")}:{String(minute % 60).padStart(2, "0")}</label>
              <input id="ws-time" type="range" min={0} max={1439} step={10} value={minute} onChange={(e) => setMinute(Number(e.target.value))} style={{ width: "100%" }} />
              <div className="os-row">{PRESETS.map(([n, m]) => <button key={n} type="button" className="os-btn" onClick={() => setMinute(m)}>{n}</button>)}</div>
            </div>
            <div>
              <div className="os-note">What mini-you is doing (a running focus session)</div>
              <div className="os-row">{ACTS.map((a) => <button key={a} type="button" className={`os-btn${act === a ? " on" : ""}`} aria-pressed={act === a} onClick={() => setAct(a)}>{a}</button>)}</div>
            </div>
            <div>
              <div className="os-note">The dog</div>
              <div className="os-row">
                <button type="button" className={`os-btn${pet === "idle" ? " on" : ""}`} onClick={() => setPet("idle")}>calm</button>
                <button type="button" className={`os-btn${pet === "happy" ? " on" : ""}`} onClick={() => setPet("happy")}>happy</button>
                <button type="button" className={`os-btn${pet === "grumpy" ? " on" : ""}`} onClick={() => setPet("grumpy")}>distracted (grumpy)</button>
              </div>
            </div>
            <div>
              <div className="os-note">Vision board (your purposes appear as scenery now and then; pretend ones here, your real ones in &quot;real data&quot;)</div>
              <label className="os-row"><input type="checkbox" checked={visionOn} onChange={(e) => setVisionOn(e.target.checked)} /> show the vision board</label>
              <div className="os-row">
                {FACTOR_IDS.map((id) => (
                  <button key={id} type="button" className={`os-btn${pretendGoals.includes(id) ? " on" : ""}`} aria-pressed={pretendGoals.includes(id)} onClick={() => setPretendGoals((g) => (g.includes(id) ? g.filter((x) => x !== id) : [...g, id]))}>{VISION[id].scenery}</button>
                ))}
              </div>
              <div className="os-note">When the dog is distracted (grumpy) the reminder is about:</div>
              <div className="os-row">
                {FACTOR_IDS.map((id) => <button key={id} type="button" className={`os-btn${pretendFocus === id ? " on" : ""}`} aria-pressed={pretendFocus === id} onClick={() => { setPretendFocus(id); setPet("grumpy"); }}>{id}</button>)}
                <button type="button" className={`os-btn${pretendPhase === "remember" ? " on" : ""}`} onClick={() => setPretendPhase("remember")}>why</button>
                <button type="button" className={`os-btn${pretendPhase === "next" ? " on" : ""}`} onClick={() => setPretendPhase("next")}>next step</button>
              </div>
            </div>
            <div>
              <div className="os-note">Events</div>
              <div className="os-row">
                <button type="button" className="os-btn" onClick={() => { setCelebrateUntil(Date.now() + 6000); setXp((x) => x + 25); }}>Complete a task</button>
                <button type="button" className="os-btn" onClick={() => { setCoin(false); setTimeout(() => setCoin(true), 50); setUnlocks((u) => u | UNLOCK.chest); }}>Save money (coin)</button>
              </div>
            </div>
            <div>
              <div className="os-note">Unlocks (each needs something real)</div>
              {UNLOCK_NAMES.map((n) => (
                <label key={n} className="os-row"><input type="checkbox" checked={Boolean(unlocks & UNLOCK[n])} onChange={() => toggle(n)} /> {n} <span className="os-note">· {UNLOCK_WHY[n]}</span></label>
              ))}
              <label className="os-row"><input type="checkbox" checked={home === 1} onChange={(e) => setHome(e.target.checked ? 1 : 0)} /> cabin instead of tent <span className="os-note">· save A$500</span></label>
            </div>
          </fieldset>
        </div>
      </div>
    </section>
  );
}

function drawDashboard(ctx: CanvasRenderingContext2D, s: SceneInput, secondsLeft: number) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 135, 240);
  ctx.font = "bold 10px ui-monospace, Menlo, monospace";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#6ee6b4";
  ctx.fillText(`${s.xp} XP today`, 6, 16);
  ctx.fillStyle = "#e8e8e8";
  ctx.fillText(s.task ?? "All done today", 6, 40);
  if (s.focusRunning) {
    ctx.font = "bold 22px ui-monospace, Menlo, monospace";
    ctx.fillStyle = "#6ee6b4";
    const m = Math.floor(s.remaining / 60), sec = s.remaining % 60;
    ctx.fillText(`${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`, 6, 80);
  }
  ctx.font = "9px ui-monospace, Menlo, monospace";
  ctx.fillStyle = "#8c8c8c";
  ctx.fillText("(dashboard: tasks, timer,", 6, 140);
  ctx.fillText("agent tips, buttons)", 6, 152);
  ctx.fillStyle = "#6ee6b4";
  ctx.fillText(`world in ${secondsLeft}s`, 6, 190);
  ctx.fillStyle = "#8c8c8c";
  ctx.fillText("any button press resets", 6, 204);
}
