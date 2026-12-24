import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import {
  proneFireBlockedReason,
  proneFireModifier,
  type ProneShooter,
} from '../proneFire';
import { PRONE_FIRE_ONE_ARM } from '../proneFireId';

const CORE = [PRONE_FIRE_ONE_ARM];
const at = (location: string) => ({ id: location, location });
const lost = (...destroyedLocations: string[]) =>
  ({ prone: true, destroyedLocations }) as ProneShooter;
const hip = {
  componentDamage: {
    actuatorsByLocation: { left_leg: { [ActuatorType.HIP]: true } },
  },
} as unknown as ProneShooter;

const PLACES = ['head', 'left_torso', 'left_arm', 'right_arm', 'left_leg'];
/** The places whose weapons may fire, each asked about on its own. */
const fires = (unit: ProneShooter, optionalRules?: readonly string[]) =>
  PLACES.filter(
    (place) => !proneFireBlockedReason(unit, at(place), { optionalRules }),
  );

describe('what a prone two-legged unit may fire', () => {
  it('fires all but its leg weapons, at +2, with both arms', () => {
    expect(fires({ prone: true })).toEqual(PLACES.slice(0, 4));
    expect(proneFireModifier({ prone: true })).toBe(2);
  });

  it('fires nothing with an arm lost', () => {
    expect(fires(lost('left_arm'))).toEqual([]);
    expect(proneFireBlockedReason(lost('left_arm'), at('head'))).toBe(
      "A prone 'Mech needs both arms to fire",
    );
  });

  it('leans on its last arm under the Core rule, at no more than +2', () => {
    expect(fires(lost('left_arm'), CORE)).toEqual(['head', 'left_torso']);
    expect(proneFireModifier(lost('left_arm'))).toBe(2);
    expect(fires(lost('left_arm', 'right_arm'), CORE)).toEqual([]);
  });

  it('fires the arm it declares first, whichever it is', () => {
    const order = (...declaredWeaponIds: string[]) =>
      ['left_arm', 'right_arm'].filter(
        (arm) =>
          !proneFireBlockedReason({ prone: true }, at(arm), {
            declaredWeaponIds,
            roster: [at('left_arm'), at('right_arm')],
          }),
      );
    expect(order('left_arm', 'right_arm')).toEqual(['left_arm']);
    expect(order('right_arm', 'left_arm')).toEqual(['right_arm']);
    expect(order('head')).toEqual(['left_arm', 'right_arm']);
  });

  it('counts a gun split over arm and torso as an arm weapon', () => {
    const unit = {
      prone: true,
      criticalSlotManifest: {
        left_arm: [{ weaponId: 'split' }],
        left_torso: [{ weaponId: 'split' }],
      },
    } as unknown as ProneShooter;
    expect(
      proneFireBlockedReason(unit, at('right_arm'), {
        declaredWeaponIds: ['split'],
        roster: [{ id: 'split', location: 'left_torso' }],
      }),
    ).toBe("A prone 'Mech fires the weapons of one arm only");
  });

  it('leaves a standing unit alone', () => {
    const standing = { destroyedLocations: ['left_arm', 'right_arm'] };
    expect(fires(standing as unknown as ProneShooter)).toEqual(PLACES);
    expect(proneFireModifier({})).toBe(0);
  });
});

describe('what a prone four-legged unit may fire', () => {
  const quad = { prone: true, isQuad: true };

  it('fires everything at no penalty on sound legs', () => {
    expect(fires(quad)).toEqual(PLACES);
    expect(proneFireModifier(quad)).toBe(0);
  });

  it.each([
    ['a hip hit', { ...quad, ...hip }],
    ['a rear leg lost', { ...lost('right_leg'), isQuad: true }],
    ['a front leg lost', { ...lost('right_arm'), isQuad: true }],
  ])('fires all but the rear legs, at +2, with %s', (_, unit) => {
    expect(fires(unit)).toEqual(PLACES.slice(0, 4));
    expect(proneFireModifier(unit)).toBe(2);
    expect(
      proneFireBlockedReason(unit, at('front_right_leg'), {
        declaredWeaponIds: ['left_arm'],
        roster: [at('left_arm')],
      }),
    ).toBe("A prone 'Mech fires the weapons of one front leg only");
  });

  it.each([
    ['both front legs', ['left_arm', 'right_arm']],
    ['three legs', ['left_arm', 'left_leg', 'right_leg']],
  ])('fires nothing with %s lost', (_, legs) => {
    expect(fires({ ...lost(...legs), isQuad: true }, CORE)).toEqual([]);
  });
});

describe('what a prone three-legged unit may fire', () => {
  const tripod = { prone: true, isTripod: true };

  it('fires both arms at +1 on sound legs, but no leg weapon', () => {
    expect(fires(tripod)).toEqual(PLACES.slice(0, 4));
    expect(proneFireBlockedReason(tripod, at('center_leg'))).toBeDefined();
    expect(proneFireModifier(tripod)).toBe(1);
    expect(
      proneFireBlockedReason(tripod, at('right_arm'), {
        declaredWeaponIds: ['left_arm'],
        roster: [at('left_arm')],
      }),
    ).toBeUndefined();
    expect(fires({ ...lost('left_arm'), isTripod: true })).not.toEqual([]);
  });

  it('follows the two-legged rules once a leg or hip is hit', () => {
    const hurt = { ...lost('center_leg'), isTripod: true };
    expect(proneFireModifier(hurt)).toBe(2);
    expect(proneFireModifier({ ...tripod, ...hip })).toBe(2);
    expect(
      fires({ ...lost('center_leg', 'left_arm'), isTripod: true }),
    ).toEqual([]);
  });
});
