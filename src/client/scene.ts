"use client";

import { useEffect, useState } from "react";
import { bridge, type SceneName } from "@/game/bridge";

/** Which scene the game is showing right now ("rooms" is the phone's all-rooms overview). */
export function useScene(): SceneName | "rooms" | null {
  const [scene, setScene] = useState<SceneName | "rooms" | null>(null);
  useEffect(() => bridge.on("scene", setScene), []);
  return scene;
}
