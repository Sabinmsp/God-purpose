"use client";

import { useEffect, useRef } from "react";
import type { LifeToday } from "@/lib/shared/lifeos/types";
import { PILLARS, PILLAR_META } from "@/lib/shared/pillars";
import { Poodle } from "./poodle";

const HOLD_MS = 700; // same as the firmware
const MINT = "#6ee6b4", MINT_DIM = "#326e56", APRICOT = "#f2ac70", GREY = "#8c8c8c", DIM = "#464646", TRACK = "#262626";

export interface DeviceView {
  today: LifeToday;
  remainingSeconds: number;
  plannedSeconds: number;
  taskTitle: string | null;
  taskPillar: string | null;
  celebrating: boolean;
}

export interface DeviceActions {
  next: () => void;
  stop: () => void;
  toggle: () => void;
  complete: () => void;
}

function draw(ctx: CanvasRenderingContext2D, v: DeviceView, poodle: Poodle, now: number, still: boolean) {
  const t = v.today;
  const text = (s: string, x: number, y: number, size: number, color: string, maxW = 131, align: CanvasTextAlign = "center") => {
    ctx.font = `bold ${size}px ui-monospace, Menlo, monospace`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    let out = s;
    while (out.length > 3 && ctx.measureText(out).width > maxW) out = `${out.slice(0, -3)}..`;
    ctx.fillText(out, x, y);
  };
  const box = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };
  const bar = (x: number, label: string, value: number, color: string) => {
    text(label, x, 9, 8, GREY, 8, "left");
    ctx.fillStyle = TRACK;
    box(x + 8, 7, 30, 5, 2);
    ctx.fill();
    ctx.fillStyle = color;
    box(x + 8, 7, (30 * value) / 100, 5, 2);
    ctx.fill();
  };

  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 135, 240);
  const two = (n: number) => String(n).padStart(2, "0");
  text(`${two(t.time.hour)}:${two(t.time.minute)}`, 3, 9, 11, "#fff", 40, "left");
  bar(46, "D", t.score.score ?? 0, MINT);
  bar(90, "E", t.pet.energy, APRICOT);

  const ring = (fraction: number, color: string) => {
    ctx.lineWidth = 4;
    ctx.strokeStyle = TRACK;
    ctx.beginPath();
    ctx.arc(67, 78, 56, 0, Math.PI * 2);
    ctx.stroke();
    if (fraction <= 0) return;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(67, 78, 56, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, fraction));
    ctx.stroke();
  };

  const wins = PILLARS.filter((p) => t.score.winPillars[p]).length;
  if (v.celebrating && !t.focus) {
    ring(1, MINT);
    text("DONE", 67, 50, 13, MINT);
    text(`${wins}/4`, 67, 80, 28, "#fff");
    text(wins === 4 ? "FOUR WINS!" : "nice work", 67, 108, 9, MINT, 90);
  } else {
    const paused = t.focus?.status === "paused";
    const running = t.focus?.status === "running";
    ring(t.focus && v.plannedSeconds ? 1 - v.remainingSeconds / v.plannedSeconds : 0, paused ? MINT_DIM : MINT);
    text(running ? "FOCUS" : paused ? "PAUSED" : "READY", 67, 46, 12, running ? MINT : GREY);
    const secs = t.focus ? v.remainingSeconds : 25 * 60;
    text(`${two(Math.floor(secs / 60))}:${two(secs % 60)}`, 67, 80, 27, paused ? GREY : "#fff");
    text(running ? `session ${t.focusSessions + 1}` : paused ? "tap to resume" : "tap to start", 67, 112, 9, GREY, 90);
  }

  text(v.taskTitle ?? "All done today", 67, 147, 11, v.taskTitle ? "#fff" : GREY);
  poodle.draw(ctx, 13, 156, now, t.pet.state, v.celebrating, still);

  PILLARS.forEach((p, i) => {
    const x = 3 + i * 33;
    const won = t.score.winPillars[p];
    const current = v.taskPillar === p;
    box(x + 0.5, 224.5, 29, 14, 4);
    if (won) {
      ctx.fillStyle = MINT;
      ctx.fill();
    } else {
      ctx.lineWidth = 1;
      ctx.strokeStyle = current ? GREY : DIM;
      ctx.stroke();
    }
    text(PILLAR_META[p].name[0], x + 15, 232, 10, won ? "#000" : current ? "#fff" : GREY);
  });
}

/** Tap on release; hold fires after 700 ms, like the two buttons on the board. */
function HoldButton({ label, hint, onTap, onHold }: { label: string; hint: string; onTap: () => void; onHold: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);
  return (
    <button
      type="button"
      className="os-btn"
      onPointerDown={() => {
        held.current = false;
        timer.current = setTimeout(() => {
          held.current = true;
          onHold();
        }, HOLD_MS);
      }}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onPointerUp={cancel}
      onClick={() => {
        if (!held.current) onTap();
        held.current = false;
      }}
    >
      <span>{label}</span>
      <small>{hint}</small>
    </button>
  );
}

export default function VirtualDevice({ view, actions }: { view: DeviceView; actions: DeviceActions }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(view);
  useEffect(() => {
    latest.current = view;
  }, [view]);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const poodle = new Poodle();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let drawn = 0;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (now - drawn < 50) return; // ~20 fps, like the board
      drawn = now;
      // Text is drawn at 3× the device resolution so it stays readable; the layout is 135×240.
      ctx.setTransform(3, 0, 0, 3, 0, 0);
      draw(ctx, latest.current, poodle, now, still);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="os-device">
      <canvas ref={canvas} width={405} height={720} role="img" aria-label="Virtual ESP32 screen showing the focus timer and poodle" />
      <div className="os-device-buttons">
        <HoldButton label="Left" hint="tap next · hold stop" onTap={actions.next} onHold={actions.stop} />
        <HoldButton label="Right" hint="tap start/pause · hold done" onTap={actions.toggle} onHold={actions.complete} />
      </div>
      <p className="os-note">Virtual screen in your browser, not telemetry from your board.</p>
    </div>
  );
}
