/**
 * What the little screen shows about Claude Code, drawn on the same 135x240 canvas as the world. This is the
 * dashboard's PREVIEW of the planned board screens (the board itself is not changed yet). It only draws what the
 * compact summary says; it adds nothing: no percentages, no guessed reasoning, no money.
 */
import type { DeviceAgentV1 } from "@/lib/shared/lifeos/agentState";
import { Poodle } from "./poodle";

const MONO = "ui-monospace, Menlo, monospace";
const WORD: Record<string, string> = { read: "Reading", search: "Searching", web: "Browsing", edit: "Editing", test: "Testing", run: "Running", agent: "Delegating", mcp: "Using a tool", other: "Working" };

export interface ClaudeScreen {
  /** The headline colour and words. null = nothing to show: the ambient world stays on screen. */
  kind: "working" | "attention" | "complete" | "verified" | "error" | "quiet" | null;
  tag: string;
  big: string;
  line1: string;
  line2: string;
  colour: string;
}

export function screenFor(d: DeviceAgentV1 | null, quiet = false): ClaudeScreen {
  const none: ClaudeScreen = { kind: null, tag: "", big: "", line1: "", line2: "", colour: "" };
  if (!d || d.st === "offline" || d.st === "idle") return none;
  if (d.att || d.st === "waiting") return { kind: "attention", tag: "ATTENTION NEEDED", big: "Claude", line1: d.st === "waiting" ? "Permission or answer needed" : "Waiting for you", line2: "Check your laptop", colour: "#ffb84d" };
  if (d.st === "verified") return { kind: "verified", tag: "CHECKS PASSED", big: "Verified", line1: "A check passed after", line2: "the last edit", colour: "#6ee6b4" };
  if (d.st === "complete") return d.out === "failed" ? { kind: "complete", tag: "REPLY COMPLETE", big: "Check it", line1: "The last check failed", line2: "Review the changes", colour: "#ff8a8a" } : { kind: "complete", tag: "REPLY COMPLETE", big: "Ready", line1: "Ready for review", line2: "Not verified yet", colour: "#9ed8ff" };
  if (d.st === "error") return { kind: "error", tag: "A STEP FAILED", big: "Error", line1: d.act ? WORD[d.act] : "A tool failed", line2: "Claude may retry", colour: "#ff8a8a" };
  if (quiet) return { kind: "quiet", tag: "CLAUDE QUIET", big: "Quiet", line1: "No news for a while", line2: "It may be a long step", colour: "#8c8c8c" };
  const word = d.st === "reading" ? "Reading" : d.st === "editing" ? "Editing" : d.st === "testing" ? "Testing" : d.act ? WORD[d.act] : "Thinking";
  return { kind: "working", tag: "CLAUDE WORKING", big: `${word}...`, line1: d.proj, line2: "", colour: "#9ed8ff" };
}

const poodle = new Poodle();

export function drawClaudeScreen(ctx: CanvasRenderingContext2D, scr: ClaudeScreen, now: number) {
  ctx.fillStyle = "#0a0f1e";
  ctx.fillRect(0, 0, 135, 240);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = `bold 8px ${MONO}`;
  ctx.fillStyle = scr.colour;
  ctx.fillText(scr.tag, 67, 14);
  ctx.font = `bold ${scr.big.length > 9 ? 17 : 22}px ${MONO}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(scr.big, 67, 52);
  ctx.font = `9px ${MONO}`;
  ctx.fillStyle = "#cfd8ff";
  ctx.fillText(scr.line1.slice(0, 22), 67, 84);
  ctx.fillStyle = "#8c9ac8";
  ctx.fillText(scr.line2.slice(0, 22), 67, 98);
  // The poodle sits beside a miniature laptop while Claude works; otherwise it just sits and waits.
  const mood = scr.kind === "verified" ? "celebrating" : scr.kind === "error" ? "grumpy" : scr.kind === "working" ? "focused" : "idle";
  poodle.draw(ctx, 8, 150, now, mood, scr.kind === "verified", false, { scale: 1.5 });
  if (scr.kind === "working" || scr.kind === "quiet") {
    ctx.fillStyle = "#454c58";
    ctx.fillRect(86, 176, 36, 22);
    ctx.fillStyle = Math.floor(now / 400) % 2 && scr.kind === "working" ? "#6fa8ff" : "#4f8cf0";
    ctx.fillRect(88, 178, 32, 17);
    ctx.fillStyle = "#30343c";
    ctx.fillRect(82, 198, 44, 3);
    ctx.fillStyle = "#cfe0ff";
    for (let i = 0; i < 3; i++) ctx.fillRect(91, 181 + i * 4, 10 + ((Math.floor(now / 500) + i * 3) % 4) * 4, 1); // lines of "code" scrolling
  }
  ctx.fillStyle = "#3a4468";
  ctx.font = `8px ${MONO}`;
  ctx.fillText("preview", 67, 230);
}
