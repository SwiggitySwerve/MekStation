/**
 * Pilot abilities that change a physical to-hit number, on catalog units in a
 * player's battle: the number the board offers and the number declared.
 */
import type {
  IGameUnit,
  IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';
import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { GameEventType, GamePhase } from '@/types/gameplay';
import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks/eligibility';
import { buildPhysicalTerrainContext } from '@/utils/gameplay/physicalAttacks/terrain';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** The declared number of this attack; the board's offer must agree. */
function toHit(
  pilot: Partial<IGameUnit>,
  attackType: PhysicalAttackType,
  limb?: 'rightLeg' | 'rightArm',
): number {
  const { session } = catalogBattle(ATLAS, 1, ATLAS, [], {
    attackerPilot: pilot,
  });
  while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack) {
    session.advancePhase();
  }
  const { currentState } = session.getSession();
  const { attacker, target } = currentState.units;
  const offered = getEligiblePhysicalAttacks(
    attacker,
    target,
    {
      attackerTonnage: 100,
      targetTonnage: 100,
      attackerPilotingSkill: 5,
      terrainContext: buildPhysicalTerrainContext(
        attacker,
        target,
        session.getGrid(),
      ),
    },
    currentState,
  ).find((option) => option.attackType === attackType && option.limb === limb);
  session.completePhysicalAttack('target');
  session.applyPhysicalAttack('attacker', 'target', attackType, limb);
  const declared = session
    .getSession()
    .events.find(({ type }) => type === GameEventType.PhysicalAttackDeclared)
    ?.payload as IPhysicalAttackDeclaredPayload;
  expect(offered?.toHit.finalToHit).toBe(declared.toHitNumber);
  return declared.toHitNumber!;
}

describe.each([
  ['kick', 'rightLeg'],
  ['punch', 'rightArm'],
] as const)('a %s', (attackType, limb) => {
  const change = (...abilities: string[]) =>
    toHit({ abilities }, attackType, limb) - toHit({}, attackType, limb);

  it('is easier for a Melee Specialist', () => {
    expect(change('melee_specialist')).toBe(-1);
  });

  // Compute.java:2903.
  it('is harder with Clan Pilot Training', () => {
    expect(change('clan_pilot_training')).toBe(1);
  });

  // PhysicalAttackAction.java:201.
  it('is easier with Enhanced Imaging', () => {
    expect(change('ei_implant')).toBe(-1);
  });
});

// A push takes the pilot's advantages but not setCommonModifiers, where
// Enhanced Imaging sits (PushAttackAction.java:335).
it('a push gets nothing from Enhanced Imaging', () => {
  expect(toHit({ abilities: ['ei_implant'] }, 'push')).toBe(toHit({}, 'push'));
});
