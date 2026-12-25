/** MegaMek 48fcb2f64, Compute.java:1558-1650,2519-2526. */

import {
  battle,
  board,
  laser,
  missile,
} from '@/engine/__tests__/rangedProtoMechFixtures';
import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import { weaponStatusForAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import {
  buildToHitForecast,
  weaponToForecastInput,
} from '@/utils/gameplay/toHit/forecast';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit/stateHydration';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

/** The composer's row and weapon option for one assigned shot. */
function planning(
  range: number,
  settings: Parameters<typeof battle>[1] = {},
  indirect = false,
) {
  const session = battle(range, settings);
  const state = session.currentState.units.p1;
  const weapon = indirect ? missile : laser;
  const status = weaponStatusForAttack(
    buildWeaponAttacks([weapon.id], [weapon])[0],
    state,
  );
  const { forecasts, focusedCombat } = projectComposerAssignments(
    {
      focusedTargetId: 'e1',
      composedTwist: null,
      assignments: [
        {
          weaponId: weapon.id,
          targetId: 'e1',
          ...(indirect ? { mode: 'Indirect' as const } : {}),
        },
      ],
    },
    {
      active: true,
      attackerId: 'p1',
      unit: state,
      session,
      grid: board,
      weapons: [status],
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    },
  );
  return { option: focusedCombat?.weaponRangeOptions[0], composer: forecasts };
}

/** The forecast builder's row for the laser, with no network to help it. */
function builderRow(
  range: number,
  settings: Parameters<typeof battle>[1] = {},
) {
  const { p1, e1 } = battle(range, settings).currentState.units;
  const [row] = buildToHitForecast(
    buildWeaponAttackAttackerToHitState(p1, 4, undefined, undefined),
    buildWeaponAttackTargetToHitState(e1, false),
    [weaponToForecastInput(laser)],
    range,
  );
  return row;
}

describe('ProtoMech sensor restrictions in forecasts', () => {
  it('labels the refused shot out of range and omits its composer row', () => {
    expect(builderRow(5)).toMatchObject({
      outOfRange: true,
      hitProbability: 0,
      finalToHit: Infinity,
    });
    const { option, composer } = planning(5);
    expect(option).toMatchObject({ inRange: false });
    expect(option?.toHitNumber).toBeUndefined();
    expect(composer.size).toBe(0);
  });
  it.each([
    { range: 7, hits: 0 as const, tn: 10 },
    { range: 7, spotter: 1, tn: 8 },
    { range: 7, spotter: 3, tn: 10 },
    { range: 5, spotter: 2, tn: 6 },
  ])(
    'prices the weapon option and composer row from the same bracket %j',
    ({ range, tn, ...options }) => {
      const { option, composer } = planning(range, options);
      expect(option).toMatchObject({ inRange: true, toHitNumber: tn });
      expect(composer.get(laser.id)).toMatchObject({ finalToHit: tn });
    },
  );
  it('does not rescue an indirect assignment through a direct C3 benefit', () => {
    const { option, composer } = planning(5, { spotter: 1 }, true);
    expect(composer.size).toBe(0);
    expect(option).toMatchObject({ inRange: false });
  });
  it('prices an effective Long C3 bracket at its hit probability', () => {
    const { composer } = planning(7, { spotter: 3 });
    expect(composer.get(laser.id)?.hitProbability).toBe(17);
  });
  it('refuses a Long shot when the head is gone', () => {
    expect(builderRow(5, { hits: 'destroyed' }).outOfRange).toBe(true);
    expect(planning(5, { hits: 'destroyed' }).option).toMatchObject({
      inRange: false,
    });
  });
});
