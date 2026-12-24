/** A refit keeps the damage of the parts it keeps, and only that. */
import type { RefitDesignPart } from '@/types/campaign/Refit';
import type { IDestroyedComponent } from '@/types/campaign/UnitCombatState';

import { damagedPartsAfterRefit } from '../refitDamagedParts';

const laser = (
  location: string,
  slotIndex: number,
  weaponId: string,
  added = false,
): RefitDesignPart => ({
  location,
  slotIndex,
  componentType: 'weapon',
  componentName: 'Medium Laser',
  weaponId,
  ...(added && { added: true }),
});

const broken: IDestroyedComponent = {
  location: 'left_arm',
  slot: 5,
  componentType: 'weapon',
  name: 'Medium Laser',
  destroyedAt: 'match-1',
  hits: [
    {
      location: 'left_arm',
      slotIndex: 5,
      componentType: 'weapon',
      componentName: 'Medium Laser',
      weaponId: 'old-laser-1',
      effect: 'destroyed',
      destroyed: true,
    },
  ],
};

it('keeps the damage of a part left where it was, under its new id', () => {
  const [kept] = damagedPartsAfterRefit(
    [broken],
    [laser('left_arm', 5, 'new-laser-1')],
  );
  expect(kept.hits).toEqual([{ ...broken.hits![0], weaponId: 'new-laser-1' }]);
});

it('moves the damage with a moved part but keeps the place its ticket names', () => {
  const [moved] = damagedPartsAfterRefit(
    [broken],
    [laser('left_torso', 11, 'new-laser-1', true)],
  );
  expect(moved).toMatchObject({
    location: 'left_arm',
    slot: 5,
    hits: [{ location: 'left_torso', slotIndex: 11, weaponId: 'new-laser-1' }],
  });
});

it('forgets a removed part and never damages its undamaged twin', () => {
  expect(
    damagedPartsAfterRefit([broken], [laser('right_arm', 5, 'new-laser-1')]),
  ).toEqual([]);
});

it('keeps an older record’s part while the design has one of that name', () => {
  const { hits: _hits, ...named } = broken;
  const twin = [laser('right_arm', 5, 'new-laser-1')];
  expect(damagedPartsAfterRefit([named], twin)).toEqual([named]);
  expect(damagedPartsAfterRefit([named], [])).toEqual([]);
  // A saved part with an empty list of hits says no more than one without.
  const empty = { ...broken, hits: [] };
  const added = [laser('right_arm', 5, 'new-laser-1', true)];
  expect(damagedPartsAfterRefit([empty], added)).toEqual([empty]);
  expect(damagedPartsAfterRefit([empty], [])).toEqual([]);
});

it('keeps everything when the order recorded no parts', () => {
  expect(damagedPartsAfterRefit([broken], undefined)).toEqual([broken]);
});
