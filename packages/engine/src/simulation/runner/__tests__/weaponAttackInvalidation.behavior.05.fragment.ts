/**
 * Behavior-class coverage for invalid ranged attacks.
 *
 * These tests lock the no-side-effects contract: invalid declarations emit
 * `AttackInvalid` and stop before to-hit, heat, ammo, damage, or per-turn fire
 * state changes.
 */

import { GameEventType, GameSide, type IGameState } from '@/types/gameplay';

import {
  AC20_WEAPON_ID,
  createAC20,
  createAmmoBin,
  createWeaponAttackState,
  runInvalidationScenario,
  withAttackerAmmo,
  assertNoCombatSideEffects,
} from './weaponAttackInvalidation.behavior.test-helpers';

describe('runAttackPhase invalid attacks', () => {
  it.each<{
    name: string;
    targetChange?: Partial<IGameState['units'][string]>;
    targetId?: string;
    details?: string;
  }>([
    { name: 'a missing', targetId: 'missing-target' },
    { name: 'a destroyed', targetChange: { destroyed: true } },
    { name: 'a same-side', targetChange: { side: GameSide.Player } },
    { name: 'a retreated', targetChange: { hasRetreated: true } },
    {
      name: 'an ejected',
      targetChange: { hasEjected: true },
      details: "Target 'opponent-1' has ejected",
    },
  ])(
    'emits AttackInvalid for $name target without combat side effects',
    ({ targetChange, targetId, details }) => {
      const ammoBin = createAmmoBin({
        weaponType: AC20_WEAPON_ID,
        remainingRounds: 4,
      });
      const initialState = createWeaponAttackState({ q: 3, r: 0 });
      const stateWithAmmo = withAttackerAmmo(
        {
          ...initialState,
          units: {
            ...initialState.units,
            'opponent-1': {
              ...initialState.units['opponent-1'],
              ...targetChange,
            },
          },
        },
        ammoBin,
      );

      const { events, result } = runInvalidationScenario({
        state: stateWithAmmo,
        weapon: createAC20(),
        targetId,
      });

      expect(events.map((event) => event.type)).toEqual([
        GameEventType.AttackInvalid,
      ]);
      expect(events[0].payload).toMatchObject({
        attackerId: 'player-1',
        targetId: targetId ?? 'opponent-1',
        weaponId: AC20_WEAPON_ID,
        reason: 'InvalidTarget',
        ...(details ? { details } : {}),
      });

      assertNoCombatSideEffects(result, stateWithAmmo, ammoBin);
    },
  );
});
