/** A design that keeps its slots answers as the plain design does. */
import type { IMechCostUnit } from '../mechCostSlots';

import atlasFile from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { mechCostSlots, withCostSlots } from '../mechCostSlots';

const atlas = atlasFile as unknown as IMechCostUnit;

it('shares the slots with its copies until they get other slots', () => {
  const kept = withCostSlots(atlas);
  expect(mechCostSlots(kept)).toEqual(mechCostSlots(atlas));
  expect(mechCostSlots({ ...kept, techBase: 'CLAN' })).toBe(
    mechCostSlots(kept),
  );
  const criticalSlots = { HEAD: ['Hatchet', null, 'Hatchet'] };
  const changed = mechCostSlots({ ...kept, criticalSlots });
  expect(changed).toEqual(mechCostSlots({ ...atlas, criticalSlots }));
  expect(changed.map(({ location, key }) => [location, key])).toEqual([
    ['HEAD', 'hatchet'],
    ['HEAD', 'hatchet'],
  ]);
  expect(mechCostSlots(kept)).toEqual(mechCostSlots(atlas));
});

it('adds nothing that is saved', () => {
  const kept = withCostSlots(atlas);
  mechCostSlots(kept);
  expect(JSON.stringify(kept)).toBe(JSON.stringify(atlas));
});
