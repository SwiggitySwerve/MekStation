/** Physical hit sides at MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587. */
import { buildPhysicalAttackInput as runnerInput } from '@/simulation/runner/phases/physicalAttackInput';
import {
  Facing,
  FiringArc,
  GameEventType,
  GameSide,
  MovementType,
} from '@/types/gameplay';

import { createMovementDeclaredEvent } from '../gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  rollInitiative,
  startGame,
} from '../gameSessionCore';
import { buildPhysicalAttackInput as sessionInput } from '../gameSessionPhysicalInput';
import { determineKickLocation } from '../hitLocation';
import { resolvePhysicalAttack } from '../physicalAttacks';
import {
  runnerWeakLegsEffects,
  sessionWeakLegsEffects,
  weakLegsCase,
} from './quirkModifiers.weakLegs.fixtures';

function attack(
  path: 'session' | 'runner',
  attackType: 'kick' | 'charge',
  targetFacing: Facing,
  isQuad: boolean,
  dice: number[],
  facing = Facing.North,
) {
  const c = weakLegsCase({ attackType, quirks: [] });
  let session = createGameSession(
    c.session.config,
    c.session.units.map((unit) => ({
      ...unit,
      isQuad: unit.id === 'target' && isQuad,
      armorByLocation: { ...unit.armorByLocation, center_torso_rear: 30 },
    })),
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(rollInitiative(session, GameSide.Player, () => 3));
  for (const [unitId, r, direction] of [
    ['attacker', 1, facing],
    ['target', 0, targetFacing],
  ] as const) {
    const charging = unitId === 'attacker' && attackType === 'charge';
    session = appendEvent(
      session,
      createMovementDeclaredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: 1,
        unitId,
        from: session.currentState.units[unitId].position,
        to: { q: 0, r },
        facing: direction,
        movementType: charging ? MovementType.Run : MovementType.Walk,
        mpUsed: charging ? 3 : 1,
        heatGenerated: charging ? 2 : 1,
      }),
    );
  }
  session = advancePhase(advancePhase(session));
  const { currentState } = session;
  const { attacker, target } = currentState.units;
  const movement = {
    hexesMoved: attacker.hexesMovedThisTurn ?? 0,
    attackerRanThisTurn: attackType === 'charge',
    attackerJumpedThisTurn: false,
  };
  const input =
    path === 'session'
      ? sessionInput({
          session,
          attackType,
          attackerId: attacker.id,
          targetId: target.id,
          attackerState: attacker,
          targetState: target,
          context: {
            ...movement,
            attackerTonnage: 65,
            targetTonnage: 65,
            pilotingSkill: 5,
          },
        })
      : runnerInput({
          state: currentState,
          unit: attacker,
          selection: {
            target,
            attackType,
            movement,
            componentDamage: c.input.componentDamage,
            declaredTwoHandedZweihander: false,
            weaponUsage: {
              weaponsFiredFromLeftArm: [],
              weaponsFiredFromRightArm: [],
              weaponsFiredFromEitherArm: [],
              weaponsFiredThisTurn: [],
              attackerFiredThisTurn: false,
              leftLegWeaponFiredThisTurn: false,
              rightLegWeaponFiredThisTurn: false,
            },
          },
        }).attackInput;
  const faces = [6, 6, ...dice];
  const roll = () => {
    const face = faces.shift();
    if (face === undefined)
      throw new Error('Unexpected extra physical attack die');
    return face;
  };
  const result = resolvePhysicalAttack(input, roll);
  expect(result.hit).toBe(true);
  const resolved = { ...c, session, input, result };
  const events =
    path === 'session'
      ? sessionWeakLegsEffects(resolved, roll).events.slice(
          session.events.length,
        )
      : runnerWeakLegsEffects(resolved, roll).events;
  expect(faces).toHaveLength(0);
  return events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload);
}

// QuadMek.java:555-579. Arms represent a quad's front legs.
const QUAD_KICKS = [
  [Facing.South, FiringArc.Front, 'left_arm', 'right_arm'],
  [Facing.North, FiringArc.Rear, 'left_leg', 'right_leg'],
  [Facing.Northwest, FiringArc.Left, 'left_leg', 'left_arm'],
  [Facing.Northeast, FiringArc.Right, 'right_arm', 'right_leg'],
] as const;

describe.each(['session', 'runner'] as const)(
  '%s physical attack sides',
  (path) => {
    it.each(QUAD_KICKS)(
      'kicks a quad facing %s from its %s',
      (facing, _arc, low, high) => {
        for (const face of [3, 4]) {
          expect(attack(path, 'kick', facing, true, [face])).toMatchObject([
            { unitId: 'target', location: face <= 3 ? low : high },
          ]);
        }
      },
    );

    // MegaMek 48fcb2f64 Mek.java:2990-3012. Preserve the die draw on sides.
    it.each([
      [Facing.Northwest, 'left_leg'],
      [Facing.Northeast, 'right_leg'],
    ] as const)(
      'always kicks the near leg of a biped facing %s',
      (facing, location) => {
        for (const face of [1, 2, 3, 4, 5, 6]) {
          expect(attack(path, 'kick', facing, false, [face])).toMatchObject([
            { unitId: 'target', location },
          ]);
        }
      },
    );

    // ChargeAttackAction.java:361-381 and TWGameManager.java:16140-16149.
    it('strikes a fleeing target in the rear and the charger in front for every cluster', () => {
      expect(
        attack(
          path,
          'charge',
          Facing.North,
          false,
          [3, 4, 3, 4, 3, 4, 3, 4, 3, 4],
        ),
      ).toMatchObject([
        { unitId: 'target', location: 'center_torso_rear', damage: 5 },
        { unitId: 'target', location: 'center_torso_rear', damage: 5 },
        { unitId: 'target', location: 'center_torso_rear', damage: 3 },
        { unitId: 'attacker', location: 'center_torso', damage: 5 },
        { unitId: 'attacker', location: 'center_torso', damage: 2 },
      ]);
    });

    it('uses the charger’s facing for return damage from its left', () => {
      expect(
        attack(
          path,
          'charge',
          Facing.South,
          false,
          [3, 4, 3, 4, 3, 4, 1, 2, 1, 2],
          Facing.Southeast,
        ),
      ).toMatchObject([
        { unitId: 'target', location: 'center_torso' },
        { unitId: 'target', location: 'center_torso' },
        { unitId: 'target', location: 'center_torso' },
        { unitId: 'attacker', location: 'left_leg' },
        { unitId: 'attacker', location: 'left_leg' },
      ]);
    });
  },
);

it.each(QUAD_KICKS)(
  'uses the same quad table in the hit-location helper for facing %s (%s)',
  (_facing, arc, low, high) => {
    for (const face of [1, 2, 3, 4, 5, 6]) {
      expect(determineKickLocation(() => face, { arc, isQuad: true })).toEqual({
        roll: face,
        location: face <= 3 ? low : high,
      });
    }
  },
);
