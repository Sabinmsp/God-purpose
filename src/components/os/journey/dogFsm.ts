/**
 * The poodle's behaviour: a finite state machine. No drawing here and no screen sizes; it only
 * decides WHAT the dog is doing and how fast the world moves past it. (Board copy: src/journey/dog_fsm.h)
 *
 *   walk, run, sit (also: watching birds), play (chasing a ball), chase (a butterfly), stretch, sleep, celebrate,
 *   rest (a lie-down in the shade of a parasol, more often when it is hot)
 *
 * Normal life is random within limits (seeded). Real life overrides it:
 *   celebrating  -> celebrate
 *   sleeping     -> walk home to camp, then sleep
 *   focus running-> walk home to camp, then sit quietly (no running about during deep work)
 *   heavy rain    -> walk home, then sit under a shelter;  thunderstorm -> walk home, then lie in its little house
 */
import { Rng } from "./rng";

export type DogState = "walk" | "run" | "sit" | "play" | "chase" | "stretch" | "sleep" | "celebrate" | "rest";

/** How fast the world scrolls past (pixels per second). */
export const SPEED: Record<DogState, number> = { walk: 14, run: 34, sit: 0, play: 26, chase: 30, stretch: 0, sleep: 0, celebrate: 0, rest: 0 };

export interface DogContext {
  celebrating: boolean;
  sleeping: boolean;
  calm: boolean; // a focus session is running
  hasBall: boolean;
  butterfly: boolean; // one is close by
  birds: boolean; // a flock is crossing the sky
  hot: boolean; // a sunny, warm day: the dog likes the shade
  /** Distance still to travel to the next camp (px), and whether the dog is already resting there. */
  atCamp: boolean;
  /** Weather shelter: 0 none, 1 heavy rain (sit under a roof), 2 thunderstorm (lie in the little house). */
  shelter: 0 | 1 | 2;
}

interface Choice {
  state: DogState;
  weight: number;
  minMs: number;
  maxMs: number;
}

export class DogFsm {
  state: DogState = "sit";
  /** When this state started and when it is due to end (ms). */
  since = 0;
  until = 0;
  private rng: Rng;
  constructor(seed: number) {
    this.rng = new Rng(seed ^ 0xd06);
  }

  private enter(state: DogState, now: number, ms: number) {
    this.state = state;
    this.since = now;
    this.until = now + ms;
  }

  /** Decide the state for this moment. Returns the speed (px/s) the world should move. */
  update(now: number, c: DogContext): number {
    // Real life first.
    if (c.celebrating) {
      if (this.state !== "celebrate") this.enter("celebrate", now, 6000);
      return 0;
    }
    if (this.state === "celebrate") this.enter("sit", now, 1500);

    if (c.sleeping || c.calm || c.shelter) {
      // Go home, then rest. The scene stops the camera at camp and reports atCamp.
      if (!c.atCamp) {
        if (this.state !== "run") this.enter("run", now, 1e9); // hurry home
        return SPEED.run;
      }
      const resting: DogState = c.sleeping || c.shelter === 2 ? "sleep" : "sit";
      if (this.state !== resting) this.enter(resting, now, 1e9);
      return 0;
    }
    if (this.state === "sleep" || (this.state === "sit" && this.until > now + 5e8)) this.enter("stretch", now, 2500); // wake up with a stretch

    // A butterfly close by is hard to ignore.
    if (c.butterfly && (this.state === "walk" || this.state === "sit" || this.state === "run") && this.rng.below(100) < 3) this.enter("chase", now, 5000 + this.rng.below(2000));

    // Birds overhead: stop and watch them go by.
    if (c.birds && (this.state === "walk" || this.state === "run") && this.rng.below(100) < 2) this.enter("sit", now, 5000 + this.rng.below(3000));

    if (now >= this.until) this.pickNext(now, c);
    return SPEED[this.state];
  }

  private pickNext(now: number, c: DogContext) {
    if (this.state === "rest") {
      this.enter("stretch", now, 2500); // up again, with a stretch
      return;
    }
    const options: Choice[] = ([
      { state: "walk", weight: 30, minMs: 7000, maxMs: 14000 },
      { state: "run", weight: 14, minMs: 3000, maxMs: 6000 },
      { state: "sit", weight: 20, minMs: 4000, maxMs: 8000 },
      { state: "stretch", weight: 8, minMs: 2500, maxMs: 2500 },
      { state: "play", weight: c.hasBall ? 18 : 0, minMs: 8000, maxMs: 12000 },
      { state: "rest", weight: c.hot ? 12 : 4, minMs: 8000, maxMs: 14000 },
    ] as Choice[]).filter((o) => o.weight > 0 && o.state !== this.state);
    const total = options.reduce((s, o) => s + o.weight, 0);
    let roll = this.rng.below(total);
    for (const o of options) {
      if (roll < o.weight) {
        this.enter(o.state, now, o.minMs + this.rng.below(o.maxMs - o.minMs + 1));
        return;
      }
      roll -= o.weight;
    }
  }

  /** Small numbers the renderer needs, derived from the state. */
  get hop(): number {
    return this.state === "run" ? 2 : this.state === "chase" || this.state === "play" ? 3 : 0;
  }
}
