"use client";

import { useEffect, useRef } from "react";
import type { Mood } from "@/lib/shared/lifeos/rafa";
import type { PetState } from "@/lib/shared/lifeos/score";
import { Poodle } from "./poodle";

/** Rafa has no angry or sad pose: concern looks like sitting beside you. */
const POSE: Record<Mood, PetState> = { waiting: "idle", focused: "focused", happy: "happy", celebrating: "celebrating", concerned: "idle", supportive: "idle", resting: "resting" };
const LOOKS: Record<Mood, string> = { waiting: "waiting for you", focused: "focusing with you", happy: "happy", celebrating: "celebrating", concerned: "sitting close to you", supportive: "sitting close to you", resting: "resting" };

/** The same dog as on the board, drawn on a small canvas. */
export default function RafaDog({ mood }: { mood: Mood }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const dog = new Poodle();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let drawn = 0;
    const paint = (now: number) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, 324, 204);
      ctx.setTransform(3, 0, 0, 3, 0, 0);
      dog.draw(ctx, 0, 0, now, POSE[mood], false, still);
    };
    if (still) return paint(1000);
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (now - drawn < 66) return;
      drawn = now;
      paint(now);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [mood]);
  return <canvas ref={canvas} className="rh-dog" width={324} height={204} role="img" aria-label={`Rafa is ${LOOKS[mood]}`} />;
}
