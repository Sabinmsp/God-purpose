"use client";

import type { MentorId } from "@/lib/shared/ai";

/** Which mentor the AI panel should open on; set by a keeper's dialog and taken once by the panel. */
let wanted: MentorId | null = null;

export function wantMentor(id: MentorId | null) {
  wanted = id;
}

export function takeMentor(): MentorId | null {
  const m = wanted;
  wanted = null;
  return m;
}
