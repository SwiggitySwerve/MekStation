/**
 * Total Warfare p. 43: two life-support hits disable the subsystem. The effect
 * must flag `lifeSupportDisabled = true` at the second hit and onward.
 * `applyLifeSupportHit` tracks the hit counter via
 * `IComponentDamageState.lifeSupport` and emits
 * `CriticalEffectType.LifeSupportHit`.
 */

import { CriticalEffectType } from '@/types/gameplay';

import type { IComponentDamageState } from '../types';

import { buildDefaultComponentDamageState as emptyDamage } from '../../componentDamage';
import { applyLifeSupportHit } from '../sensorEffects';

describe('applyLifeSupportHit — 2-hit destruction', () => {
  it.each([
    { name: 'first hit is not disabling', from: 0, to: 1, disabled: undefined },
    { name: 'second hit disables', from: 1, to: 2, disabled: true },
    { name: 'later hits stay disabled', from: 5, to: 6, disabled: true },
  ])('$name ($from to $to hits)', ({ from, to, disabled }) => {
    const damage: IComponentDamageState = {
      ...emptyDamage(),
      lifeSupport: from,
    };
    const { effect, updatedDamage } = applyLifeSupportHit(damage);

    expect(effect.type).toBe(CriticalEffectType.LifeSupportHit);
    expect(effect.lifeSupportDisabled).toBe(disabled);
    expect(updatedDamage.lifeSupport).toBe(to);
  });
});
