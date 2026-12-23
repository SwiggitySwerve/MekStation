/**
 * Leg damage slows a 'Mech in a player's battle (BipedMek.java:99-201,
 * QuadMek.java:128-215, TripodMek.java:131-194, MegaMek 48fcb2f64a1b, Total
 * Warfare rules).
 */
import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';

import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';
import { loseLocation, loseSystem } from './damagedUnit';

const files = catalogUnitFiles('battlemechs');
const { HIP, UPPER_LEG, LOWER_LEG, FOOT } = ActuatorType;

/** A lost location, or a location and the actuator destroyed in it. */
type Damage = string | readonly [location: string, actuator: ActuatorType];

/** The battle's next movement phase, with the attacker damaged. */
function limping(name: string, damage: readonly Damage[]) {
  const file = files.find((path) => path.endsWith(`/${name}`));
  if (!file) throw new Error(`No unit file ${name}`);
  const { session, attacker } = catalogBattle(readCatalogUnit(file), 10);
  for (const hit of damage) {
    if (typeof hit === 'string') loseLocation(session, attacker.id, hit);
    else loseSystem(session, attacker.id, ...hit);
  }
  do session.advancePhase();
  while (session.getSession().currentState.phase !== GamePhase.Movement);
  return { session, id: attacker.id };
}

/** Atlas: walk 3. Scorpion, four legs: walk 6. Scout Tripod: walk 7. */
const ATLAS = 'Atlas AS7-D';
const SCORPION = 'Scorpion SCP-1N';
const TRIPOD = "'Scout Tripod' R-H3L-1X";

describe("leg damage slows a 'Mech", () => {
  it.each<[string, readonly Damage[], number, number]>([
    [ATLAS, [], 3, 5],
    [ATLAS, [['left_leg', FOOT]], 2, 3],
    [
      ATLAS,
      [
        ['left_leg', FOOT],
        ['right_leg', FOOT],
      ],
      1,
      2,
    ],
    [ATLAS, [['left_leg', HIP]], 2, 3],
    // The hip stands for the rest of its leg, not for the other one.
    [
      ATLAS,
      [
        ['left_leg', HIP],
        ['left_leg', FOOT],
      ],
      2,
      3,
    ],
    [
      ATLAS,
      [
        ['left_leg', HIP],
        ['right_leg', LOWER_LEG],
      ],
      1,
      2,
    ],
    [
      ATLAS,
      [
        ['left_leg', HIP],
        ['right_leg', HIP],
      ],
      0,
      0,
    ],
    // On one leg it cannot run.
    [ATLAS, ['left_leg'], 1, 1],
    [ATLAS, ['left_leg', ['left_leg', HIP]], 1, 1],
    [ATLAS, ['left_leg', ['right_leg', UPPER_LEG]], 0, 0],
    [ATLAS, ['left_leg', 'right_leg'], 0, 0],
    // Arm damage does not slow a two-legged 'Mech.
    [ATLAS, ['left_arm'], 3, 5],
    [SCORPION, [], 6, 9],
    [SCORPION, ['left_arm'], 5, 8],
    [SCORPION, ['left_arm', 'right_leg'], 1, 1],
    [SCORPION, ['left_arm', 'right_arm', 'left_leg'], 0, 0],
    [
      SCORPION,
      [
        ['right_arm', HIP],
        ['left_leg', HIP],
      ],
      2,
      3,
    ],
    [
      SCORPION,
      [
        ['right_arm', HIP],
        ['left_leg', FOOT],
      ],
      2,
      3,
    ],
    [TRIPOD, ['center_leg'], 1, 1],
    [TRIPOD, [['center_leg', HIP]], 4, 6],
  ])('%s with %j walks %i and runs %i', (name, damage, walkMP, runMP) => {
    const { session, id } = limping(name, damage);
    const moves = session.getMovementCapability(id);
    expect(moves).toMatchObject({ walkMP, runMP });
    // Working it out again takes nothing more off.
    expect(
      resolveRuntimeMovementCapability(
        session.getSession().currentState.units[id],
        moves ?? undefined,
      ),
    ).toEqual(moves);
  });

  it('refuses the hexes a destroyed foot costs', () => {
    const lastMove = (hexes: number) => {
      const { session, id } = limping(ATLAS, [['left_leg', FOOT]]);
      const { position, facing } = session.getSession().currentState.units[id];
      session.applyMovement(
        id,
        { q: position.q, r: position.r - hexes },
        facing,
        MovementType.Walk,
      );
      return session
        .getSession()
        .events.map((event) => event.type)
        .filter(
          (type) =>
            type === GameEventType.MovementDeclared ||
            type === GameEventType.MovementInvalid,
        )
        .at(-1);
    };
    expect(lastMove(3)).toBe(GameEventType.MovementInvalid);
    expect(lastMove(2)).toBe(GameEventType.MovementDeclared);
  });
});
