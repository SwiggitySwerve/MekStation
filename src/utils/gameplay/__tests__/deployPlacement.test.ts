/**
 * deployPlacementsFor: the one GameCreated deploy rule shared by the
 * engine reducer (applyGameCreated) and the replay hex-map projection.
 *
 * @spec openspec/specs/game-state-management/spec.md (GameCreated Event Handler)
 */

import { Facing, GameSide } from '@/types/gameplay';

import { deployPlacementsFor, readBattleDeployment } from '../deployPlacement';
import { coordToKey, hexDistance } from '../hexMath';

describe('deployPlacementsFor', () => {
  it('places three Player units at q=-2,-1,0 on r=5 facing North', () => {
    const placements = deployPlacementsFor([
      { side: GameSide.Player },
      { side: GameSide.Player },
      { side: GameSide.Player },
    ]);

    expect(placements).toEqual([
      { position: { q: -2, r: 5 }, facing: Facing.North },
      { position: { q: -1, r: 5 }, facing: Facing.North },
      { position: { q: 0, r: 5 }, facing: Facing.North },
    ]);
  });

  it('counts q per side when the sides interleave', () => {
    const placements = deployPlacementsFor([
      { side: GameSide.Opponent },
      { side: GameSide.Player },
      { side: GameSide.Opponent },
      { side: GameSide.Player },
    ]);

    expect(placements).toEqual([
      { position: { q: -2, r: -5 }, facing: Facing.South },
      { position: { q: -2, r: 5 }, facing: Facing.North },
      { position: { q: -1, r: -5 }, facing: Facing.South },
      { position: { q: -1, r: 5 }, facing: Facing.North },
    ]);
  });

  it('returns no placements for no units', () => {
    expect(deployPlacementsFor([])).toEqual([]);
  });

  it('fits new battles on a small board without overlapping or moving published deployments', () => {
    const sides = [
      GameSide.Player,
      GameSide.Opponent,
      GameSide.Player,
      GameSide.Opponent,
    ];
    const units = sides.map((side, index) => ({
      side,
      id: String(index),
      name: 'Mech',
      unitRef: 'design',
      pilotRef: 'pilot',
      gunnery: 4,
      piloting: 5,
    }));
    const historical = deployPlacementsFor(units);
    expect(
      readBattleDeployment({
        units,
        config: {
          mapRadius: 1,
          turnLimit: 0,
          victoryConditions: [],
          optionalRules: [],
        },
      }).placements,
    ).toEqual(historical);
    expect(deployPlacementsFor(units, 8)).toEqual(historical);
    const placements = deployPlacementsFor(units, 1);
    expect(new Set(placements.map((p) => coordToKey(p.position))).size).toBe(
      units.length,
    );
    placements.forEach(({ position }, i) => {
      expect(hexDistance(position, { q: 0, r: 0 })).toBeLessThanOrEqual(1);
      expect(Math.sign(position.r)).toBe(sides[i] === GameSide.Player ? 1 : -1);
    });
    expect(() => deployPlacementsFor([...units, ...units], 1)).toThrow(
      /deployment/,
    );
  });
});
