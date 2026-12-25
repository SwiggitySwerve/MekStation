/** MegaMek 48fcb2f64, Compute.java:1558-1650,2519-2526. */

import {
  battle,
  board,
  laser,
  missile,
} from '@/engine/__tests__/rangedProtoMechFixtures';
import { forecastByWeaponId } from '@/lib/battle-session/planning/attackForecast';
import { forecastOptionsForAttackPlan } from '@/lib/battle-session/planning/combatPlan';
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

function planning(
  range: number,
  settings: Parameters<typeof battle>[1] = {},
  indirect = false,
) {
  const session = battle(range, settings);
  const selected = {
    id: 'p1',
    state: session.currentState.units.p1,
    unit: session.units.find((u) => u.id === 'p1')!,
  };
  const attacker = buildWeaponAttackAttackerToHitState(
    selected.state,
    selected.unit.gunnery,
  );
  const target = buildWeaponAttackTargetToHitState(
    session.currentState.units.e1,
    false,
  );
  const weapon = indirect ? missile : laser;
  const weapons = [weaponToForecastInput(weapon)];
  const forecastOptions = forecastOptionsForAttackPlan({
    isIndirectFire: indirect,
    selected,
    session,
    targetUnitId: 'e1',
  });
  const [row] = buildToHitForecast(
    attacker,
    target,
    weapons,
    range,
    forecastOptions,
  );
  const status = weaponStatusForAttack(
    buildWeaponAttacks([weapon.id], [weapon])[0],
    selected.state,
  );
  const composer = forecastByWeaponId(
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
      unit: selected.state,
      session,
      grid: board,
      weapons: [status],
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    },
  );
  return { row, composer };
}

describe('ProtoMech sensor restrictions in forecasts', () => {
  it('labels the refused shot out of range and omits its composer row', () => {
    const { row, composer } = planning(5);
    expect(row).toMatchObject({
      outOfRange: true,
      hitProbability: 0,
      finalToHit: Infinity,
    });
    expect(composer.size).toBe(0);
  });
  it.each([
    { range: 7, hits: 0 as const, tn: 10 },
    { range: 7, spotter: 1, tn: 8 },
    { range: 7, spotter: 3, tn: 10 },
    { range: 5, spotter: 2, tn: 6 },
  ])(
    'prices the modal and composer from the same bracket %j',
    ({ range, tn, ...options }) => {
      const { row, composer } = planning(range, options);
      expect(row).toMatchObject({ outOfRange: false, finalToHit: tn });
      expect(composer.get(laser.id)).toMatchObject({ finalToHit: tn });
    },
  );
  it('does not rescue an indirect assignment through a direct C3 benefit', () => {
    const { row, composer } = planning(5, { spotter: 1 }, true);
    expect(composer.size).toBe(0);
    expect(row.outOfRange).toBe(true);
  });
  it('prices an effective Long C3 bracket at its hit probability', () => {
    const { row } = planning(7, { spotter: 3 });
    expect(row.hitProbability).toBe(17);
  });
  it('refuses a Long shot when the head is gone', () => {
    const { row } = planning(5, { hits: 'destroyed' });
    expect(row.outOfRange).toBe(true);
  });
});
