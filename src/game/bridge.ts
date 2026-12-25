import type { GameEvent, GameState } from "@/lib/shared/types";

export type HabitLogKey = "workout" | "pr" | "measurement" | "expense_log" | "savings_deposit" | "gratitude3" | "journal" | "reflection" | "learning";

export type PanelId =
  | `log:${HabitLogKey}`
  | "manage-habits"
  | "journal"
  | "workout"
  | "quests"
  | "mental"
  | "physical"
  | "spiritual"
  | "financial"
  | "profile"
  | "goals"
  | "achievements"
  | "settings"
  | "guide"
  | "journey"
  | "weekly"
  | "reward"
  | "phone"
  | "study"
  | "focus"
  | "altar"
  | "ai";

/** Every explorable scene: the village and the isometric interiors you can walk into. */
export const INTERIOR_SCENES = ["home", "temple", "arena", "sanctuary", "bank"] as const;
export type InteriorScene = (typeof INTERIOR_SCENES)[number];
export type SceneName = "village" | InteriorScene;
export const isSceneName = (v: unknown): v is SceneName => v === "village" || (INTERIOR_SCENES as readonly unknown[]).includes(v);

export interface Focus {
  id: string;
  label: string;
  verb: string;
}

export interface Dialog {
  speaker: string;
  lines: string[];
  action?: { label: string; panel: PanelId };
  /** Opens the AI chat with this pillar mentor. */
  ask?: { label: string; mentor: "iris" | "rafa" | "hana" | "otto" };
}

type Events = {
  // React → Phaser
  state: [GameState];
  events: [GameEvent[]];
  "ui-blocking": [boolean];
  interact: [];
  /** Zoom the world: buttons in the HUD. */
  zoom: ["in" | "out" | "map"];
  /** The world's zoom changed (for the zoom buttons). */
  zoomed: [{ map: boolean; canZoomIn: boolean; canZoomOut: boolean }];
  /** Go straight to a place: the tower (rooms overview), the village or one of the rooms. */
  go: [SceneName | "rooms"];
  /** Tower floor buttons: ride the lift to a floor. */
  "rooms-goto": [InteriorScene | "village"];
  // Phaser → React
  "open-panel": [PanelId];
  focus: [Focus | null];
  dialog: [Dialog];
  position: [{ scene: SceneName; x: number; y: number; facing: "up" | "down" | "left" | "right" }];
  scene: [SceneName | "rooms"];
  /** The tower floor now in the middle of the view (for the floor buttons). */
  "rooms-focus": [InteriorScene | "village"];
  /** Where the character is right now, a few times a second while moving (for the minimap). */
  where: [{ scene: SceneName; x: number; y: number }];
  ready: [];
  /** Visible growth currently in the world (decorations, lanterns, building stages). */
  world: [{ decorations: number; lanterns: number; stages: Record<string, number> }];
};

type Handler<K extends keyof Events> = (...args: Events[K]) => void;

/** Typed event bus between the React UI and the Phaser game. */
class Bridge {
  private handlers = new Map<keyof Events, Set<(...args: never[]) => void>>();
  /** Last state sent, so scenes created later can read it immediately. */
  state: GameState | null = null;
  /** True while a panel or dialog covers the game: movement is paused. */
  blocked = false;

  on<K extends keyof Events>(event: K, fn: Handler<K>) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(fn as (...args: never[]) => void);
    return () => this.off(event, fn);
  }

  off<K extends keyof Events>(event: K, fn: Handler<K>) {
    this.handlers.get(event)?.delete(fn as (...args: never[]) => void);
  }

  emit<K extends keyof Events>(event: K, ...args: Events[K]) {
    if (event === "state") this.state = args[0] as GameState;
    if (event === "ui-blocking") this.blocked = args[0] as boolean;
    this.handlers.get(event)?.forEach((fn) => (fn as (...a: Events[K]) => void)(...args));
  }
}

export const bridge = new Bridge();

/** Analog input from the on-screen joystick (-1..1). */
export const touchInput = { x: 0, y: 0 };
