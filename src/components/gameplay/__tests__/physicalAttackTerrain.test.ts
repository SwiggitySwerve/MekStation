/** The number shown for a melee attack counts the target's hex, as the declared
 * one does (Compute.java:3184-3337, MegaMek 48fcb2f64a1b). */
import type { IHexGrid } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { GamePhase } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { physicalOptionsByTarget } from '../GameplayLayout.physicalAttacks';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

it('adds 2 for heavy woods and takes 2 off for a stuck target', () => {
  const { session } = catalogBattle(ATLAS, 1);
  while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack) {
    session.advancePhase();
  }
  const battle = session.getSession();
  const { target } = battle.currentState.units;
  const open = createRecoveredGridFromSession(battle);
  const key = coordToKey(target.position);
  const woods: IHexGrid = {
    ...open,
    hexes: new Map(open.hexes).set(key, {
      ...open.hexes.get(key)!,
      terrain: TerrainType.HeavyWoods,
    }),
  };
  const kick = (grid: IHexGrid, isStuck: boolean) =>
    physicalOptionsByTarget(
      {
        ...battle,
        currentState: {
          ...battle.currentState,
          units: {
            ...battle.currentState.units,
            target: { ...target, isStuck },
          },
        },
      },
      new Map(),
      'attacker',
      grid,
    ).target.find(({ attackType }) => attackType === 'kick')!.toHit.finalToHit;

  const plain = kick(open, false);
  expect(Number.isFinite(plain)).toBe(true);
  expect(kick(woods, false)).toBe(plain + 2);
  expect(kick(open, true)).toBe(plain - 2);
});
