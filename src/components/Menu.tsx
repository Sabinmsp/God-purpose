"use client";

import { useScene } from "@/client/scene";
import { useGame } from "@/client/store";
import { setView } from "@/client/view";
import { play } from "@/game/audio";
import { bridge, type PanelId } from "@/game/bridge";
import { PILLARS, PILLAR_META } from "@/lib/shared/pillars";
import { PillarIcon, PixelIcon, type PixelIconName } from "./PixelIcon";
import { ReminderRow } from "./Reminders";
import { Sheet } from "./ui";

/** The rest of the game, for the days you want it. */
const MORE: [PanelId, PixelIconName, string][] = [
  ["profile", "profile", "My character"],
  ["journey", "journey", "75-day journey"],
  ["weekly", "weekly", "Weekly review"],
  ["reward", "trophy", "My reward"],
  ["study", "study", "Notes & quiz"],
  ["achievements", "achievements", "Trophies"],
];

/**
 * The one way from the village to everything else. The short list on top is
 * what most days need; the rest waits under "More", so it reads at a glance.
 */
export function MenuPanel({ onClose }: { onClose: () => void }) {
  const { openPanel } = useGame();
  const scene = useScene();
  const open = (id: PanelId) => (play("click"), openPanel(id));
  /** For things that happen in the world itself: the menu gets out of the way. */
  const inGame = (then: () => void) => {
    play("click");
    onClose();
    then();
  };
  return (
    <Sheet title="Menu" onClose={onClose}>
      <div className="mx-auto max-w-md space-y-2.5" data-testid="menu">
        <Row icon="quests" label="Today's missions" main onClick={() => open("quests")} />
        <div className="grid grid-cols-4 gap-2 py-1">
          {PILLARS.map((p) => (
            <button key={p} className="px-btn secondary flex-col !gap-1.5 !px-1 !py-3 text-xs" onClick={() => open(p)}>
              <PillarIcon p={p} size={28} />
              {PILLAR_META[p].name}
            </button>
          ))}
        </div>
        <Row icon="goals" label="Goals" onClick={() => open("goals")} />
        <Row icon="ai" label="Four Wins AI" onClick={() => open("ai")} />
        {scene === "village" && <Row icon="journey" label="Village map" onClick={() => inGame(() => bridge.emit("toggle-map"))} />}
        {scene !== "rooms" && <Row icon="home" label="Go to a room" onClick={() => inGame(() => bridge.emit("go", "rooms"))} />}
        <Row icon="settings" label="Settings" onClick={() => open("settings")} />
        <ReminderRow />
        <details className="pt-1">
          <summary className="font-pixel cursor-pointer rounded px-2 py-2 text-cream-dim hover:text-cream">More</summary>
          <div className="mt-2 space-y-2.5">
            {MORE.map(([id, icon, label]) => (
              <Row key={id} icon={icon} label={label} onClick={() => open(id)} />
            ))}
            <Row icon="list" label="List view" onClick={() => inGame(() => setView("today"))} />
          </div>
        </details>
      </div>
    </Sheet>
  );
}

function Row({ icon, label, main = false, onClick }: { icon: PixelIconName; label: string; main?: boolean; onClick: () => void }) {
  return (
    <button className={`px-btn w-full !justify-start !gap-3 !px-4 !py-3 text-lg ${main ? "" : "secondary"}`} onClick={onClick}>
      <PixelIcon name={icon} size={24} />
      {label}
    </button>
  );
}
