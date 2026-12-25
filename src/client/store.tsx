"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ACHIEVEMENTS_BY_KEY } from "@/lib/shared/achievements";
import { DECORATION_NAMES, EVOLUTION } from "@/lib/shared/campaign";
import { PILLAR_META } from "@/lib/shared/pillars";
import type { GameEvent, GameState, MutationResult } from "@/lib/shared/types";
import { UNLOCKS_BY_KEY } from "@/lib/shared/unlocks";
import { play, playCombo, setMusicEnabled, setMuted } from "@/game/audio";
import { bridge, type Dialog, type PanelId } from "@/game/bridge";
import { ApiError, api } from "./api";
import { getView } from "./view";
import { BOSSES } from "@/lib/shared/boss";
import { haptic, HAPTICS } from "./haptics";
import { nextCombo, type Combo } from "./combo";

export interface Toast {
  id: number;
  kind: "xp" | "level" | "unlock" | "achievement" | "info" | "error" | "pr" | "world";
  title: string;
  detail?: string;
  color?: string;
  /** One thing to press on it ("Undo"). A toast with a button stays a little longer. */
  action?: { label: string; run: () => void };
}

interface Store {
  state: GameState | null;
  loading: boolean;
  locked: boolean;
  panel: PanelId | null;
  dialog: Dialog | null;
  toasts: Toast[];
  openPanel: (p: PanelId | null) => void;
  setDialog: (d: Dialog | null) => void;
  act: (path: string, body?: unknown, method?: string) => Promise<GameEvent[] | null>;
  refresh: () => Promise<void>;
  setUnlocked: () => void;
  toast: (t: Omit<Toast, "id">) => void;
  dismissToast: (id: number) => void;
  dismissWelcome: () => void;
  /** Applies a mutation result fetched outside `act` (state + events). */
  applyResult: (res: Pick<MutationResult, "state" | "events">) => GameEvent[];
  /** Set for a few seconds after a complete Four Wins day. */
  celebration: { day: number; total: number } | null;
  /** Set for a moment when missions are ticked back to back (2 or more). */
  combo: { count: number; key: number } | null;
  /** Set for a few seconds after an overall level-up (not shown during a Four Wins celebration). */
  levelUp: { level: number } | null;
}

const Ctx = createContext<Store | null>(null);

export function useGame() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useGame outside GameProvider");
  return s;
}

/** The loaded state; components rendered under <GameReady> can rely on it. */
export function useGameState(): GameState {
  const { state } = useGame();
  if (!state) throw new Error("Game state not loaded");
  return state;
}

let toastId = 0;

/**
 * Toasts for a batch of events. With animations on, an overall level gets its
 * own full-screen moment and, on the Today view, XP floats up from where you
 * tapped, so those toasts are left out; with reduced motion they are the only signal.
 */
function eventToasts(events: GameEvent[], skip: { xp: boolean; overallLevel: boolean }): Omit<Toast, "id">[] {
  const out: Omit<Toast, "id">[] = [];
  for (const e of events) {
    if (skip.xp && e.type === "xp") continue;
    if (skip.overallLevel && e.type === "levelup" && e.pillar === "overall") continue;
    if (e.type === "xp") out.push({ kind: "xp", title: `+${e.amount} ${PILLAR_META[e.pillar].name} XP`, color: PILLAR_META[e.pillar].color });
    if (e.type === "levelup")
      out.push({
        kind: "level",
        title: e.pillar === "overall" ? `Level ${e.level}!` : `${PILLAR_META[e.pillar].name} level ${e.level}!`,
        detail: e.pillar === "overall" ? "Your character grows stronger." : `${PILLAR_META[e.pillar].world} recognises your effort.`,
        color: e.pillar === "overall" ? "#f2c14e" : PILLAR_META[e.pillar].color,
      });
    if (e.type === "unlock") {
      const u = UNLOCKS_BY_KEY[e.key];
      if (u) out.push({ kind: "unlock", title: `Unlocked: ${u.name}`, detail: u.description, color: PILLAR_META[u.pillar].color });
    }
    if (e.type === "achievement") {
      const a = ACHIEVEMENTS_BY_KEY[e.key];
      if (a) out.push({ kind: "achievement", title: `${a.icon} ${a.name}`, detail: a.xp ? `${a.description} +${a.xp} XP` : a.description, color: "#f2c14e" });
    }
    if (e.type === "pr") out.push({ kind: "pr", title: `New personal record!`, detail: `${e.exercise}: ${e.weightKg} kg`, color: "#e0794f" });
    if (e.type === "cap")
      out.push({ kind: "info", title: "Daily XP cap reached", detail: `${PILLAR_META[e.pillar].name} is maxed for today. Rest is progress too.` });
    if (e.type === "decoration")
      out.push({ kind: "world", title: `${PILLAR_META[e.pillar].icon} Your ${DECORATION_NAMES[e.pillar]} grew`, detail: `${e.count} day${e.count === 1 ? "" : "s"} of ${PILLAR_META[e.pillar].name} wins this campaign.`, color: PILLAR_META[e.pillar].color });
    if (e.type === "stage")
      out.push({ kind: "unlock", title: `${PILLAR_META[e.pillar].world} upgraded`, detail: `It is now the ${e.name}.`, color: PILLAR_META[e.pillar].color });
    if (e.type === "evolve") out.push({ kind: "level", title: `You evolved: ${e.title}`, detail: EVOLUTION[e.tier]?.description, color: "#f2c14e" });
  }
  return out;
}

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GameState | null>(null);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [celebration, setCelebration] = useState<{ day: number; total: number } | null>(null);
  const [levelUp, setLevelUp] = useState<{ level: number } | null>(null);
  const [combo, setCombo] = useState<{ count: number; key: number } | null>(null);
  const comboRef = useRef<Combo | null>(null);
  const stateRef = useRef<GameState | null>(null);

  const toast = useCallback((t: Omit<Toast, "id">) => {
    const id = ++toastId;
    setToasts((ts) => [...ts.slice(-4), { ...t, id }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), t.action ? 6000 : t.kind === "level" || t.kind === "unlock" ? 5200 : 3400);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((ts) => ts.filter((x) => x.id !== id)), []);

  const apply = useCallback((s: GameState) => {
    stateRef.current = s;
    setState(s);
    setMuted(s.player.settings.muted);
    setMusicEnabled(s.player.settings.music ?? true);
    bridge.emit("state", s);
  }, []);

  const handleError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (err instanceof ApiError && err.status === 423) {
        setLocked(true);
        return;
      }
      play("error");
      toast({ kind: "error", title: err instanceof Error ? err.message : "Something went wrong" });
    },
    [toast],
  );

  /** Loads the latest state. `quiet` (the automatic refreshes): a dropped connection shows no error, the next try fixes it. */
  const refresh = useCallback(async (quiet = false) => {
    try {
      const { state: s } = await api<{ state: GameState }>(`/api/state${stateRef.current ? "" : "?welcome=1"}`);
      // Only the very first visit is greeted. After that the village opens straight away, and the server just notes the visit.
      const returning = s.welcome && !s.welcome.firstVisit;
      apply(returning ? { ...s, welcome: null } : s);
      if (returning) void api("/api/welcome/ack", { body: {} }).catch(() => {});
      setLocked(false);
    } catch (err) {
      if (!quiet || (err instanceof ApiError && (err.status === 401 || err.status === 423))) handleError(err);
    } finally {
      setLoading(false);
    }
  }, [apply, handleError]);

  /** Applies a server result: new state, then toasts, sounds and world effects for its events. */
  const applyResult = useCallback(
    (res: Pick<MutationResult, "state" | "events">) => {
      const before = stateRef.current?.boss;
      const rewardBefore = stateRef.current?.reward;
      apply(res.state);
      // A run that reaches a step on the reward ladder unlocks that treat (counted from recorded days, never granted).
      const reward = res.state.reward;
      if (rewardBefore && reward && rewardBefore.id === reward.id) {
        const fresh = reward.steps.filter((s) => s.status === "earned" && rewardBefore.steps.find((b) => b.days === s.days)?.status === "locked");
        if (fresh.length) {
          const s = fresh[fresh.length - 1];
          setTimeout(() => {
            toast({ kind: "unlock", title: `Treat unlocked: ${s.label}`, detail: `${s.days} active days in a row. Take it from your Real reward card.`, color: "#f2c14e" });
            play("fanfare");
            haptic(HAPTICS.boss);
          }, 900);
        }
      }
      // The win that beats this week's boss gets its own moment (worked out from recorded wins, like everything else).
      const boss = res.state.boss;
      if (before && boss && before.weekStart === boss.weekStart && !before.beaten && boss.beaten) {
        const b = BOSSES[boss.pillar];
        setTimeout(() => {
          toast({ kind: "unlock", title: `Boss beaten: ${boss.name}`, detail: `${b.defeat} The ${b.trophy} is now on your shelf at home.`, color: PILLAR_META[boss.pillar].color });
          play("fanfare");
          haptic(HAPTICS.boss);
        }, 600);
      }
      const events = res.events ?? [];
      if (events.length) {
        bridge.emit("events", events);
        const reduced = res.state.player.settings.reducedMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const fourWins = events.find((e) => e.type === "fourwins");
        const overall = events.find((e) => e.type === "levelup" && e.pillar === "overall");
        const toasts = eventToasts(events, { xp: !reduced && getView() !== "world", overallLevel: !reduced });
        // A level-up moment gets the screen to itself; the rest of the news follows it.
        if (overall && !fourWins && !reduced) setTimeout(() => toasts.forEach(toast), 3400);
        else toasts.forEach(toast);
        const showLevelUp = (level: number) => {
          setLevelUp({ level });
          setTimeout(() => setLevelUp(null), 3800);
          play("levelup");
        };
        // Missions ticked back to back build a combo (counted from real completions, never rewarded).
        const done = events.filter((e) => e.type === "action").length;
        if (done) {
          const c = nextCombo(comboRef.current, done, Date.now());
          comboRef.current = c;
          if (c.count >= 2) {
            const key = c.at;
            setCombo({ count: c.count, key });
            setTimeout(() => setCombo((cur) => (cur?.key === key ? null : cur)), 2200);
            if (!fourWins) setTimeout(() => playCombo(c.count), 380);
          }
        }
        // A small buzz for every recorded win, a bigger one for a pillar won or a Four Wins day.
        haptic(fourWins ? HAPTICS.fourWins : events.some((e) => e.type === "decoration") ? HAPTICS.win : events.some((e) => e.type === "xp") ? HAPTICS.tick : 0);
        if (fourWins) {
          setCelebration({ day: fourWins.day, total: fourWins.total });
          setTimeout(() => setCelebration(null), 5200);
          play("fanfare");
          // A level reached on the same tap gets its own moment once the celebration ends.
          if (overall && overall.type === "levelup") setTimeout(() => showLevelUp(overall.level), 5400);
        } else if (overall && overall.type === "levelup") {
          showLevelUp(overall.level);
        } else if (events.some((e) => e.type === "levelup" || e.type === "stage")) play("levelup");
        // The first win in a pillar today grows that district.
        else if (events.some((e) => e.type === "decoration")) play("win");
        else if (events.some((e) => e.type === "unlock" || e.type === "achievement")) play("unlock");
        else if (events.some((e) => e.type === "action" && e.pillar === "financial")) play("coin");
        else if (events.some((e) => e.type === "xp")) play("complete");
      }
      return events;
    },
    [apply, toast],
  );

  const act = useCallback(
    async (path: string, body?: unknown, method?: string) => {
      try {
        const res = await api<MutationResult>(path, { body: body ?? (method === "DELETE" ? undefined : {}), method });
        return applyResult(res);
      } catch (err) {
        handleError(err);
        return null;
      }
    },
    [applyResult, handleError],
  );

  const openPanel = useCallback((p: PanelId | null) => {
    setPanel(p);
    if (p) setDialog(null);
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0);
    const offs = [
      bridge.on("open-panel", (p) => openPanel(p)),
      bridge.on("dialog", (d) => setDialog(d)),
      bridge.on("position", (pos) => {
        void api("/api/player/position", { body: pos, keepalive: true }).catch(() => {});
      }),
    ];
    // Pick up changes made elsewhere (the desk board, another device): when the tab comes back, when the phone restores
    // a page it kept in memory, and every 30 s while the page is on screen.
    const onVisible = () => document.visibilityState === "visible" && void refresh(true);
    const onShow = (e: PageTransitionEvent) => e.persisted && void refresh(true);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onShow);
    const tick = setInterval(() => document.visibilityState === "visible" && void refresh(true), 30_000);
    return () => {
      clearTimeout(first);
      offs.forEach((o) => o());
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onShow);
      clearInterval(tick);
    };
  }, [refresh, openPanel]);

  // What else is covering the game, so closing the welcome screen can unpause it at once.
  const otherCovers = useRef(false);
  useEffect(() => {
    otherCovers.current = Boolean(panel || dialog || locked);
    bridge.emit("ui-blocking", Boolean(otherCovers.current || state?.welcome));
  }, [panel, dialog, locked, state?.welcome]);

  const value = useMemo<Store>(
    () => ({
      state,
      loading,
      locked,
      panel,
      dialog,
      toasts,
      openPanel,
      setDialog,
      act,
      refresh,
      setUnlocked: () => setLocked(false),
      toast,
      dismissToast,
      celebration,
      combo,
      levelUp,
      applyResult,
      dismissWelcome: () => {
        if (stateRef.current) apply({ ...stateRef.current, welcome: null });
        // Unpause straight away rather than after the next render, so the first key press counts.
        bridge.emit("ui-blocking", otherCovers.current);
        void api("/api/welcome/ack", { body: {} }).catch(() => {});
      },
    }),
    [state, loading, locked, panel, dialog, toasts, celebration, combo, levelUp, openPanel, act, refresh, toast, dismissToast, apply, applyResult],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
