"use client";

import { useEffect, useRef } from "react";

const KEY = "fwLevel";
const levelOf = (state: unknown) => Number((state as Record<string, unknown> | null)?.[KEY] ?? 0) || 0;

/**
 * Makes the phone's Back button (or swipe) close what is open, one thing at a
 * time, instead of leaving the app. `layers` closes each open thing, the one on
 * top last. With nothing open, Back leaves as usual.
 *
 * Each layer gets a history entry. Closing something with its own button leaves
 * its entry behind for the next layer to reuse (going back is asynchronous and
 * would race with opening something else), and Back steps over any spare ones.
 */
export function useBackCloses(layers: (() => void)[]) {
  const level = useRef(0);
  const open = useRef(layers);
  const depth = layers.length;

  useEffect(() => {
    open.current = layers;
  });

  useEffect(() => {
    level.current = levelOf(window.history.state);
    let own = false;
    const onPop = (e: PopStateEvent) => {
      const before = level.current;
      const now = (level.current = levelOf(e.state));
      if (own || now >= before) {
        own = false;
        return;
      }
      const stack = open.current;
      const target = stack.length - 1;
      if (target < 0) {
        window.history.go(-(now + 1));
        return;
      }
      stack[target]();
      if (now > target) {
        own = true;
        window.history.go(target - now);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    while (level.current < depth) window.history.pushState({ ...window.history.state, [KEY]: ++level.current }, "");
  }, [depth]);
}
