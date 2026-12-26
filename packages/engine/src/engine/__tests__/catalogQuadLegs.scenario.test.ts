/**
 * A four-legged 'Mech stands on four legs, and the front two sit where another
 * 'Mech has its arms (MegaMek 48fcb2f64 QuadMek.java:265-268).
 */
import type {
  IAttackInvalidPayload,
  IAttackResolvedPayload,
} from '@/types/gameplay';

import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { HULL_DOWN_LEG_WEAPON_BLOCKED_REASON } from '@/utils/gameplay/hullDownRestrictions';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const SCORPION = 'battlemechs/1-age-of-war/standard/Scorpion SCP-1N';
const GOLIATH = 'battlemechs/4-clan-invasion/advanced/Goliath GOL-3S';
const LASER = 'atlas-as7-d-medium-laser-1';

/** A medium laser from the front, three hexes away. The hill hides the legs. */
function hitFromTheFront(target: string, location: readonly number[]) {
  const { position } = catalogBattle(ATLAS, 3, target).session.getSession()
    .currentState.units.target;
  const behindAHill = catalogBattle(ATLAS, 3, target, [], {
    hills: [{ q: position.q, r: position.r + 1 }],
  });
  const { events } = behindAHill.fire([LASER], [6, 6, ...location]);
  const { hit, location: struck } = events.find(
    ({ type }) => type === GameEventType.AttackResolved,
  )!.payload as IAttackResolvedPayload;
  return { hit, struck };
}

describe('partial cover', () => {
  it.each([
    ['front right leg', [1, 3]],
    ['front left leg', [4, 6]],
    ['rear right leg', [1, 4]],
    ['rear left leg', [4, 5]],
  ])("hides a quad's %s (QuadMek.java:622-655)", (_, location) => {
    expect(hitFromTheFront(SCORPION, location)).toEqual({ hit: false });
  });

  it('leaves the arm of a two-legged one open', () => {
    expect(hitFromTheFront(ATLAS, [1, 3])).toEqual({
      hit: true,
      struck: 'right_arm',
    });
  });
});

it('a hull-down quad fires no weapon in its front legs (ComputeToHitIsImpossible.java:693)', () => {
  const { session, attacker, target } = catalogBattle(GOLIATH, 3);
  while (session.getState().phase !== GamePhase.Movement)
    session.advancePhase();
  const { position, facing } = session.getState().units[attacker.id];
  session.applyMovement(
    attacker.id,
    position,
    facing,
    MovementType.Walk,
    undefined,
    undefined,
    { hullDownEntryAttempt: true },
  );
  while (session.getState().phase !== GamePhase.WeaponAttack)
    session.advancePhase();
  expect(session.getState().units[attacker.id].hullDown).toBe(true);

  const inFrontLeg = attacker.weapons.find(
    ({ location }) => location === 'FRONT_LEFT_LEG',
  )!;
  session.applyAttack(attacker.id, target.id, [inFrontLeg.id]);
  const refused = session.getSession().events.at(-1)!;
  expect(refused.type).toBe(GameEventType.AttackInvalid);
  expect((refused.payload as IAttackInvalidPayload).details).toBe(
    HULL_DOWN_LEG_WEAPON_BLOCKED_REASON,
  );
});
