/**
 * The four moments of the Purpose Companion as they would look on the 135x240 screen. This is the dashboard's
 * PREVIEW: the board itself currently shows the same words as Iris's line. Only words from the reminder skills
 * are drawn, plus the score; there is never a money amount.
 */
import type { PetState } from "@/lib/shared/lifeos/score";
import { Poodle } from "./poodle";

const MONO = "ui-monospace, Menlo, monospace";
const poodle = new Poodle();

export interface PurposeScreen {
  tag: string;
  colour: string;
  /** The big number or word. */
  big: string;
  lines: string[];
  mood: PetState;
  celebrating?: boolean;
}

function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    if ((line + " " + w).trim().length > max) {
      if (line) out.push(line);
      line = w;
    } else line = (line + " " + w).trim();
  }
  if (line) out.push(line);
  return out.slice(0, 4);
}

export function screen(kind: "on_track" | "distracted" | "purpose" | "complete", words: string[], score: number | null, big?: string): PurposeScreen {
  const lines = words.flatMap((w) => wrap(w, 20));
  switch (kind) {
    case "on_track":
      return { tag: "ON TRACK", colour: "#6ee6b4", big: score === null ? "--" : String(score), lines, mood: "focused" };
    case "distracted":
      return { tag: "DISTRACTED", colour: "#ffb84d", big: score === null ? "--" : String(score), lines, mood: "grumpy" };
    case "purpose":
      return { tag: "YOUR PURPOSE", colour: "#9ed8ff", big: big ?? "", lines, mood: "idle" };
    default:
      return { tag: "MISSION COMPLETE", colour: "#6ee6b4", big: score === null ? "--" : String(score), lines, mood: "celebrating", celebrating: true };
  }
}

export function drawPurposeScreen(ctx: CanvasRenderingContext2D, s: PurposeScreen, now: number) {
  ctx.fillStyle = "#0a0f1e";
  ctx.fillRect(0, 0, 135, 240);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = `bold 9px ${MONO}`;
  ctx.fillStyle = s.colour;
  ctx.fillText(s.tag, 67, 14);
  ctx.font = `bold ${s.big.length > 5 ? 20 : 34}px ${MONO}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(s.big, 67, 52);
  poodle.draw(ctx, 13, 76, now, s.mood, Boolean(s.celebrating), false);
  ctx.font = `9px ${MONO}`;
  s.lines.forEach((l, i) => {
    ctx.fillStyle = i === 0 ? "#ffffff" : "#aab6e6";
    ctx.fillText(l, 67, 156 + i * 13);
  });
  ctx.fillStyle = "#3a4468";
  ctx.font = `8px ${MONO}`;
  ctx.fillText("preview", 67, 231);
}
