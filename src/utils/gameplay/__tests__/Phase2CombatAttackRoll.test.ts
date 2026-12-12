/**
 * Phase 2.1 independent examples: declared attack number, hit/miss threshold
 * and the front hit-location table, with controlled dice.
 *
 * Expected values are worked by hand from the pinned MegaMek reference
 * (config/reference-policy/derivation.json goalPins.megamek =
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587). A published tabletop page was
 * not verified for these examples, so each rule cites the pinned source:
 *
 * - Attack number starts at gunnery; short range adds 0:
 *   megamek/src/megamek/common/actions/compute/ComputeToHit.java:572-574,
 *   megamek/src/megamek/common/compute/Compute.java:1618-1620.
 * - The attack hits when the 2d6 total is at least the attack number:
 *   megamek/src/megamek/common/weapons/handlers/WeaponHandler.java:1019
 *   (bMissed = roll < toHit).
 * - Front hit-location table for a biped Mek:
 *   megamek/src/megamek/common/units/Mek.java:2816-2839.
 *
 * Movement, terrain and heat are held at zero; those rules belong to other
 * Phase 2.1 lanes.
 */

import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';
import {
  FiringArc,
  GameEventType,
  GameSide,
  RangeBracket,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IDiceRoll,
  type IGameSession,
} from '@/types/gameplay';

import { resolveAttack } from '../gameSessionAttackResolution';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  rollInitiative,
  startGame,
} from '../gameSessionCore';
import { createDiceRoll, determineHitLocationFromRoll } from '../hitLocation';
import { buildWeaponAttacks } from '../weaponAttackBuilder';

const mediumLaser = getWeaponData('medium-laser');
if (!mediumLaser) throw new Error('Missing catalog weapon: medium-laser');
const attacks = buildWeaponAttacks([mediumLaser.id], [mediumLaser], 'attacker');

function setup(gunnery: number, ammo?: string): IGameSession {
  const units = ['attacker', 'target'].map((id, index) => ({
    id,
    name: id,
    side: index ? GameSide.Opponent : GameSide.Player,
    unitRef: id,
    pilotRef: id,
    gunnery,
    piloting: 5,
    ...(ammo && !index
      ? {
          ammoConstruction: [
            {
              binId: 'left_torso-4-' + ammo,
              weaponType: 'LRM 10',
              location: 'left_torso',
              maxRounds: 1,
              damagePerRound: 1,
              isExplosive: true,
            },
          ],
        }
      : {}),
  }));
  let session = createGameSession(
    {
      mapRadius: 5,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    units,
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 3);
  // Deployment positions come from createGameSession; the declared range
  // (1 hex, short bracket) is passed explicitly to declareAttack below.
  return advancePhase(advancePhase(session));
}

it.each([
  ['ammo-lrm-10-artemis-capable-registry', 8],
  ['ammo-lrm-10', 6],
] as const)(
  'uses the fired bin for linked Artemis IV on the last shot (%s)',
  (ammo, expected) => {
    const weapon = {
      id: 'lrm-10-0',
      name: 'LRM 10',
      shortRange: 7,
      mediumRange: 14,
      longRange: 21,
      minRange: 0,
      damage: 10,
      heat: 4,
      ammoPerTon: 12,
      destroyed: false,
      hasArtemisIV: true,
    };
    const session = declareAttack(
      setup(4, ammo),
      'attacker',
      'target',
      buildWeaponAttacks([weapon.id], [weapon]),
      1,
      RangeBracket.Short,
    );
    const declaration = session.events.find(
      (event) => event.type === GameEventType.AttackDeclared,
    )!;
    const result = resolveAttack(
      session,
      declaration,
      queuedRoller([
        createDiceRoll(6, 6),
        createDiceRoll(3, 4),
        createDiceRoll(3, 4),
      ]),
      () => 6,
    );
    const hit = result.events.find(
      (event) => event.type === GameEventType.AttackResolved,
    )?.payload as IAttackResolvedPayload;
    expect(hit.ammoBinId).toBe('left_torso-4-' + ammo);
    expect(hit.damage).toBe(expected);
  },
);

function declare(gunnery: number) {
  const session = setup(gunnery);
  const updated = declareAttack(
    session,
    'attacker',
    'target',
    attacks,
    1,
    RangeBracket.Short,
  );
  const event = updated.events
    .slice(session.events.length)
    .find((candidate) => candidate.type === GameEventType.AttackDeclared);
  if (!event) throw new Error('Attack was not declared');
  return {
    session: updated,
    event,
    payload: event.payload as IAttackDeclaredPayload,
  };
}

/** Returns the queued rolls in order; the first is the attack roll. */
function queuedRoller(rolls: readonly IDiceRoll[]) {
  let index = 0;
  return () => {
    const roll = rolls[Math.min(index, rolls.length - 1)];
    index += 1;
    return roll;
  };
}

function resolveWith(attackRoll: IDiceRoll) {
  const { session, event } = declare(4);
  const resolved = resolveAttack(
    session,
    event,
    // attack roll, then a 7 for any hit-location roll
    queuedRoller([attackRoll, createDiceRoll(3, 4)]),
    () => 6,
  );
  const payloads = resolved.events
    .slice(session.events.length)
    .filter((candidate) => candidate.type === GameEventType.AttackResolved)
    .map((candidate) => candidate.payload as IAttackResolvedPayload);
  expect(payloads).toHaveLength(1);
  return payloads[0];
}

describe('Phase 2.1 combat: declared attack number (MegaMek 48fcb2f64)', () => {
  it('a gunnery 4 pilot at short range with no other modifiers declares 4', () => {
    expect(declare(4).payload.toHitNumber).toBe(4);
  });

  it('adjacent control: a gunnery 2 pilot under the same conditions declares 2', () => {
    expect(declare(2).payload.toHitNumber).toBe(2);
  });
});

describe('Phase 2.1 combat: hit/miss threshold (MegaMek 48fcb2f64)', () => {
  it('edge: a roll equal to the attack number hits', () => {
    const payload = resolveWith(createDiceRoll(1, 3));

    expect(payload).toMatchObject({ roll: 4, toHitNumber: 4, hit: true });
  });

  it('control: a roll one below the attack number misses', () => {
    const payload = resolveWith(createDiceRoll(1, 2));

    expect(payload).toMatchObject({ roll: 3, toHitNumber: 4, hit: false });
    expect(payload.location).toBeUndefined();
  });

  it('a roll above the attack number hits', () => {
    expect(resolveWith(createDiceRoll(6, 6)).hit).toBe(true);
  });
});

describe('Phase 2.1 combat: front hit-location table (MegaMek 48fcb2f64 Mek.java:2816-2839)', () => {
  it.each([
    [2, 'center_torso'],
    [3, 'right_arm'],
    [4, 'right_arm'],
    [5, 'right_leg'],
    [6, 'right_torso'],
    [7, 'center_torso'],
    [8, 'left_torso'],
    [9, 'left_leg'],
    [10, 'left_arm'],
    [11, 'left_arm'],
    [12, 'head'],
  ])('front roll %i hits %s', (total, expected) => {
    const first = Math.max(1, total - 6);
    const roll = createDiceRoll(first, total - first);

    expect(determineHitLocationFromRoll(FiringArc.Front, roll).location).toBe(
      expected,
    );
  });
});
