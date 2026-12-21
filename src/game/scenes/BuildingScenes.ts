import { IsoInteriorScene } from "./IsoInteriorScene";

/** The village's four pillar buildings, each an isometric interior with its keeper inside. */
export class TempleScene extends IsoInteriorScene {
  readonly sceneName = "temple" as const;
  constructor() {
    super("temple");
  }
}

export class ArenaScene extends IsoInteriorScene {
  readonly sceneName = "arena" as const;
  constructor() {
    super("arena");
  }
}

export class SanctuaryScene extends IsoInteriorScene {
  readonly sceneName = "sanctuary" as const;
  constructor() {
    super("sanctuary");
  }
}

export class BankScene extends IsoInteriorScene {
  readonly sceneName = "bank" as const;
  constructor() {
    super("bank");
  }
}
