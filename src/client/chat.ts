"use client";

import type { Pillar } from "@/lib/shared/pillars";

/**
 * Which conversation the AI panel opens on: a pillar coach's thread, or
 * Four Wins AI (null). Set by a village coach ("Ask Iris"), a deep link
 * (?ask=mental) or the panel's own tabs. Holds no game data.
 */
let thread: Pillar | null = null;

export const getChatThread = () => thread;
export function setChatThread(p: Pillar | null) {
  thread = p;
}
