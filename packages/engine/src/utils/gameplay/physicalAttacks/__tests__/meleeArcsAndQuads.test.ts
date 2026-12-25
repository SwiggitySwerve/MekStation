/**
 * What a standing 'Mech may punch and kick by arc, and how a quad differs,
 * through the same options the melee preview shows.
 */
import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { type IUnitGameState, GameSide } from '@/types/gameplay';
import { unitWith } from '@/utils/gameplay/__tests__/unitFlagDomain.test-helpers';

import { getEligiblePhysicalAttacks } from '../eligibility';

const context = {
  attackerTonnage: 65,
  attackerPilotingSkill: 4,
  targetTonnage: 65,
};

const NORTH = { q: 0, r: -1 };
const SOUTH_EAST = { q: 1, r: 0 };
const SOUTH = { q: 0, r: 1 };

/** The rows of `type` against a target at `position`, by limb. */
function rows(
  type: 'punch' | 'kick',
  position: { q: number; r: number },
  attacker: Partial<IUnitGameState> = {},
  extra: Record<string, unknown> = {},
) {
  const options = getEligiblePhysicalAttacks(
    unitWith('a', GameSide.Player, attacker),
    unitWith('t', GameSide.Opponent, {}, position),
    { ...context, ...extra },
  ).filter((option) => option.attackType === type);
  return Object.fromEntries(
    options.map((option) => [option.limb, option]),
  ) as Record<string, (typeof options)[number]>;
}

const refused = (found: ReturnType<typeof rows>) =>
  Object.entries(found).map(([limb, row]) => [limb, row.restrictionsFailed]);

describe('punch and kick arcs', () => {
  it('refuses both against a target behind', () => {
    for (const type of ['punch', 'kick'] as const) {
      expect(refused(rows(type, SOUTH)).map(([, codes]) => codes)).toEqual([
        ['TargetNotInArc'],
        ['TargetNotInArc'],
      ]);
    }
  });

  it('lets only the near arm punch a side target and no leg kick it', () => {
    expect(refused(rows('punch', SOUTH_EAST))).toEqual([
      ['leftArm', ['TargetNotInArc']],
      ['rightArm', []],
    ]);
    expect(refused(rows('kick', SOUTH_EAST))).toEqual([
      ['leftLeg', ['TargetNotInArc']],
      ['rightLeg', ['TargetNotInArc']],
    ]);
  });

  it('turns the punch arcs with the torso and not the legs', () => {
    const twisted = { secondaryFacing: 1 as const };
    expect(refused(rows('punch', SOUTH_EAST, twisted))).toEqual([
      ['bothArms', []],
      ['leftArm', []],
      ['rightArm', []],
    ]);
    expect(
      rows('kick', SOUTH_EAST, twisted).leftLeg?.restrictionsFailed,
    ).toEqual(['TargetNotInArc']);
  });

  it('refuses a punch with the arms flipped to the rear', () => {
    expect(refused(rows('punch', NORTH, { armsFlipped: true }))).toEqual([
      ['leftArm', ['ArmsFlipped']],
      ['rightArm', ['ArmsFlipped']],
    ]);
  });

  it('refuses a prone punch', () => {
    expect(
      rows('punch', NORTH, { prone: true }).rightArm?.restrictionsFailed,
    ).toEqual(['AttackerProne']);
  });
});

describe('quad melee', () => {
  const quad = { isQuad: true };

  it('offers no punch', () => {
    expect(refused(rows('punch', NORTH, quad))).toEqual([
      ['leftArm', ['AttackerQuad']],
      ['rightArm', ['AttackerQuad']],
    ]);
  });

  it('kicks ahead with the front legs and behind with a mule kick', () => {
    expect(rows('kick', NORTH, quad).leftLeg?.restrictionsFailed).toEqual([]);
    expect(rows('kick', SOUTH, quad).leftLeg?.restrictionsFailed).toEqual([]);
    const fired = { weaponsFiredFromRightArm: ['laser'] };
    expect(
      rows('kick', NORTH, quad, fired).rightLeg?.restrictionsFailed,
    ).toEqual(['LegWeaponFiredThisTurn']);
    expect(
      rows('kick', SOUTH, quad, fired).rightLeg?.restrictionsFailed,
    ).toEqual([]);
  });

  it('takes actuator damage from the leg that kicks', () => {
    const hurt = {
      isQuad: true,
      componentDamage: {
        engineHits: 0,
        gyroHits: 0,
        sensorHits: 0,
        lifeSupport: 0,
        cockpitHit: false,
        actuators: { [ActuatorType.LOWER_LEG]: true },
        actuatorsByLocation: {
          right_arm: { [ActuatorType.LOWER_LEG]: true },
        },
        weaponsDestroyed: [],
        heatSinksDestroyed: 0,
        jumpJetsDestroyed: 0,
      },
    };
    const ahead = rows('kick', NORTH, hurt);
    expect(ahead.rightLeg?.damage.targetDamage).toBe(6);
    expect(ahead.leftLeg?.damage.targetDamage).toBe(13);
    expect(ahead.rightLeg?.toHit.finalToHit).toBe(
      (ahead.leftLeg?.toHit.finalToHit ?? 0) + 2,
    );
    // Behind, the sound rear leg kicks.
    expect(rows('kick', SOUTH, hurt).rightLeg?.damage.targetDamage).toBe(13);
  });
});
