/** Field works on the ground of other climates: dry, frozen and without air. */
import type { MapSide } from '@/types/battlefield/Battlefield';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  type Landform,
  type SiteClimate,
  type SiteWater,
  SITE_CLIMATES,
  SITE_WATERS,
} from '@/types/battlefield/SiteProfile';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { coordOf } from '../board';
import { siteProfile } from '../climate';
import { CLIMATE_TABLE } from '../climateTable';
import { DRY, hexesOf, range } from '../draft';
import { generateBattlefield } from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { joinRows, openLanes } from '../lanes';
import { mixSeed } from '../mixSeed';
import { canMake, worksRefusal } from '../pairs';
import { newWork } from '../settlement/site';
import { layWorks } from '../works';

/** Every climate with the landforms and waters it has and works are laid on. */
const PLACES = SITE_CLIMATES.flatMap((climate) => {
  const { landforms, waters } = CLIMATE_TABLE[climate];
  return (Object.keys(landforms) as Landform[])
    .filter(
      (landform) =>
        !worksRefusal({ landform, settlement: 'none' }, hexagonOf(8)),
    )
    .flatMap((landform) =>
      SITE_WATERS.filter((w) => waters[w] && canMake(landform, w)).map(
        (water): readonly [SiteClimate, Landform, SiteWater] => [
          climate,
          landform,
          water,
        ],
      ),
    );
});
const sideOf = (seed: number): MapSide => (seed % 2 ? 'south' : 'north');

it('has the climates and waters a planet can give', () => {
  expect(PLACES).toContainEqual(['frozen', 'hills', 'frozen_lake']);
  expect(PLACES).toContainEqual(['frozen', 'valley', 'frozen_river']);
  expect(PLACES).toContainEqual(['desert', 'plain', 'dry_bed']);
  expect(PLACES).toContainEqual(['airless', 'hills', 'none']);
});

it.each(PLACES)(
  'changes only firm dry ground without ice: %s %s %s',
  (climate, landform, water) => {
    for (const radius of SUPPORTED_MAP_RADII)
      for (let seed = 1; seed <= (radius > 8 ? 3 : 8); seed++) {
        const site = siteProfile(
          undefined,
          seed,
          { climate, landform, water },
          radius,
        );
        const draft = makeGround(
          site,
          hexagonOf(radius),
          new SeededRandom(mixSeed(seed, 0)),
        );
        openLanes(draft);
        joinRows(draft);
        const before = hexesOf(draft);
        const works = layWorks(
          newWork(draft, new SeededRandom(0)),
          { kind: 'ramparts', holder: sideOf(seed) },
          new SeededRandom(mixSeed(mixSeed(seed, 0), 0x3a7)),
        );
        if (!works) continue;
        const own = new Set([...works.ramparts, ...works.bunkers]);
        const wrong = Array.from(own).filter(
          (i) =>
            draft.depth[i] !== DRY ||
            draft.bed[i] === 1 ||
            before[i]!.features.some(
              ({ type }) =>
                type === TerrainType.Ice || type === TerrainType.Swamp,
            ),
        );
        expect({
          radius,
          seed,
          wrong: wrong.map((i) => coordOf(draft.board, i)),
        }).toEqual({ radius, seed, wrong: [] });
        const after = hexesOf(draft);
        expect(
          range(draft.board.count).filter(
            (i) =>
              !own.has(i) &&
              JSON.stringify(after[i]) !== JSON.stringify(before[i]),
          ),
        ).toEqual([]);
      }
  },
);

it.each(PLACES)(
  'gives a map that keeps every guarantee: %s %s %s',
  (climate, landform, water) => {
    for (const radius of [8, 12] as const)
      for (let seed = 1; seed <= (radius > 8 ? 2 : 4); seed++) {
        const result = generateBattlefield({
          site: siteProfile(
            undefined,
            seed,
            { climate, landform, water, settlement: 'none' },
            radius,
          ),
          seed,
          radius,
          works: { kind: 'ramparts', holder: sideOf(seed) },
        });
        if (!result.ok) throw new Error(JSON.stringify(result.faults));
        const { hexes } = result.battlefield;
        expect(guaranteeFaults(hexes, hexagonOf(radius))).toEqual([]);
      }
  },
);
