/** A new campaign asks for the designs of its whole roster at once. */
import { holdCatalogReads } from '@/engine/__tests__/heldCatalogReads.test-helpers';
import {
  getCanonicalUnitService,
  resetCanonicalUnitService,
} from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';

import { resolveMissingUnitMaxStates } from '../unitMaxStateResolver';

const REFS = ['atlas-as7-d', 'locust-lct-1v', 'atlas-as7-d', 'marauder-mad-3r'];

const roster = (refs: readonly string[]) =>
  refs.map((unitRef, i) => ({
    unitId: `unit-${i}`,
    unitRef,
    unitSource: 'canonical',
  }));

beforeEach(() => resetCanonicalUnitService());
afterEach(() => jest.restoreAllMocks());

it('gives every unit its limits whichever design arrives first', async () => {
  const inOrder = holdCatalogReads('first');
  const first = await resolveMissingUnitMaxStates(roster(REFS), undefined);
  expect(inOrder.asked).toEqual([
    'Atlas AS7-D',
    'Locust LCT-1V',
    'Marauder MAD-3R',
  ]);
  expect(inOrder.mostWaiting).toBe(3);

  resetCanonicalUnitService();
  holdCatalogReads('last');
  const last = await resolveMissingUnitMaxStates(roster(REFS), undefined);
  expect(Object.keys(last)).toEqual(['unit-0', 'unit-1', 'unit-2', 'unit-3']);
  expect(JSON.stringify(last)).toBe(JSON.stringify(first));
});

it('leaves out only the unit whose design cannot be read', async () => {
  holdCatalogReads('last', ['Locust LCT-1V']);
  const limits = await resolveMissingUnitMaxStates(roster(REFS), undefined);
  expect(Object.keys(limits)).toEqual(['unit-0', 'unit-2', 'unit-3']);
});

it('reads a saved version shared by several units once', async () => {
  holdCatalogReads('first');
  const { id: _, ...atlas } =
    (await getCanonicalUnitService().getById('atlas-as7-d'))!;
  const read = jest
    .spyOn(customUnitApiService, 'getVersion')
    .mockImplementation(async (id, version) => ({
      version,
      savedAt: '',
      notes: null,
      revertSource: null,
      data: { ...atlas, id } as never,
    }));
  const units = [2, 2, 3].map((sourceVersion, i) => ({
    unitId: `unit-${i}`,
    unitRef: 'custom-a',
    unitSource: 'custom',
    sourceVersion,
  }));

  const limits = await resolveMissingUnitMaxStates(units, undefined);

  expect(
    Object.values(limits).map((entry) => entry.designRevision?.version),
  ).toEqual([2, 2, 3]);
  expect(read.mock.calls).toEqual([
    ['custom-a', 2],
    ['custom-a', 3],
  ]);
});

it('takes the first entry of a repeated roster id that gives limits', async () => {
  holdCatalogReads('last');
  const [atlas, locust] = roster(REFS);
  const limits = await resolveMissingUnitMaxStates(
    [
      { ...atlas, unitRef: 'no-such-unit' },
      { ...locust, unitId: 'unit-0' },
      atlas,
    ],
    undefined,
  );
  expect(limits['unit-0'].maxArmorPerLocation.head).toBe(8);
});
