import { IsoInteriorScene } from "./IsoInteriorScene";

/** Your home: an isometric room that fills with furniture as the pillars level up. */
export class HomeScene extends IsoInteriorScene {
  readonly sceneName = "home" as const;
  constructor() {
    super("home");
  }
}
