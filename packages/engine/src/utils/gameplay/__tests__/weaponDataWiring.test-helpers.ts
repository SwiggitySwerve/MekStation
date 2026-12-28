/** Fixtures shared by the weapon data wiring fragments. */
import {
  GameSide,
  Facing,
  MovementType,
  RangeBracket,
  type IGameConfig,
  type IGameUnit,
  type IGameSession,
  type IHexCoordinate,
  type IWeaponAttack,
} from '@/types/gameplay';

import {
  rollInitiative,
  advancePhase,
  declareMovement,
  lockMovement,
  declareAttack,
  lockAttack,
} from '../gameSession';

export function createConfig(): IGameConfig {
  return {
    mapRadius: 10,
    turnLimit: 0,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

/** A `createUnits` with ammunition bins of its own. */
export function makeCreateUnits() {
  // Seed ammo bins on the player unit so ammo-consuming weapon tests can fire.
  // Per wire-ammo-consumption, firing an ammo weapon with no matching bin
  // emits AttackInvalid and no AttackResolved.
  const TEST_AMMO_BINS = [
    {
      binId: 'bin-ac20-1',
      weaponType: 'AC/20',
      location: 'rt',
      maxRounds: 40, // plenty for test flows
      damagePerRound: 20,
      isExplosive: true,
    },
    {
      binId: 'bin-ac10-1',
      weaponType: 'AC/10',
      location: 'rt',
      maxRounds: 40,
      damagePerRound: 10,
      isExplosive: true,
    },
    {
      binId: 'bin-ac-20-1',
      weaponType: 'AC-20',
      location: 'rt',
      maxRounds: 40,
      damagePerRound: 20,
      isExplosive: true,
    },
    {
      binId: 'bin-lrm10-1',
      weaponType: 'LRM-10',
      location: 'ct',
      maxRounds: 40,
      damagePerRound: 1,
      isExplosive: true,
    },
  ];

  return function createUnits(options?: {
    playerHeatSinks?: number;
    opponentAmmoConstruction?: IGameUnit['ammoConstruction'];
  }): readonly IGameUnit[] {
    return [
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
        heatSinks: options?.playerHeatSinks,
        ammoConstruction: TEST_AMMO_BINS,
      },
      {
        id: 'opponent-1',
        name: 'Hunchback',
        side: GameSide.Opponent,
        unitRef: 'hbk-4g',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
        heatSinks: undefined,
        ammoConstruction: options?.opponentAmmoConstruction,
      },
    ];
  };
}

export function advanceToWeaponAttack(session: IGameSession): IGameSession {
  let s = rollInitiative(session);
  s = advancePhase(s); // → Movement

  const from: IHexCoordinate = { q: 0, r: 0 };
  const to: IHexCoordinate = { q: 1, r: 0 };
  s = declareMovement(
    s,
    'player-1',
    from,
    to,
    Facing.North,
    MovementType.Walk,
    1,
    1,
  );
  s = lockMovement(s, 'player-1');
  s = declareMovement(
    s,
    'opponent-1',
    from,
    { q: -1, r: 0 },
    Facing.South,
    MovementType.Walk,
    1,
    1,
  );
  s = lockMovement(s, 'opponent-1');
  s = advancePhase(s); // → WeaponAttack

  return s;
}

export function alwaysHitRoller(): {
  dice: readonly number[];
  total: number;
  isSnakeEyes: boolean;
  isBoxcars: boolean;
} {
  return { dice: [4, 3], total: 7, isSnakeEyes: false, isBoxcars: false };
}

export function ac20(): IWeaponAttack {
  return {
    weaponId: 'ac-20-1',
    weaponName: 'AC/20',
    damage: 20,
    heat: 7,
    category: 'ballistic' as never,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
  };
}

export function mediumLaser(): IWeaponAttack {
  return {
    weaponId: 'medium-laser-1',
    weaponName: 'Medium Laser',
    damage: 5,
    heat: 3,
    category: 'energy' as never,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
  };
}

/** The player's AC/20 and medium laser at the opponent, both sides locked. */
export function declareAcAndLaser(session: IGameSession): IGameSession {
  const declared = declareAttack(
    session,
    'player-1',
    'opponent-1',
    [ac20(), mediumLaser()],
    3,
    RangeBracket.Short,
  );
  return lockAttack(lockAttack(declared, 'player-1'), 'opponent-1');
}
