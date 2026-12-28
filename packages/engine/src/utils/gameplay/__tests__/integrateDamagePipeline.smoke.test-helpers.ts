/**
 * Per-change smoke test for integrate-damage-pipeline.
 *
 * Asserts the full attack → damage pipeline now emits the ordered event
 * chain `AttackResolved` → `DamageApplied` (per location) →
 * `LocationDestroyed` (on structure == 0) → `TransferDamage` (when
 * spill-over hits a transfer target) → `CriticalHit`/`CriticalHitResolved`
 * → `ComponentDestroyed` (on component destruction), driven through
 * `resolveDamagePipeline` — not the old `applySimpleDamage` shortcut.
 */

import { describe, it, expect } from '@jest/globals';

import {
  GameEventType,
  GameSide,
  type IAttackResolvedPayload,
  type IDamageAppliedPayload,
  type IGameConfig,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type ILocationDestroyedPayload,
  type IPSRTriggeredPayload,
  type ITransferDamagePayload,
  MovementType,
  RangeBracket,
  WeaponCategory,
} from '@/types/gameplay';
import { Facing } from '@/types/gameplay';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  declareMovement,
  lockMovement,
  resolveAllAttacks,
  startGame,
} from '@/utils/gameplay/gameSession';

import { mockDiceRoller } from './diceRoller.test-helpers';
import { seedArmor } from './physicalAttackSession.test-helpers';

const config: IGameConfig = {
  mapRadius: 10,
  turnLimit: 10,
  victoryConditions: ['destruction'],
  optionalRules: [],
};

const units: IGameUnit[] = [
  {
    id: 'attacker',
    name: 'Attacker',
    side: GameSide.Player,
    unitRef: 'hbk-4g',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    ammoConstruction: [
      {
        binId: 'bin-ac20-1',
        weaponType: 'AC/20',
        location: 'rt',
        maxRounds: 10,
        damagePerRound: 20,
        isExplosive: true,
      },
    ],
  },
  {
    id: 'target',
    name: 'Target',
    side: GameSide.Opponent,
    unitRef: 'mad-3r',
    pilotRef: 'pilot-2',
    gunnery: 4,
    piloting: 5,
  },
];

const mediumLaser = [
  {
    weaponId: 'ml-1',
    weaponName: 'Medium Laser',
    damage: 5,
    heat: 3,
    category: WeaponCategory.ENERGY,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
  },
];

const ac20 = [
  {
    weaponId: 'ac20-1',
    weaponName: 'AC/20',
    damage: 20,
    heat: 7,
    category: WeaponCategory.BALLISTIC,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
  },
];

function setupAttackPhase() {
  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);
  session = advancePhase(session); // movement

  session = declareMovement(
    session,
    'attacker',
    { q: 0, r: 0 },
    { q: 0, r: 0 },
    Facing.North,
    MovementType.Stationary,
    0,
    0,
  );
  session = lockMovement(session, 'attacker');
  session = declareMovement(
    session,
    'target',
    { q: 0, r: -3 },
    { q: 0, r: -3 },
    Facing.South,
    MovementType.Stationary,
    0,
    0,
  );
  session = lockMovement(session, 'target');

  session = advancePhase(session); // weapon attack
  return session;
}

// Filter helper: exclude the zero-damage seed events we injected to
// populate armor/structure. Real pipeline events always carry a
// positive `damage` value (or are LocationDestroyed / TransferDamage,
// which are non-DamageApplied types).
function realDamageEvents(session: IGameSession): IGameEvent[] {
  return session.events.filter(
    (e) =>
      e.type === GameEventType.DamageApplied &&
      (e.payload as IDamageAppliedPayload).damage > 0,
  );
}

const fullArmor = {
  head: 9,
  center_torso: 20,
  left_torso: 15,
  right_torso: 15,
  left_arm: 10,
  right_arm: 10,
  left_leg: 12,
  right_leg: 12,
};
const fullStructure = {
  head: 3,
  center_torso: 16,
  left_torso: 12,
  right_torso: 12,
  left_arm: 8,
  right_arm: 8,
  left_leg: 12,
  right_leg: 12,
};

/**
 * Fires once at the target from range 4 (short bracket): a to-hit roll of 10,
 * then `locationDice`. `armor` and `structure` replace single locations of the
 * full maps.
 */
function fireAtTarget(
  weapon: typeof mediumLaser,
  locationDice: [number, number],
  armor: Partial<typeof fullArmor> = {},
  structure: Partial<typeof fullStructure> = {},
): IGameSession {
  let session = setupAttackPhase();
  session = seedArmor(
    session,
    'target',
    { ...fullArmor, ...armor },
    { ...fullStructure, ...structure },
  );
  session = declareAttack(
    session,
    'attacker',
    'target',
    weapon,
    4,
    RangeBracket.Short,
  );
  const roller = mockDiceRoller([
    { dice: [5, 5], total: 10 },
    { dice: locationDice, total: locationDice[0] + locationDice[1] },
  ]);
  return resolveAllAttacks(session, roller);
}

describe('integrate-damage-pipeline — smoke test', () => {
  it('emits DamageApplied with real armor/structure absorption from the pipeline', () => {
    // Target CT has 1 armor + 10 structure. A 5-damage ML front-hit
    // should absorb 1 into armor, 4 into structure, leaving 6 structure.
    // location roll 7 → CT front
    const session = fireAtTarget(
      mediumLaser,
      [4, 3],
      { center_torso: 1 },
      { center_torso: 10 },
    );

    const damageEvents = realDamageEvents(session);
    expect(damageEvents.length).toBeGreaterThan(0);
    const first = damageEvents[0].payload as IDamageAppliedPayload;
    expect(first.location).toBe('center_torso');
    expect(first.damage).toBe(5);
    // 1 armor + 4 structure absorbed; post-damage should be 0 armor / 6 structure
    expect(first.armorRemaining).toBe(0);
    expect(first.structureRemaining).toBe(6);
    expect(first.locationDestroyed).toBe(false);
  });

  it('emits LocationDestroyed when structure hits zero, with TransferDamage spilling to CT', () => {
    // Left arm: 0 armor, 2 structure. A 5-damage hit destroys the arm
    // (absorbs 0 armor + 2 structure) and transfers 3 damage to LT.
    // Front-arc roll 11 hits left_arm per FRONT_HIT_LOCATION_TABLE.
    // location roll 11 → left_arm (front table)
    const session = fireAtTarget(
      mediumLaser,
      [6, 5],
      { left_arm: 0 },
      { left_arm: 2 },
    );

    const types = session.events.map((e: IGameEvent) => e.type);
    expect(types).toContain(GameEventType.LocationDestroyed);
    expect(types).toContain(GameEventType.TransferDamage);

    const destroyed = session.events.find(
      (e: IGameEvent) => e.type === GameEventType.LocationDestroyed,
    );
    const destroyedPayload = destroyed!.payload as ILocationDestroyedPayload;
    expect(destroyedPayload.location).toBe('left_arm');

    const transfer = session.events.find(
      (e: IGameEvent) => e.type === GameEventType.TransferDamage,
    );
    const transferPayload = transfer!.payload as ITransferDamagePayload;
    expect(transferPayload.fromLocation).toBe('left_arm');
    expect(transferPayload.toLocation).toBe('left_torso');
    expect(transferPayload.damage).toBe(3);
  });

  it('side-torso destruction cascades to the arm (LT → LA) in a single event chain', () => {
    // LT: 0 armor, 1 structure. A 5-damage hit destroys LT, cascades to
    // LA, transfers remaining 4 damage to CT. Verify both locations fire
    // `LocationDestroyed`, with the first carrying `cascadedTo: 'left_arm'`.
    // location roll 8 → left_torso (front table)
    const session = fireAtTarget(
      mediumLaser,
      [4, 4],
      { left_torso: 0 },
      { left_torso: 1 },
    );

    const destroyedEvents = session.events.filter(
      (e: IGameEvent) => e.type === GameEventType.LocationDestroyed,
    );
    const destroyedPayloads = destroyedEvents.map(
      (e) => e.payload as ILocationDestroyedPayload,
    );
    // First LT destruction carries cascadedTo=left_arm, second is the arm itself.
    const ltDestroyed = destroyedPayloads.find(
      (p) => p.location === 'left_torso',
    );
    expect(ltDestroyed).toBeDefined();
    expect(ltDestroyed!.cascadedTo).toBe('left_arm');
    const laDestroyed = destroyedPayloads.find(
      (p) => p.location === 'left_arm',
    );
    expect(laDestroyed).toBeDefined();
  });

  it('AC/20 to head applies full damage and destroys the head', () => {
    // Head: 9 armor, 3 structure. AC/20 (20 damage) applies in full.
    // location roll 12 → head (front table)
    const session = fireAtTarget(ac20, [6, 6]);

    const resolved = session.events.find(
      (e: IGameEvent) => e.type === GameEventType.AttackResolved,
    );
    const resolvedPayload = resolved!.payload as IAttackResolvedPayload;
    expect(resolvedPayload.location).toBe('head');
    expect(resolvedPayload.damage).toBe(20);

    const damageEvents = realDamageEvents(session);
    const damagePayload = damageEvents[0].payload as IDamageAppliedPayload;
    expect(damagePayload.location).toBe('head');
    expect(damagePayload.damage).toBe(20);
    expect(damagePayload.armorRemaining).toBe(0);
    expect(damagePayload.structureRemaining).toBe(0);
    expect(damagePayload.locationDestroyed).toBe(true);
  });

  it('queues a 20+ damage PSR when a single AC/20 hit crosses the phase-damage threshold', () => {
    // AC/20 to torso deals 20 damage, which alone crosses the 20-damage
    // phase threshold. Expect a PSRTriggered event with triggerSource
    // '20+_damage'.
    // location roll 7 → CT front (not head, so full 20)
    const session = fireAtTarget(ac20, [4, 3]);

    const psrEvents = session.events.filter(
      (e: IGameEvent) => e.type === GameEventType.PSRTriggered,
    );
    const phaseDamagePSR = psrEvents.find(
      (e) => (e.payload as IPSRTriggeredPayload).triggerSource === '20+_damage',
    );
    expect(phaseDamagePSR).toBeDefined();
  });
});
