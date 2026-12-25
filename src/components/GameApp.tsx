"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/client/api";
import { GameProvider, useGame, useGameState, type Toast } from "@/client/store";
import { wantMentor } from "@/client/mentor";
import { useBackCloses } from "@/client/back";
import { useScene } from "@/client/scene";
import { setView, useView } from "@/client/view";
import { play, startMusic } from "@/game/audio";
import { bridge } from "@/game/bridge";
import { PILLARS } from "@/lib/shared/pillars";
import { AltarPanel, FocusPanel } from "./panels/Stations";
import { AiPanel } from "./panels/Ai";
import { JourneyPanel } from "./panels/Journey";
import { AchievementsPanel, GoalsPanel, GuidePanel, ProfilePanel, SettingsPanel } from "./panels/Meta";
import { MindPanel, SanctuaryPanel } from "./panels/MindSpirit";
import { QuestBoardPanel } from "./panels/QuestBoard";
import { StrengthPanel } from "./panels/Strength";
import { StudyPanel } from "./panels/Study";
import { WealthPanel } from "./panels/Wealth";
import { WeeklyPanel } from "./panels/Weekly";
import { Hud } from "./Hud";
import { ComboBurst, FloatingXp, LevelUpMoment, WorldMusic } from "./Juice";
import { MenuPanel } from "./Menu";
import { TodayApp } from "./Today";
import { Portrait } from "./ui";
import { PillarIcon } from "@/components/PixelIcon";
import { PhoneDataPanel } from "./Forecast";
import { RewardPanel } from "./Reward";

export default function GameApp() {
  return (
    <GameProvider>
      <Shell />
    </GameProvider>
  );
}

function Shell() {
  const { state, loading, locked } = useGame();
  useEffect(() => {
    if (!state) return;
    document.documentElement.style.setProperty("--text-scale", String(state.player.settings.textScale));
    document.documentElement.classList.toggle("reduced-motion", state.player.settings.reducedMotion);
  }, [state]);

  const view = useView();
  // The world (and its Phaser canvas) only mounts when it is on screen, so the
  // today view stays light on battery.
  const world = view === "world";
  usePhoneBack(world);

  return (
    <main className="fixed inset-0 flex overflow-hidden bg-navy-950">
      {state && view === "today" ? (
        <TodayApp />
      ) : (
        // Fade only: a transform here would re-anchor the world's fixed pop-ups to this box.
        <div className={`relative min-w-0 flex-1 ${world ? "anim-fade" : ""}`}>
          {world && <GameCanvas />}
          {state && world && (
            <>
              <Hud />
              <AiHost />
            </>
          )}
          {(loading || !state || !view) && !locked && <Loading />}
        </div>
      )}
      {state && <PanelHost />}
      {state && <DialogBox />}
      {state?.welcome && <Welcome />}
      <Celebration />
      <LevelUpMoment />
      <ComboBurst />
      <FloatingXp />
      <WorldMusic />
      <Toasts />
      {locked && <PinLock />}
    </main>
  );
}

/** Back closes a panel or a conversation first, then the map, then leaves the room or the list for the village. */
function usePhoneBack(world: boolean) {
  const { state, panel, dialog, openPanel, setDialog } = useGame();
  const scene = useScene();
  const [map, setMap] = useState(false);
  useEffect(() => bridge.on("map-view", setMap), []);
  const layers: (() => void)[] = [];
  if (state && !world) layers.push(() => setView("world"));
  if (world && scene && scene !== "village") layers.push(() => bridge.emit("go", "village"));
  if (world && map) layers.push(() => bridge.emit("toggle-map"));
  if (panel || dialog) layers.push(() => (panel ? openPanel(null) : setDialog(null)));
  useBackCloses(layers);
}

function Loading() {
  return (
    <div className="absolute inset-0 z-50 grid place-items-center bg-navy-950">
      <div className="text-center">
        <div className="font-pixel text-3xl text-gold anim-shimmer">FOUR WINS</div>
        <div className="font-pixel mt-2 text-cream-dim">Loading your world…</div>
      </div>
    </div>
  );
}

function GameCanvas() {
  const ref = useRef<HTMLDivElement>(null);
  const { state } = useGame();
  const started = useRef(false);
  useEffect(() => {
    if (!state || started.current || !ref.current) return;
    started.current = true;
    let game: { destroy: (b: boolean) => void } | null = null;
    let cancelled = false;
    const el = ref.current;
    // Marks the canvas once a world scene is live (used by e2e tests and for a11y).
    const offReady = bridge.on("ready", () => {
      el.setAttribute("data-ready", "true");
      // Give the world keyboard focus so WASD works without a click first.
      const active = document.activeElement;
      if (!active || active === document.body) el.focus({ preventScroll: true });
    });
    // Mirrors where you are and what has grown in the world (read by e2e tests; harmless otherwise).
    const offScene = bridge.on("scene", (scene) => el.setAttribute("data-scene", scene));
    const offWorld = bridge.on("world", (w) => {
      el.setAttribute("data-decorations", String(w.decorations));
      el.setAttribute("data-lanterns", String(w.lanterns));
      el.setAttribute("data-stages", JSON.stringify(w.stages));
      el.setAttribute("data-marks", JSON.stringify(w.marks));
    });
    // The asset pack sheets are decoded before Phaser draws any texture.
    void Promise.all([import("@/game/createGame"), import("@/game/art/pack").then((m) => m.loadPack())]).then(([{ createGame }]) => {
      if (cancelled || !ref.current) return;
      game = createGame(ref.current);
      if (process.env.NODE_ENV === "development") Object.assign(window, { __fourWins: { game, bridge } });
    });
    return () => {
      cancelled = true;
      offReady();
      offScene();
      offWorld();
      game?.destroy(true);
      bridge.scene = null;
      started.current = false;
    };
    // Start once the first state is in; later states flow through the bridge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(state)]);
  return (
    <div
      ref={ref}
      tabIndex={0}
      className="absolute inset-0 outline-none"
      data-testid="game-canvas"
      aria-label="Four Wins game world. Use WASD or arrow keys to move and E to interact."
      role="application"
      onPointerDown={() => ref.current?.focus({ preventScroll: true })}
    />
  );
}

function PanelHost() {
  const { panel, openPanel } = useGame();
  const close = () => openPanel(null);
  switch (panel) {
    case "menu":
      return <MenuPanel onClose={close} />;
    case "quests":
      return <QuestBoardPanel onClose={close} />;
    case "mental":
      return <MindPanel onClose={close} />;
    case "physical":
      return <StrengthPanel onClose={close} />;
    case "spiritual":
      return <SanctuaryPanel onClose={close} />;
    case "financial":
      return <WealthPanel onClose={close} />;
    case "profile":
      return <ProfilePanel onClose={close} />;
    case "goals":
      return <GoalsPanel onClose={close} />;
    case "achievements":
      return <AchievementsPanel onClose={close} />;
    case "settings":
      return <SettingsPanel onClose={close} />;
    case "journey":
      return <JourneyPanel onClose={close} />;
    case "study":
      return <StudyPanel onClose={close} />;
    case "weekly":
      return <WeeklyPanel onClose={close} />;
    case "reward":
      return <RewardPanel onClose={close} />;
    case "phone":
      return <PhoneDataPanel onClose={close} />;
    case "guide":
      return <GuidePanel onClose={close} />;
    case "focus":
      return <FocusPanel onClose={close} />;
    case "altar":
      return <AltarPanel onClose={close} />;
    default:
      return null;
  }
}

/** Four Wins AI floats beside the player, so it lives inside the world container. */
function AiHost() {
  const { panel, openPanel } = useGame();
  return panel === "ai" ? <AiPanel onClose={() => openPanel(null)} /> : null;
}

function DialogBox() {
  const { dialog } = useGame();
  if (!dialog) return null;
  // A new dialog remounts the box, so it always starts at its first line.
  return <DialogContent key={`${dialog.speaker}|${dialog.lines.join("|")}`} dialog={dialog} />;
}

function DialogContent({ dialog }: { dialog: NonNullable<ReturnType<typeof useGame>["dialog"]> }) {
  const { setDialog, openPanel } = useGame();
  const [i, setI] = useState(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDialog(null);
      if (e.key === "e" || e.key === "E" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (i < dialog.lines.length - 1) setI(i + 1);
        else setDialog(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, i, setDialog]);
  const last = i >= dialog.lines.length - 1;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="px-panel pointer-events-auto w-full max-w-xl p-4 anim-pop" role="dialog" aria-live="polite" aria-label={dialog.speaker}>
        <div className="font-pixel mb-1 text-gold">{dialog.speaker}</div>
        <p className="min-h-12 text-lg leading-snug">{dialog.lines[i]}</p>
        <div className="mt-3 flex items-center justify-end gap-2">
          {dialog.ask && (
            <button className="px-btn" onClick={() => (wantMentor(dialog.ask!.mentor), openPanel("ai"))}>
              {dialog.ask.label}
            </button>
          )}
          {dialog.action && (
            <button className="px-btn" onClick={() => openPanel(dialog.action!.panel)}>
              {dialog.action.label}
            </button>
          )}
          <button className="px-btn secondary" onClick={() => (last ? setDialog(null) : setI(i + 1))} autoFocus>
            {last ? "Close" : "Next ▸"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Which news matters most when only a little can be shown. */
const NEWS: Toast["kind"][] = ["error", "level", "unlock", "pr", "achievement", "world", "xp", "info"];

/** Over the open world: what can be undone, and the biggest piece of news. The rest is in the Menu. */
function overWorld(toasts: Toast[]) {
  const withButton = toasts.filter((t) => t.action).slice(-1);
  // The world itself shows XP rising from the character, so that number needs no sign while there is something else to say.
  const rest = toasts.filter((t) => !t.action && !(withButton.length && t.kind === "xp")).sort((a, b) => NEWS.indexOf(a.kind) - NEWS.indexOf(b.kind));
  return [...withButton, ...rest.slice(0, 1)];
}

function Toasts() {
  const { toasts, dismissToast, panel } = useGame();
  const view = useView();
  // Taking something back also takes back the news about it ("your garden grew").
  const pressed = (run: () => void) => {
    play("click");
    toasts.forEach((t) => dismissToast(t.id));
    run();
  };
  // In the world they sit below the top bar and the way back to the village; over a panel or the Today view at the bottom, clear of what you are reading.
  const place = view === "world" && !panel ? "top-[calc(8.5rem+env(safe-area-inset-top))] flex-col" : "bottom-[calc(4.5rem+env(safe-area-inset-bottom))] flex-col-reverse";
  return (
    <div className={`pointer-events-none fixed inset-x-0 z-50 flex items-center gap-2 px-3 ${place}`} aria-live="polite">
      {(view !== "world" ? toasts.slice(-3) : panel ? toasts : overWorld(toasts)).map((t) => t.action ? (
        <div
          key={t.id}
          className="px-panel pointer-events-auto flex max-w-sm items-center gap-3 py-2 pl-4 pr-2.5 anim-pop"
          style={{ boxShadow: t.color ? `inset 0 -3px 0 ${t.color}, 0 6px 0 #04061a` : undefined }}
        >
          <span className="line-clamp-2 min-w-0 leading-tight">{t.title}</span>
          <button className="px-btn secondary shrink-0" onClick={() => pressed(t.action!.run)} data-testid="toast-undo">
            {t.action.label}
          </button>
        </div>
      ) : (
        <button
          key={t.id}
          onClick={() => dismissToast(t.id)}
          className={`px-panel pointer-events-auto max-w-sm px-4 py-2 text-center anim-pop ${t.kind === "level" ? "!border-gold" : ""}`}
          style={{ boxShadow: t.color ? `inset 0 -3px 0 ${t.color}, 0 6px 0 #04061a` : undefined }}
          data-testid={`toast-${t.kind}`}
        >
          <div className={`font-pixel ${t.kind === "level" ? "text-2xl" : "text-base"}`} style={{ color: t.kind === "error" ? "var(--danger)" : t.color ?? "var(--cream)" }}>
            {t.title}
          </div>
          {t.detail && <div className="text-xs text-cream-dim">{t.detail}</div>}
        </button>
      ))}
    </div>
  );
}

/** The very first visit only: how to walk, and where things are. After that the village opens straight away. */
function Welcome() {
  const s = useGameState();
  const { dismissWelcome } = useGame();
  const touch = window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768;
  const lines = [
    touch ? "Tap where you want to go. Or drag the circle to walk." : "Click where you want to go. Or walk with the arrow keys.",
    `${touch ? "Tap" : "Click"} a building to go inside.`,
    "Your next mission is always at the top. Everything else is in the Menu.",
  ];
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-navy-950/80 p-4 backdrop-blur-sm">
      <div className="px-panel w-full max-w-md p-6 text-center anim-pop" role="dialog" aria-modal="true" aria-labelledby="welcome-title" data-testid="welcome">
        <div className="mx-auto mb-3 w-fit rounded-lg bg-navy-950 p-2">
          <Portrait equipped={s.player.equipped} tier={s.body.physiqueTier} size={96} art={s.player.settings.characterArt} anim="idle-down-0" />
        </div>
        <h2 id="welcome-title" className="font-pixel text-2xl text-gold">
          Welcome, {s.player.name}!
        </h2>
        <ul className="my-4 space-y-2 text-lg leading-snug">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p className="mb-4 text-sm text-cream-dim">Nothing is earned just by logging in. Every win comes from real life.</p>
        <button
          className="px-btn w-full text-lg"
          onClick={() => {
            play("start");
            startMusic();
            dismissWelcome();
          }}
          autoFocus
        >
          Enter the world ▸
        </button>
      </div>
    </div>
  );
}

function PinLock() {
  const { refresh, setUnlocked } = useGame();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const submit = async (value: string) => {
    try {
      await api("/api/auth/unlock", { body: { pin: value } });
      setUnlocked();
      await refresh();
    } catch (err) {
      setPin("");
      setError(err instanceof Error ? err.message : "Wrong PIN");
      if ((err as { status?: number }).status === 401 && /log in/i.test(String((err as Error).message))) window.location.replace("/login");
    }
  };
  const press = (d: string) => {
    const next = (pin + d).slice(0, 8);
    setPin(next);
    setError("");
  };
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-navy-950 p-4">
      <div className="px-panel w-full max-w-xs p-6 text-center">
        <h2 className="font-pixel text-xl text-gold">Session locked</h2>
        <p className="mb-3 text-sm text-cream-dim">Enter your PIN to continue.</p>
        <div className="font-pixel mb-3 h-8 text-2xl tracking-[0.4em]">{"•".repeat(pin.length) || " "}</div>
        {error && <p className="mb-2 text-sm text-danger">{error}</p>}
        <div className="grid grid-cols-3 gap-2">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "✓"].map((k) => (
            <button
              key={k}
              className={`px-btn ${k === "✓" ? "" : "secondary"} !py-3 text-lg`}
              onClick={() => (k === "⌫" ? setPin(pin.slice(0, -1)) : k === "✓" ? pin.length >= 4 && submit(pin) : press(k))}
            >
              {k}
            </button>
          ))}
        </div>
        <a href="/login" className="px-ghost mt-3 inline-block text-xs">
          Use password instead
        </a>
      </div>
    </div>
  );
}

const CONFETTI_COLORS = ["#8f7cf0", "#e0794f", "#5fc4a4", "#f2c14e", "#fff1b0"];

/** Full-screen moment for a complete Four Wins day (fireworks play in the world too). */
function Celebration() {
  const { celebration } = useGame();
  if (!celebration) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[55] overflow-hidden" data-testid="celebration" role="status" aria-live="assertive">
      {Array.from({ length: 36 }, (_, i) => (
        <span
          key={i}
          className="confetti absolute top-[-12px] block h-2.5 w-2"
          style={{
            left: `${(i * 37) % 100}%`,
            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
            animationDelay: `${(i % 9) * 0.18}s`,
            animationDuration: `${2.6 + (i % 5) * 0.35}s`,
          }}
        />
      ))}
      <div className="absolute inset-x-0 top-[22%] flex justify-center px-4">
        <div className="px-panel celebrate-pop px-8 py-5 text-center !border-gold">
          <div className="font-pixel text-4xl text-gold drop-shadow-[0_3px_0_#04061a] sm:text-5xl">FOUR WINS!</div>
          <div className="font-pixel mt-1 text-lg">Day {celebration.day} complete</div>
          <div className="mt-2 flex justify-center gap-2 text-2xl" aria-hidden>
            {PILLARS.map((p) => (
              <PillarIcon key={p} p={p} size={16} />
            ))}
          </div>
          <div className="mt-2 text-sm text-cream-dim">
            Victory lantern #{celebration.total} lit in the plaza
          </div>
        </div>
      </div>
    </div>
  );
}
