import type { IWeapon } from '@/simulation/ai/types';
import type {
  IEnvironmentalConditions,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';

import { Facing, GameSide, MovementType } from '@/types/gameplay';
import { createC3iNetwork, createC3Unit } from '@/utils/gameplay/c3Network';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

export function playerC3Network() {
  const network = createC3iNetwork(
    'network',
    ['p1', 'p2'].map((entityId) =>
      createC3Unit({ entityId, teamId: GameSide.Player, role: 'c3i' }),
    ),
  );
  if (!network) throw new Error('Invalid C3i fixture');
  return { networks: [network] };
}

export function makeMediumLaser(
  id: string,
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    location: 'right_arm',
    ...overrides,
  };
}

/** The same laser with no mount, so an opening records no weapon location. */
export function makeUnmountedLaser(id: string): IWeapon {
  const { location: _mount, ...laser } = makeMediumLaser(id);
  return laser;
}

export function makeUac5(
  id: string,
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return {
    id,
    name: 'Ultra AC/5',
    shortRange: 6,
    mediumRange: 12,
    longRange: 18,
    damage: 5,
    heat: 1,
    minRange: 2,
    ammoPerTon: 20,
    destroyed: false,
    location: 'right_torso',
    ...overrides,
  };
}

export function makeLrm10(
  id: string,
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return {
    id,
    name: 'LRM 10',
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
    damage: 10,
    heat: 4,
    minRange: 6,
    ammoPerTon: 12,
    destroyed: false,
    location: 'left_torso',
    ...overrides,
  };
}

export function makeGrid(
  radius: number,
  edits: ReadonlyArray<{
    readonly coord: IHexCoordinate;
    readonly terrain?: string;
    readonly elevation?: number;
  }> = [],
): IHexGrid {
  const base = createHexGrid({ radius });
  const hexes = new Map<string, IHex>(base.hexes);
  for (const edit of edits) {
    const key = coordToKey(edit.coord);
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, {
      ...existing,
      ...(edit.terrain !== undefined ? { terrain: edit.terrain } : {}),
      ...(edit.elevation !== undefined ? { elevation: edit.elevation } : {}),
    });
  }
  return { config: base.config, hexes };
}

function makeUnit(id: string, side: GameSide, name: string = id): IGameUnit {
  return {
    id,
    side,
    name,
    unitRef: `${id}-ref`,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}

export function newEvents(
  before: IGameSession,
  after: IGameSession,
): readonly IGameEvent[] {
  return after.events.slice(before.events.length);
}

/**
 * Build a 100% event-sourced Turn 2 WeaponAttack session where units are
 * placed at exact coordinates/facings with Stationary movement this turn.
 */
export function buildWeaponAttackSession(options: {
  readonly units: readonly {
    readonly id: string;
    readonly side: GameSide;
    readonly position: IHexCoordinate;
    readonly facing: Facing;
    readonly details?: Partial<Omit<IGameUnit, 'id' | 'side'>>;
  }[];
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
  readonly setup?: Parameters<typeof createGameSession>[2];
  readonly turn1Mutations?: (session: IGameSession) => IGameSession;
  readonly turn2Movement?: (session: IGameSession) => IGameSession;
}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 30,
      victoryConditions: ['elimination'],
      optionalRules: options.optionalRules ?? [],
      ...(options.environmentalConditions
        ? { environmentalConditions: options.environmentalConditions }
        : {}),
    },
    options.units.map((u) => ({ ...makeUnit(u.id, u.side), ...u.details })),
    options.setup,
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session); // T1 Initiative -> Movement

  for (const unit of options.units) {
    const current = session.currentState.units[unit.id];
    session = declareMovement(
      session,
      unit.id,
      current.position,
      unit.position,
      unit.facing,
      MovementType.Walk,
      1,
      1,
    );
    session = lockMovement(session, unit.id);
  }

  session = advancePhase(session); // T1 Movement -> WeaponAttack
  if (options.turn1Mutations) {
    session = options.turn1Mutations(session);
  }
  session = advancePhase(session); // T1 WeaponAttack -> Physical
  session = advancePhase(session); // T1 Physical -> Heat
  session = advancePhase(session); // T1 Heat -> End
  session = advancePhase(session); // T1 End -> T2 Initiative
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session); // T2 Initiative -> Movement
  if (options.turn2Movement) session = options.turn2Movement(session);
  session = advancePhase(session); // T2 Movement -> WeaponAttack
  return session;
}

export function makeStandardCombatSession(
  turn1Mutations?: (session: IGameSession) => IGameSession,
): IGameSession {
  return buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
      },
      {
        id: 'p2',
        side: GameSide.Player,
        position: { q: 1, r: 0 },
        facing: Facing.North,
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: { q: 0, r: -2 },
        facing: Facing.South,
      },
      {
        id: 'e2',
        side: GameSide.Opponent,
        position: { q: 1, r: -2 },
        facing: Facing.South,
      },
    ],
    turn1Mutations,
  });
}
