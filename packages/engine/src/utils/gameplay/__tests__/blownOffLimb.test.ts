/**
 * A critical roll of 12 on a limb or the head takes the location off, whatever
 * armor and structure it had left (MegaMek 48fcb2f64,
 * TWGameManager.java:23343-23412).
 */
import type { IWeapon } from '@/simulation/ai/types';
import type { IGameEvent, IUnitGameState } from '@/types/gameplay';

import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import { resolveWeaponHit } from '@/simulation/runner/phases/weaponAttackHitResolution';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  FiringArc,
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  RangeBracket,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { buildDefaultCriticalSlotManifest } from '../criticalHitResolution';
import { resolveAttack } from '../gameSessionAttackResolution';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '../gameSessionCore';
import { createDiceRoll } from '../hitLocation';
import { buildWeaponAttack } from '../weaponAttackBuilder';

const LASER: IWeapon = {
  id: 'ml-1',
  name: 'Medium Laser',
  damage: 5,
  heat: 3,
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  ammoPerTon: 0,
  destroyed: false,
  location: 'right_torso',
};

const STRUCTURE = {
  head: 3,
  center_torso: 31,
  left_torso: 21,
  right_torso: 21,
  left_arm: 17,
  right_arm: 17,
  left_leg: 21,
  right_leg: 21,
};
/** Armor everywhere but on the leg that is hit. */
const ARMOR = {
  head: 9,
  center_torso: 47,
  left_torso: 32,
  right_torso: 32,
  left_arm: 34,
  right_arm: 34,
  left_leg: 0,
  right_leg: 41,
  center_torso_rear: 14,
  left_torso_rear: 10,
  right_torso_rear: 10,
};
/** 9 on the front table is the left leg. */
const LEFT_LEG = [4, 5] as const;

function dice(values: readonly number[]) {
  let next = 0;
  return () => {
    const die = values[next++];
    if (die === undefined) throw new Error('No dice left');
    return die;
  };
}

const lostLocations = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.LocationDestroyed)
    .map(({ payload }) => (payload as { location: string }).location);

const takenOffWhole = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.LocationDestroyed)
    .map(({ payload }) => (payload as { blownOff?: true }).blownOff);

function shootInBattle(criticalRoll: readonly [number, number]) {
  const unit = (id: string, side: GameSide) => ({
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: id,
    gunnery: 4,
    piloting: 5,
    unitType: UnitType.BATTLEMECH,
    armorByLocation: ARMOR,
    structureByLocation: STRUCTURE,
  });
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [unit('attacker', GameSide.Player), unit('target', GameSide.Opponent)],
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 3);
  session = advancePhase(session);
  for (const [id, to, facing] of [
    ['attacker', { q: 0, r: 0 }, Facing.Southeast],
    ['target', { q: 2, r: 0 }, Facing.Northwest],
  ] as const) {
    session = declareMovement(
      session,
      id,
      session.currentState.units[id].position,
      to,
      facing,
      MovementType.Stationary,
      0,
      0,
    );
    session = lockMovement(session, id);
  }
  session = advancePhase(session);
  session = declareAttack(
    session,
    'attacker',
    'target',
    [buildWeaponAttack(LASER.id, [LASER])!],
    2,
    RangeBracket.Short,
  );
  // Attack, location, then a pair for each critical die, of which one counts.
  const pairs = [
    [6, 6],
    LEFT_LEG,
    ...[...criticalRoll, 1, 1, 1, 1].map((die) => [die, die]),
  ].map(([first, second]) => createDiceRoll(first, second));
  const declared = session.events[session.events.length - 1];
  const after = resolveAttack(session, declared, () => pairs.shift()!);
  return {
    target: after.currentState.units.target,
    lost: lostLocations(after.events),
    whole: takenOffWhole(after.events),
    slotHits: after.events.filter(
      ({ type }) => type === GameEventType.CriticalHitResolved,
    ).length,
    outcome: deriveUnitCombatDeltas(after).find(
      ({ unitId }) => unitId === 'target',
    )!,
  };
}

function shootInSimulator(options: {
  readonly criticalRoll: readonly [number, number];
  readonly target?: Partial<IUnitGameState>;
  readonly armorPiercing?: boolean;
}) {
  const events: IGameEvent[] = [];
  const after = resolveWeaponHit({
    currentState: {
      gameId: 'blown-off',
      turn: 1,
      phase: GamePhase.WeaponAttack,
      status: GameStatus.Active,
      activationIndex: 0,
      turnEvents: [],
      units: {
        attacker: createMinimalUnitState('attacker', GameSide.Player, {
          q: 0,
          r: 0,
        }),
        target: {
          ...createMinimalUnitState('target', GameSide.Opponent, {
            q: 2,
            r: 0,
          }),
          armor: ARMOR,
          structure: STRUCTURE,
          ...options.target,
        },
      },
    },
    events,
    gameId: 'blown-off',
    unitId: 'attacker',
    targetId: 'target',
    weaponId: LASER.id,
    weapon: LASER,
    attackRoll: 8,
    toHitNumber: 6,
    firingArc: FiringArc.Front,
    partialCover: false,
    hullDown: false,
    ...(options.armorPiercing && {
      roundBin: {
        binId: 'bin',
        weaponType: 'AC/10',
        location: 'right_torso',
        remainingRounds: 5,
        maxRounds: 5,
        isExplosive: true,
        munition: 'armor-piercing',
      },
    }),
    d6Roller: dice([...LEFT_LEG, ...options.criticalRoll, 1, 1, 1, 1]),
    getOrSeedManifest: () => buildDefaultCriticalSlotManifest(),
  });
  return { target: after.units.target, lost: lostLocations(events) };
}

describe('a limb blown off by a weapon critical', () => {
  it.each([
    ['a battle', shootInBattle],
    [
      'the simulator',
      (criticalRoll: readonly [number, number]) =>
        shootInSimulator({ criticalRoll }),
    ],
  ])('is gone in %s on a 12 and stays on a lower roll', (_, shoot) => {
    const blownOff = shoot([6, 6]);
    expect(blownOff.lost).toEqual(['left_leg']);
    expect(blownOff.target.destroyedLocations).toEqual(['left_leg']);
    expect(blownOff.target.structure.left_leg).toBe(0);

    const damaged = shoot([3, 4]);
    expect(damaged.lost).toEqual([]);
    expect(damaged.target.structure.left_leg).toBe(16);
  });

  it('leaves a battle whole, with nothing in it broken', () => {
    const { whole, slotHits, outcome } = shootInBattle([6, 6]);
    expect(whole).toEqual([true]);
    // The battle itself counts every slot of the leg as hit.
    expect(slotHits).toBeGreaterThan(0);
    expect(outcome.destroyedLocations).toEqual(['left_leg']);
    expect(outcome.internalsRemaining.left_leg).toBe(16);
    expect(outcome.criticalHits).toBeUndefined();
    expect(outcome.destroyedComponents).toEqual([]);
  });

  it('takes its armor along when an armor-piercing round finds it', () => {
    // -2 for an AC/10 and +2 for reflective armor leave the 12 a 12.
    const { target, lost } = shootInSimulator({
      criticalRoll: [6, 6],
      armorPiercing: true,
      target: {
        armor: { ...ARMOR, left_leg: 41 },
        armorTypeByLocation: { left_leg: 'Reflective' },
      },
    });
    expect(lost).toEqual(['left_leg']);
    expect(target.armor.left_leg).toBe(0);
    expect(target.structure.left_leg).toBe(0);
  });
});
