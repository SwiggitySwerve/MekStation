/**
 * Behavior-class coverage for invalid ranged attacks.
 *
 * These tests lock the no-side-effects contract: invalid declarations emit
 * `AttackInvalid` and stop before to-hit, heat, ammo, damage, or per-turn fire
 * state changes.
 */

import {
  GameEventType,
  GameSide,
  type IGameState,
  type IHexGrid,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';

import {
  AC20_WEAPON_ID,
  createAC20,
  createAmmoBin,
  createUnit,
  createGroundedDropShipBlockedGrid,
  createLandToUnderwaterGrid,
  createUnderwaterSeparatedByClearGrid,
  createSameBuildingBlockedGrid,
  createSameBuildingLevelBlockedGrid,
  createWeaponAttackState,
  runInvalidationScenario,
  withAttackerAmmo,
  assertNoCombatSideEffects,
} from './weaponAttackInvalidation.behavior.test-helpers';

describe('runAttackPhase invalid attacks', () => {
  it.each<{
    name: string;
    target: { q: number; r: number };
    grid: IHexGrid;
    blocked: Partial<ReturnType<typeof calculateLOS>>;
    dropShip?: boolean;
  }>([
    {
      name: 'emits AttackInvalid when a represented grounded DropShip blocks direct LOS',
      target: { q: 4, r: 0 },
      grid: createGroundedDropShipBlockedGrid(),
      blocked: { blockedBy: { q: 2, r: 0 } },
      dropShip: true,
    },
    {
      name: 'emits AttackInvalid for source-backed land-to-underwater no-LOS declarations without combat side effects',
      target: { q: 3, r: 0 },
      grid: createLandToUnderwaterGrid({ q: 3, r: 0 }),
      blocked: {
        blockedBy: { q: 3, r: 0 },
        blockingTerrain: TerrainType.Water,
      },
    },
    {
      name: 'emits AttackInvalid for underwater sightlines broken by an elevated intervening clear hex without combat side effects',
      target: { q: 4, r: 0 },
      grid: createUnderwaterSeparatedByClearGrid({ q: 4, r: 0 }),
      blocked: {
        blockedBy: { q: 2, r: 0 },
        blockingTerrain: TerrainType.Water,
      },
    },
    {
      name: 'emits AttackInvalid for represented same-building no-LOS declarations without combat side effects',
      target: { q: 4, r: 0 },
      grid: createSameBuildingBlockedGrid(),
      blocked: {
        blockedBy: { q: 3, r: 0 },
        blockingTerrain: TerrainType.Building,
      },
    },
    {
      name: 'emits AttackInvalid for represented same-building endpoint elevation LOS blockers without combat side effects',
      target: { q: 3, r: 0 },
      grid: createSameBuildingLevelBlockedGrid(),
      blocked: {
        blockedBy: { q: 2, r: 0 },
        blockingTerrain: TerrainType.Building,
      },
    },
  ])('$name', ({ target, grid, blocked, dropShip }) => {
    const ammoBin = createAmmoBin({
      weaponType: AC20_WEAPON_ID,
      remainingRounds: 4,
    });
    const baseState = createWeaponAttackState(target);
    const initialState: IGameState = dropShip
      ? {
          ...baseState,
          units: {
            ...baseState.units,
            'dropship-1': {
              ...createUnit('dropship-1', GameSide.Opponent, { q: 2, r: 0 }),
              unitType: 'DropShip',
              isAirborne: false,
            },
          },
        }
      : baseState;
    const stateWithAmmo = withAttackerAmmo(initialState, ammoBin);

    expect(
      calculateLOS(
        stateWithAmmo.units['player-1'].position,
        stateWithAmmo.units['opponent-1'].position,
        grid,
        undefined,
        undefined,
        dropShip
          ? {
              occupants: {
                'dropship-1': {
                  id: 'dropship-1',
                  unitType: 'DropShip',
                  airborne: false,
                },
              },
            }
          : undefined,
      ),
    ).toMatchObject({ hasLOS: false, ...blocked });

    const { events, result } = runInvalidationScenario({
      state: stateWithAmmo,
      weapon: createAC20(),
      grid,
    });

    expect(events.map((event) => event.type)).toEqual([
      GameEventType.AttackInvalid,
    ]);
    expect(events[0].payload).toMatchObject({
      attackerId: 'player-1',
      targetId: 'opponent-1',
      weaponId: AC20_WEAPON_ID,
      reason: 'NoLineOfSight',
    });

    assertNoCombatSideEffects(result, stateWithAmmo, ammoBin);
  });
});
