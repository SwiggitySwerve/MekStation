import { Page } from '@playwright/test';

/**
 * Game phase enum values (mirrors GamePhase from types)
 */
export type GamePhase =
  | 'initiative'
  | 'movement'
  | 'weapon_attack'
  | 'physical_attack'
  | 'heat'
  | 'end';

/**
 * Game status enum values
 */
export type GameStatus = 'setup' | 'active' | 'completed' | 'abandoned';

/**
 * Game side enum values
 */
export type GameSide = 'player' | 'opponent';

/**
 * Unit game state interface (simplified for E2E)
 */
export interface E2EUnitGameState {
  id: string;
  side: GameSide;
  position: { q: number; r: number };
  facing: number;
  heat: number;
  destroyed: boolean;
  pilotWounds: number;
}

/**
 * Game session interface (simplified for E2E)
 */
export interface E2EGameSession {
  id: string;
  createdAt: string;
  updatedAt: string;
  config: {
    mapRadius: number;
    turnLimit: number;
  };
  units: Array<{
    id: string;
    name: string;
    side: GameSide;
    unitRef: string;
    pilotRef: string;
    gunnery: number;
    piloting: number;
  }>;
  events: E2EGameEvent[];
  currentState: {
    gameId: string;
    status: GameStatus;
    turn: number;
    phase: GamePhase;
    sequencedTurns?: boolean;
    initiativeWinner?: GameSide;
    firstMover?: GameSide;
    units: Record<string, E2EUnitGameState>;
    result?: {
      winner: GameSide | 'draw';
      reason: string;
    };
  };
}

/**
 * A recorded session event (simplified for E2E). Payload fields vary by type.
 */
export interface E2EGameEvent {
  sequence: number;
  type: string;
  turn: number;
  phase: GamePhase;
  actorId?: string;
  payload: Record<string, unknown>;
}

/**
 * Gets the current game session from the store.
 *
 * @param page - Playwright page object
 * @returns The current game session or null
 */
export async function getGameSession(
  page: Page,
): Promise<E2EGameSession | null> {
  return page.evaluate(() => {
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          gameplay?: {
            getState: () => { session: E2EGameSession | null };
          };
        };
      }
    ).__ZUSTAND_STORES__;

    if (!stores?.gameplay) {
      throw new Error('Gameplay store not exposed');
    }

    return stores.gameplay.getState().session;
  });
}

/**
 * Gets the currently selected unit ID.
 *
 * @param page - Playwright page object
 * @returns The selected unit ID or null
 */
export async function getSelectedUnitId(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          gameplay?: {
            getState: () => {
              ui: { selectedUnitId: string | null };
            };
          };
        };
      }
    ).__ZUSTAND_STORES__;

    if (!stores?.gameplay) {
      throw new Error('Gameplay store not exposed');
    }

    return stores.gameplay.getState().ui.selectedUnitId;
  });
}

/**
 * The playable demo duel from packages/engine/src/engine/demoBattle.ts: two stock designs
 * loaded from the unit catalog, fresh and undamaged.
 */
export const DEMO_UNITS = {
  PLAYER: {
    id: 'unit-player-1',
    unitRef: 'atlas-as7-d',
    name: 'Atlas AS7-D',
    designation: 'AS7-D',
    pilotName: 'Captain Marcus Chen',
    gunnery: 4,
    piloting: 5,
    heatSinks: 20,
    initialHeat: 0,
    pilotWounds: 0,
  },
  OPPONENT: {
    id: 'unit-opponent-1',
    unitRef: 'hunchback-hbk-4g',
    name: 'Hunchback HBK-4G',
    designation: 'HBK-4G',
    pilotName: 'Lieutenant Sarah Walsh',
    gunnery: 4,
    piloting: 5,
    heatSinks: 13,
    initialHeat: 0,
    pilotWounds: 0,
  },
} as const;

/**
 * Demo opening: a seeded version 4 alternating battle that waits for the
 * first-round initiative roll. Reopening the route starts it fresh.
 */
export const DEMO_INITIAL_STATE = {
  id: 'demo',
  turn: 1,
  phase: 'initiative' as GamePhase,
  status: 'active' as GameStatus,
  replayFidelityVersion: 4,
  turnSequence: 'alternating',
} as const;

// =============================================================================
// Combat UI Helper Functions
// =============================================================================

/**
 * Gets the unit game state for a specific unit from the store.
 *
 * @param page - Playwright page object
 * @param unitId - The unit ID to get state for
 * @returns The unit state or null if not found
 */
export async function getUnitState(
  page: Page,
  unitId: string,
): Promise<E2EUnitGameState | null> {
  return page.evaluate((id) => {
    const stores = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          gameplay?: {
            getState: () => {
              session: {
                currentState: {
                  units: Record<string, E2EUnitGameState>;
                };
              } | null;
            };
          };
        };
      }
    ).__ZUSTAND_STORES__;

    if (!stores?.gameplay) {
      throw new Error('Gameplay store not exposed');
    }

    const state = stores.gameplay.getState();
    return state.session?.currentState.units[id] ?? null;
  }, unitId);
}

/**
 * Stock armor (catalog allocation) for the demo duel. Both designs start
 * undamaged, so current armor equals maximum armor.
 */
export const DEMO_MAX_ARMOR = {
  'unit-player-1': {
    head: 9,
    center_torso: 47,
    center_torso_rear: 14,
    left_torso: 32,
    left_torso_rear: 10,
    right_torso: 32,
    right_torso_rear: 10,
    left_arm: 34,
    right_arm: 34,
    left_leg: 41,
    right_leg: 41,
  },
  'unit-opponent-1': {
    head: 9,
    center_torso: 26,
    center_torso_rear: 5,
    left_torso: 20,
    left_torso_rear: 4,
    right_torso: 20,
    right_torso_rear: 4,
    left_arm: 16,
    right_arm: 16,
    left_leg: 20,
    right_leg: 20,
  },
} as const;

/** Opening armor of the demo duel: undamaged stock designs. */
export const DEMO_ARMOR = DEMO_MAX_ARMOR;

/**
 * Internal structure of the demo duel (100-ton and 50-ton standard Mechs).
 */
export const DEMO_STRUCTURE = {
  'unit-player-1': {
    head: 3,
    center_torso: 31,
    left_torso: 21,
    right_torso: 21,
    left_arm: 17,
    right_arm: 17,
    left_leg: 21,
    right_leg: 21,
  },
  'unit-opponent-1': {
    head: 3,
    center_torso: 16,
    left_torso: 12,
    right_torso: 12,
    left_arm: 8,
    right_arm: 8,
    left_leg: 12,
    right_leg: 12,
  },
} as const;

/**
 * Stock weapon mounts of the demo duel, in catalog equipment order. Mount
 * ids follow the compendium adapter: `<unitRef>-<weapon>-<count>`.
 */
export const DEMO_WEAPONS = {
  'unit-player-1': [
    {
      id: 'atlas-as7-d-medium-laser-1',
      name: 'Medium Laser',
      heat: 3,
      damage: 5,
      location: 'LEFT_ARM',
    },
    {
      id: 'atlas-as7-d-medium-laser-2',
      name: 'Medium Laser',
      heat: 3,
      damage: 5,
      location: 'RIGHT_ARM',
    },
    {
      id: 'atlas-as7-d-lrm-20-1',
      name: 'LRM 20',
      heat: 6,
      damage: '1/missile',
      location: 'LEFT_TORSO',
    },
    {
      id: 'atlas-as7-d-srm-6-1',
      name: 'SRM 6',
      heat: 4,
      damage: '2/missile',
      location: 'LEFT_TORSO',
    },
    {
      id: 'atlas-as7-d-ac-20-1',
      name: 'AC/20',
      heat: 7,
      damage: 20,
      location: 'RIGHT_TORSO',
    },
    {
      id: 'atlas-as7-d-medium-laser-3',
      name: 'Medium Laser',
      heat: 3,
      damage: 5,
      location: 'CENTER_TORSO',
    },
    {
      id: 'atlas-as7-d-medium-laser-4',
      name: 'Medium Laser',
      heat: 3,
      damage: 5,
      location: 'CENTER_TORSO',
    },
  ],
  'unit-opponent-1': [
    {
      id: 'hunchback-hbk-4g-medium-laser-1',
      name: 'Medium Laser',
      heat: 3,
      damage: 5,
      location: 'LEFT_ARM',
    },
    {
      id: 'hunchback-hbk-4g-medium-laser-2',
      name: 'Medium Laser',
      heat: 3,
      damage: 5,
      location: 'RIGHT_ARM',
    },
    {
      id: 'hunchback-hbk-4g-ac-20-1',
      name: 'AC/20',
      heat: 7,
      damage: 20,
      location: 'RIGHT_TORSO',
    },
    {
      id: 'hunchback-hbk-4g-small-laser-1',
      name: 'Small Laser',
      heat: 1,
      damage: 3,
      location: 'HEAD',
    },
  ],
} as const;

/**
 * Record every non-read request to the app API. The demo battle and its
 * replay are transient: they never create a match, publish an outcome or
 * write a recovery log, so this list stays empty while they run.
 */
export function watchApiWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (
      pathname.startsWith('/api/') &&
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method())
    )
      writes.push(request.method() + ' ' + pathname);
  });
  return writes;
}

/**
 * Read-only summary of the session's recorded events for the current turn.
 * Opening or inspecting UI never changes these; only orders do.
 */
export async function readDemoTurn(page: Page) {
  return page.evaluate(() => {
    const session = (
      window as unknown as {
        __ZUSTAND_STORES__?: {
          gameplay?: { getState: () => { session: E2EGameSession | null } };
        };
      }
    ).__ZUSTAND_STORES__?.gameplay?.getState().session;
    if (!session) throw new Error('No gameplay session');
    const { turn, phase, firstMover, initiativeWinner, units } =
      session.currentState;
    const events = session.events.filter((e) => e.turn === turn);
    const of = (type: string) => events.filter((e) => e.type === type);
    return {
      turn,
      phase,
      firstMover,
      initiativeWinner,
      eventCount: session.events.length,
      rolls: of('initiative_rolled').length,
      positions: Object.fromEntries(
        Object.entries(units).map(([id, u]) => [
          id,
          u.position.q + ',' + u.position.r,
        ]),
      ),
      moves: of('movement_declared').map((e) => ({
        unitId: String(e.payload.unitId),
        to: e.payload.to as { q: number; r: number },
        movementType: String(e.payload.movementType),
      })),
      shotsLocked: of('attack_locked').map((e) => e.actorId),
      resolved: of('attack_resolved').map((e) => ({
        attackerId: String(e.payload.attackerId),
        targetId: String(e.payload.targetId),
        hit: Boolean(e.payload.hit),
      })),
    };
  });
}
