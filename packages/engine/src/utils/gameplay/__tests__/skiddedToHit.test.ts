/**
 * What a unit that skidded this turn costs its own shots and the shots it
 * spots for (MegaMek 48fcb2f64 Compute.java:2811, 2865).
 */
import { describe, expect, it } from '@jest/globals';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  GameSide,
  MovementType,
  RangeBracket,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';

import { createHexGrid } from '../hexGrid';
import { resolveIndirectFire } from '../indirectFire';
import { buildSpotterCandidatesFromGameState } from '../indirectFireSpotters';
import { physicalAttackCircumstances } from '../physicalAttacks/circumstances';
import { calculateToHit } from '../toHit/calculate';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '../toHit/stateHydration';

const unit = (
  id: string,
  side: GameSide,
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState => ({
  ...createMinimalUnitState(id, side, { q: 0, r: 0 }),
  unitType: 'BattleMech',
  ...overrides,
});

const attackerModifier = (attacker: IUnitGameState) =>
  calculateToHit(
    buildWeaponAttackAttackerToHitState(attacker, 4),
    buildWeaponAttackTargetToHitState(unit('t', GameSide.Opponent), false, []),
    RangeBracket.Short,
    3,
  ).modifiers.find((modifier) => modifier.source === 'attacker_movement');

describe('a unit that skidded this turn', () => {
  it.each([MovementType.Run, MovementType.Walk])(
    'attacks at +3 after a %s, by weapon and by limb',
    (movementThisTurn) => {
      const skidded = unit('a', GameSide.Player, {
        movementThisTurn,
        skiddedThisTurn: true,
      });

      expect(attackerModifier(skidded)).toMatchObject({
        value: 3,
        description: 'Attacker ran and skidded: +3',
      });
      expect(
        physicalAttackCircumstances(skidded, undefined)
          .attackerMovementModifier,
      ).toBe(3);
    },
  );

  it('spots at the +2 of a runner, which Forward Observer does not cancel', () => {
    const spotter = unit('s', GameSide.Player, {
      position: { q: 2, r: 0 },
      movementThisTurn: MovementType.Walk,
      skiddedThisTurn: true,
      abilities: ['forward_observer'],
    });
    const state = { turn: 1, units: { s: spotter } } as unknown as IGameState;

    const result = resolveIndirectFire({
      attackerEntityId: 'a',
      attackerTeamId: GameSide.Player,
      attackerPosition: { q: 0, r: 0 },
      targetPosition: { q: 4, r: 0 },
      weaponId: 'lrm-15',
      attackerHasLOS: false,
      spotterCandidates: buildSpotterCandidatesFromGameState(state),
      grid: createHexGrid({ radius: 6 }),
    });

    expect(result).toMatchObject({
      toHitPenalty: 3,
      spotterWalked: false,
      forwardObserverApplied: false,
    });
  });
});
