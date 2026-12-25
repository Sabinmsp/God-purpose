"use client";

import { useEffect, useRef, useState } from "react";
import { useScene } from "@/client/scene";
import { useGame, useGameState } from "@/client/store";
import { play } from "@/game/audio";
import { bridge, touchInput, type Focus } from "@/game/bridge";
import { nextSteps } from "@/lib/shared/brief";
import { PILLAR_META } from "@/lib/shared/pillars";
import { TowerNav } from "./TowerNav";
import { PillarIcon } from "./PixelIcon";
import { useBusy } from "./ui";

/**
 * Everything drawn over the world, kept to what you need while walking: the
 * next mission, the Menu, and one button for the thing you are standing at.
 * Anything else belongs in the Menu, not here.
 */
export function Hud() {
  const scene = useScene();
  const touch = useTouch();
  const [map, setMap] = useState(false);
  useEffect(() => bridge.on("map-view", setMap), []);
  // Kept here rather than in the button: the game only says when it changes, and the map hides the button for a while.
  const [focus, setFocus] = useState<Focus | null>(null);
  useEffect(() => bridge.on("focus", setFocus), []);
  return (
    <>
      <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex flex-col items-start gap-2.5 pt-[env(safe-area-inset-top)] md:inset-x-4 md:top-4">
        <div className="flex w-full items-stretch justify-between gap-2">
          <NextMission />
          <MenuButton />
        </div>
        {scene && scene !== "village" && (
          <button className="px-btn secondary pointer-events-auto" onClick={() => (play("door"), bridge.emit("go", "village"))} data-testid="to-village">
            ← Village
          </button>
        )}
      </div>
      {scene === "rooms" ? (
        <TowerNav />
      ) : map ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-[calc(2.5rem+env(safe-area-inset-bottom))] z-20 flex justify-center">
          <button className="px-btn pointer-events-auto !px-5 !py-3 text-lg" onClick={() => (play("click"), bridge.emit("toggle-map"))} data-testid="close-map">
            Close map
          </button>
        </div>
      ) : (
        <>
          {touch && <Joystick />}
          {focus && <ActionButton focus={focus} touch={touch} />}
        </>
      )}
    </>
  );
}

/** One line at the top: what to do next in real life, and a button to say it is done. Tap it for the whole list. */
function NextMission() {
  const s = useGameState();
  const { act, openPanel, toast } = useGame();
  const { busy, run } = useBusy();
  const q = s.today.fourWins ? undefined : nextSteps(s)[0];
  return (
    <section
      className="px-panel pointer-events-auto flex min-w-0 flex-1 items-center gap-2 !rounded-md py-2 pl-3 pr-2.5 md:max-w-md"
      aria-label="Next mission"
      data-testid="next-mission"
    >
      <button className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={() => (play("click"), openPanel("quests"))} title="See today's missions">
        {/* On a narrow phone the words need the room more than the picture does. */}
        {q && (
          <span className="shrink-0 max-[379px]:hidden">
            <PillarIcon p={q.pillar} size={24} />
          </span>
        )}
        <span className="min-w-0">
          <span className="block text-[11px] leading-tight text-cream-dim">{q ? "Next mission" : "Today"}</span>
          <span className="line-clamp-2 text-[15px] font-semibold leading-tight md:text-base">{q ? q.title : s.today.fourWins ? "All four wins done 🌿" : "Nothing left to do 🌿"}</span>
        </span>
      </button>
      {q &&
        (q.autoOnly ? (
          // Finished by writing it down (a workout, a journal entry), so the button goes to where you do that.
          <button className="px-btn small shrink-0" onClick={() => (play("click"), openPanel(q.pillar))} aria-label={`Open ${q.title}`}>
            Open
          </button>
        ) : (
          <button
            className="px-btn small shrink-0"
            disabled={busy}
            aria-label={`Mark ${q.title} done`}
            onClick={() =>
              run(async () => {
                play("click");
                const events = await act("/api/quests/complete", { dailyQuestId: q.id });
                // It sits right under the thumb, so a wrong tap has to be easy to take back.
                if (events)
                  toast({
                    kind: "info",
                    title: `Done: ${q.title}`,
                    color: PILLAR_META[q.pillar].color,
                    action: { label: "Undo", run: () => void act("/api/quests/undo", { dailyQuestId: q.id }) },
                  });
              })
            }
          >
            ✓ Done
          </button>
        ))}
    </section>
  );
}

function MenuButton() {
  const { openPanel } = useGame();
  return (
    <button className="px-btn secondary pointer-events-auto shrink-0 !rounded-md md:!px-5" onClick={() => (play("click"), openPanel("menu"))} data-testid="open-menu">
      <span aria-hidden>☰</span> Menu
    </button>
  );
}

/** What you can do where you are standing (enter, open, talk). There is no button when nothing is near. */
function ActionButton({ focus, touch }: { focus: Focus; touch: boolean }) {
  const { panel, dialog } = useGame();
  if (panel || dialog) return null;
  return (
    <div
      className={`pointer-events-none absolute z-20 flex ${
        touch ? "bottom-[calc(3rem+env(safe-area-inset-bottom))] right-4 max-w-[calc(100%-12rem)] justify-end" : "inset-x-0 bottom-10 justify-center"
      }`}
    >
      <button
        className={`font-pixel pointer-events-auto anim-pop ${touch ? "px-btn min-h-16 text-left text-lg leading-tight" : "px-panel flex items-center gap-2 !rounded-md px-3 py-2 text-lg"}`}
        onClick={() => bridge.emit("interact")}
        data-testid="focus-prompt"
      >
        {!touch && <kbd className="rounded border-2 border-[#04061a] bg-gold px-1.5 text-sm text-[#2a1a05]">E</kbd>}
        <span>
          {focus.verb} <span className={touch ? "" : "text-gold"}>{focus.label}</span>
        </span>
      </button>
    </div>
  );
}

/** Whether this screen is used with fingers. The HUD only mounts once the state is in, so reading window here is safe. */
function useTouch() {
  const isTouch = () => window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768;
  const [touch, setTouch] = useState(isTouch);
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const on = () => setTouch(isTouch());
    mq.addEventListener("change", on);
    window.addEventListener("resize", on);
    return () => {
      mq.removeEventListener("change", on);
      window.removeEventListener("resize", on);
    };
  }, []);
  return touch;
}

/** How far the knob travels, in pixels. */
const REACH = 44;

function Joystick() {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const steer = (x: number, y: number) => {
    setKnob({ x, y });
    touchInput.x = x / REACH;
    touchInput.y = y / REACH;
  };
  const move = (e: React.PointerEvent) => {
    const r = base.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    const k = Math.min(1, REACH / Math.max(1, Math.hypot(dx, dy)));
    steer(dx * k, dy * k);
  };
  // Opening the map takes the joystick away; let go of it so the character stops.
  useEffect(
    () => () => {
      touchInput.x = 0;
      touchInput.y = 0;
    },
    [],
  );
  return (
    <div
      ref={base}
      className="absolute bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-6 z-20 grid h-32 w-32 touch-none place-items-center rounded-full border-4 border-[#04061a] bg-navy-900/60"
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => e.buttons && move(e)}
      onPointerUp={() => steer(0, 0)}
      onPointerCancel={() => steer(0, 0)}
      aria-label="Movement joystick"
      role="slider"
      aria-valuenow={0}
      data-testid="joystick"
    >
      <div className="h-14 w-14 rounded-full border-4 border-[#04061a] bg-gold/90 shadow-[inset_-3px_-4px_0_var(--gold-dark)]" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
