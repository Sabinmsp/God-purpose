"use client";

import { useSyncExternalStore } from "react";
import { bridge, type SceneName } from "@/game/bridge";

const subscribe = (changed: () => void) => bridge.on("scene", changed);

/** Which place the game is showing right now ("rooms" is the overview of all rooms); null until the game is up. */
export function useScene(): SceneName | "rooms" | null {
  return useSyncExternalStore(subscribe, () => bridge.scene, () => null);
}
