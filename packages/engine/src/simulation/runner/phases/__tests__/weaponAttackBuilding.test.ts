/** The simulator's hits on a unit inside a building, and the building falling. */
import type { IDamageAppliedPayload, IGameEvent } from '@/types/gameplay';

import { GameEventType, TerrainType } from '@/types/gameplay';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { runCollapses } from '../runnerFires';
import { resolveWeaponHit } from '../weaponAttackHitResolution';
import { resolveArgs } from './weaponAttackPartialCover.fixtures';

it('takes the building’s part off a hit, then drops it on the unit', () => {
  const events: IGameEvent[] = [];
  const coord = { q: 1, r: 0 };
  const grid = {
    config: { radius: 2 },
    hexes: new Map([
      [
        '1,0',
        {
          coord,
          occupantId: null,
          elevation: 0,
          terrain: terrainStringFromFeatures([
            {
              type: TerrainType.Building,
              level: 2,
              constructionFactor: 1,
            },
          ]),
        },
      ],
    ]),
  };
  // Location 7 (center torso); then the collapse rolls a punch location.
  const args = { ...resolveArgs(events, false, [3, 4]), grid };
  const struck = resolveWeaponHit(args);
  const damage = () =>
    events
      .filter(({ type }) => type === GameEventType.DamageApplied)
      .map(({ payload }) => (payload as IDamageAppliedPayload).damage);

  expect(damage()).toEqual([4]);
  expect(grid.hexes.get('1,0')?.terrain).toBe(TerrainType.Rubble);

  runCollapses(struck, { events, gameId: args.gameId, grid }, 0, () => 3);
  // A tenth of factor 1 times two floors, rounded up.
  expect(damage()).toEqual([4, 1]);
});
