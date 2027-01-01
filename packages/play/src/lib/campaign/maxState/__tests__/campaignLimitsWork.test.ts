/**
 * Opening a campaign reads each distinct design once and its critical slots
 * once, and gives every unit the limits and prices a read of its own would.
 */
import type { AssignedDesignResult } from '@/types/campaign/AssignedDesign';

import { adaptAssignedConstruction } from '@/engine/adapters/adaptAssignedDesign';
import { mechCostSlots } from '@/lib/unit-cost/mechCostSlots';
import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/criticalSlotToken';
import { logger } from '@/utils/logger';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { catalogEntry } from '../../markets/__tests__/unitMarketCatalog.test-helpers';
import { UNIT_MARKET_DESIGNS } from '../../markets/unitMarketDesigns';
import { partsMountedIn } from '../splitWeapons';
import { reconcileAssignedUnitMaxStates } from '../unitMaxStateResolver';
import { unitNewPrice } from '../unitNewPrice';

// Both are re-exported bindings, which `jest.spyOn` cannot replace.
jest.mock('@/engine/adapters/adaptAssignedDesign', () => {
  const actual = jest.requireActual<
    typeof import('@/engine/adapters/adaptAssignedDesign')
  >('@/engine/adapters/adaptAssignedDesign');
  return {
    ...actual,
    adaptAssignedConstruction: jest.fn(actual.adaptAssignedConstruction),
  };
});
jest.mock('@/services/units/unitLoaderService/criticalSlotToken', () => {
  const actual = jest.requireActual<
    typeof import('@/services/units/unitLoaderService/criticalSlotToken')
  >('@/services/units/unitLoaderService/criticalSlotToken');
  return {
    ...actual,
    parseCriticalSlotToken: jest.fn(actual.parseCriticalSlotToken),
  };
});

const adapt = jest.mocked(adaptAssignedConstruction);
const parseSlot = jest.mocked(parseCriticalSlotToken);

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const units = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    unitId: `u${i + 1}`,
    unitRef: atlas.id,
    unitSource: 'canonical' as const,
  }));
const bound = (design: unknown, digest = 'a'): AssignedDesignResult =>
  ({
    kind: 'bound',
    unitSource: 'canonical',
    design: copyOf(design),
    digest: digest.repeat(64),
  }) as AssignedDesignResult;

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

describe('units of one design', () => {
  it('are looked up one by one, and their design is read once', async () => {
    const lookup = jest.fn(async () => bound(atlas));
    const limits = await reconcileAssignedUnitMaxStates(
      units(4),
      undefined,
      lookup,
    );
    expect(lookup).toHaveBeenCalledTimes(4);
    expect(adapt).toHaveBeenCalledTimes(1);

    const alone = await reconcileAssignedUnitMaxStates(
      units(4).slice(3),
      undefined,
      lookup,
    );
    // Nothing is kept for the next load.
    expect(adapt).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(limits.get('u4'))).toBe(
      JSON.stringify(alone.get('u4')),
    );
  });

  it('get limits of their own', async () => {
    const limits = await reconcileAssignedUnitMaxStates(
      units(2),
      undefined,
      async () => bound(atlas),
    );
    const [one, two] = [limits.get('u1')!, limits.get('u2')!];
    expect({ ...one, unitId: 'u2' }).toEqual(two);
    expect(one.newPrice?.partPrices).toBeDefined();
    for (const [a, b] of [
      [one.maxArmorPerLocation, two.maxArmorPerLocation],
      [one.maxStructurePerLocation, two.maxStructurePerLocation],
      [one.maxAmmoPerBin, two.maxAmmoPerBin],
      [one.mountedParts, two.mountedParts],
      [one.mountedParts?.[0], two.mountedParts?.[0]],
      [one.assignedCopy, two.assignedCopy],
      [one.newPrice, two.newPrice],
      [one.newPrice?.partPrices, two.newPrice?.partPrices],
      [one.newPrice?.upkeep, two.newPrice?.upkeep],
    ])
      expect(a).not.toBe(b);
    expect(partsMountedIn(two, ['right_torso'])).toEqual(
      partsMountedIn(one, ['right_torso']),
    );
  });

  it('are read apart when their copies differ, whatever the digest says', async () => {
    const thin = copyOf(atlas);
    thin.armor.allocation.HEAD = 1;
    const limits = await reconcileAssignedUnitMaxStates(
      units(3),
      undefined,
      async ({ unitId }) =>
        unitId === 'u2'
          ? bound(thin)
          : bound(atlas, unitId === 'u3' ? 'b' : 'a'),
    );
    expect(adapt).toHaveBeenCalledTimes(2);
    expect(
      ['u1', 'u2', 'u3'].map((id) => limits.get(id)?.maxArmorPerLocation.head),
    ).toEqual([9, 1, 9]);
    expect(limits.get('u3')?.assignedCopy?.digest).toBe('b'.repeat(64));
  });

  it('are each reported when the design cannot be read', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const saved = await reconcileAssignedUnitMaxStates(
      units(1),
      undefined,
      async () => bound(atlas),
    );
    const changes = await reconcileAssignedUnitMaxStates(
      units(2),
      Object.fromEntries(saved) as never,
      async () => bound({ ...atlas, id: 'another-design' }),
    );
    // A unit that had limits loses them; one without stays without.
    expect([...changes]).toEqual([['u1', null]]);
    expect(
      warn.mock.calls.map(
        ([, details]) => (details as { unitId: string }).unitId,
      ),
    ).toEqual(['u1', 'u2']);
  });
});

describe('the price of a design', () => {
  it('reads its slots once', () => {
    const { length } = mechCostSlots(atlas as never);
    expect(length).toBeGreaterThan(40);
    parseSlot.mockClear();
    expect(unitNewPrice(atlas)?.partPrices).toBeDefined();
    expect(parseSlot).toHaveBeenCalledTimes(length);
  });

  it('does not read slots that it never asks for', () => {
    const { file } = catalogEntry(
      UNIT_MARKET_DESIGNS.find(({ kind }) => kind === 'vehicle')!,
    );
    const omni = { ...(file as object), isOmni: true };
    const price = unitNewPrice(omni);
    expect(price?.cBills).toBeGreaterThan(0);
    expect(unitNewPrice({ ...omni, criticalSlots: { BODY: [1] } })).toEqual(
      price,
    );
  });
});
