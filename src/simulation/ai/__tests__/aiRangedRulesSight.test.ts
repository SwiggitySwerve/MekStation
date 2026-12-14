/**
 * @spec openspec/specs/to-hit-resolution/spec.md
 * Recorded ranged house rules reach the live AI only through
 * `withAttackSight`, which copies `currentState.rangedRules` onto the shooter
 * projected by `toAIUnitState`. Every production weapon-attack entry point
 * (`GameEngine.phases.runAttackPhase`,
 * `InteractiveSession.ai.chooseInteractiveWeaponAttack`,
 * `runner/phases/weaponAttackUnit`) calls it before
 * `BotPlayer.playAttackPhase(shooter, enemies, undefined, grid)`.
 *
 * Known shot from `openspec/planning/CAMPAIGN-HOUSE-RULES.md` "First two
 * settings": gunnery 4, short range, two pilot wounds, a hull-down
 * BattleMech target in partial cover. Required rolls are 8 (defaults),
 * 6 (wound penalty off), 9 (stacking on) and 7 (both changed).
 */

import { describe, expect, it } from '@jest/globals';

import type { IGameState, IHexGrid, IUnitGameState } from '@/types/gameplay';
import type { HouseRuleValues } from '@/types/gameplay/HouseRules';

import { toAIUnitState } from '@/engine/GameEngine.helpers';
import { Facing, GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IWeapon } from '../types';

import { SeededRandom } from '../../core/SeededRandom';
import { createMinimalUnitState } from '../../runner/SimulationRunnerSupport';
import { withAttackSight } from '../AIAttackSight';
import { estimateAIAttackToHit } from '../AITargetToHitEstimate';
import { scoreTarget } from '../AttackAI';
import { BotPlayer } from '../BotPlayer';

function laser(id: string, damage: number): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

// The elevated hex between attacker and covered target gives partial cover.
const base = createHexGrid({ radius: 6 });
const hexes = new Map(base.hexes);
const ridgeKey = coordToKey({ q: 1, r: 0 });
const ridge = hexes.get(ridgeKey);
if (!ridge) throw new Error('Missing ridge hex');
hexes.set(ridgeKey, { ...ridge, elevation: 1 });
const grid: IHexGrid = { config: base.config, hexes };
const attackerWeapon = laser('ml-a', 5);

const attackerUnit: IUnitGameState = {
  ...createMinimalUnitState('ai-1', GameSide.Opponent, { q: 0, r: 0 }),
  facing: Facing.Southeast,
  secondaryFacing: Facing.Southeast,
  pilotWounds: 2,
};
const coveredUnit: IUnitGameState = {
  ...createMinimalUnitState('covered', GameSide.Player, { q: 2, r: 0 }),
  hullDown: true,
};
const openUnit: IUnitGameState = createMinimalUnitState(
  'open',
  GameSide.Player,
  { q: 0, r: 2 },
);

function stateWith(rangedRules?: HouseRuleValues): IGameState {
  return {
    gameId: 'ranged-rules-ai',
    status: GameStatus.Active,
    turn: 2,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: {
      [attackerUnit.id]: attackerUnit,
      [coveredUnit.id]: coveredUnit,
      [openUnit.id]: openUnit,
    },
    turnEvents: [],
    ...(rangedRules && { rangedRules }),
  };
}

function sightedShot(rangedRules?: HouseRuleValues) {
  const attacker = toAIUnitState(attackerUnit, [attackerWeapon], 4);
  // Threat is sum(weapon damage) / gunnery, so 10 vs 6 sets up one flip.
  const covered = toAIUnitState(coveredUnit, [laser('ml-c', 10)], 4);
  const open = toAIUnitState(openUnit, [laser('ml-o', 6)], 4);
  const enemies = [covered, open];
  const shooter = withAttackSight(attacker, enemies, grid, {
    currentState: stateWith(rangedRules),
    events: [],
  });
  return { shooter, covered, open, enemies };
}

describe('AI ranged house rules through withAttackSight', () => {
  it('uses the MekStation v1 defaults when the battle records no ranged rules', () => {
    const { shooter, covered } = sightedShot();
    expect(shooter.rangedRules).toBeUndefined();
    expect(
      estimateAIAttackToHit(shooter, covered, { grid, weapon: attackerWeapon })
        .finalToHit,
    ).toBe(8);
  });

  // [wound penalty, hull-down cover, covered TN, open TN, chosen target]
  // Score = (target damage / 4) * (1 - TN / 12).
  it.each<[0 | 1, 'replace' | 'stack', number, number, 'covered' | 'open']>([
    [1, 'replace', 8, 6, 'covered'],
    [0, 'replace', 6, 4, 'covered'],
    [1, 'stack', 9, 6, 'open'],
    [0, 'stack', 7, 4, 'covered'],
  ])(
    'penalty %i with %s: covered TN %i, open TN %i, AI picks %s',
    (rangedPenaltyPerWound, hullDownCover, coveredTN, openTN, pick) => {
      const rules: HouseRuleValues = { rangedPenaltyPerWound, hullDownCover };
      const { shooter, covered, open, enemies } = sightedShot(rules);

      expect(shooter.rangedRules).toEqual(rules);
      expect(
        estimateAIAttackToHit(shooter, covered, {
          grid,
          weapon: attackerWeapon,
        }),
      ).toMatchObject({ finalToHit: coveredTN, impossible: false });
      expect(
        estimateAIAttackToHit(shooter, open, { grid, weapon: attackerWeapon }),
      ).toMatchObject({ finalToHit: openTN, impossible: false });

      expect(scoreTarget(shooter, covered, undefined, { grid })).toBeCloseTo(
        (10 / 4) * (1 - coveredTN / 12),
        6,
      );
      expect(scoreTarget(shooter, open, undefined, { grid })).toBeCloseTo(
        (6 / 4) * (1 - openTN / 12),
        6,
      );

      const event = new BotPlayer(new SeededRandom(42)).playAttackPhase(
        shooter,
        enemies,
        undefined,
        grid,
      );
      expect(event?.payload.targetId).toBe(pick);
    },
  );
});
