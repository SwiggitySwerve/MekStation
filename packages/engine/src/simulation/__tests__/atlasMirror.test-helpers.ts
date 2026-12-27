import { catalogUnitById } from '@/__tests__/helpers/catalogUnits.test-helpers';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { GameSide } from '@/types/gameplay';

import type { IHydratedUnitData } from '../runner/UnitHydration';

/** A 1v1 Atlas AS7-D hydration map, `player-1` against `opponent-1`. */
export function buildAtlasMirrorHydration(): ReadonlyMap<
  string,
  IHydratedUnitData
> {
  const atlas = catalogUnitById('atlas-as7-d');
  if (!atlas) throw new Error('Atlas catalog miss');
  expect(adaptUnitFromData(atlas).weapons.length).toBe(7);

  const map = new Map<string, IHydratedUnitData>();
  map.set('player-1', {
    runnerUnitId: 'player-1',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    fullUnit: atlas,
    gunnery: 4,
    piloting: 5,
  });
  map.set('opponent-1', {
    runnerUnitId: 'opponent-1',
    side: GameSide.Opponent,
    position: { q: 0, r: 0 },
    fullUnit: atlas,
    gunnery: 4,
    piloting: 5,
  });
  return map;
}
