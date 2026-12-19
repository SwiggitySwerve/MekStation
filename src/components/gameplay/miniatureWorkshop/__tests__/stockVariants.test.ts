/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

import type { WorkshopEntry } from '../catalog';

import {
  matchesWorkshopQuery,
  matchingVariant,
  workshopVariants,
} from '../stockVariants';

const atlas: WorkshopEntry = {
  id: 'atlas-as7-d',
  chassis: 'Atlas',
  variant: 'AS7-D',
  tonnage: 100,
  variants: ['AS7-K2', 'AS7-D', 'AS7-K', 'AS7-K-DC'],
  variantIds: ['atlas-as7-k2', 'atlas-as7-d', 'atlas-as7-k', 'atlas-as7-k-dc'],
};

describe('workshop stock variants', () => {
  it('pairs each designation with its exact catalog id in reading order', () => {
    expect(workshopVariants(atlas)).toEqual([
      { id: 'atlas-as7-d', name: 'AS7-D' },
      { id: 'atlas-as7-k', name: 'AS7-K' },
      { id: 'atlas-as7-k-dc', name: 'AS7-K-DC' },
      { id: 'atlas-as7-k2', name: 'AS7-K2' },
    ]);
  });

  it('offers only the representative when ids are not aligned', () => {
    expect(workshopVariants({ ...atlas, variantIds: undefined })).toEqual([
      { id: 'atlas-as7-d', name: 'AS7-D' },
    ]);
  });

  it('prefers an exact designation over a longer one that contains it', () => {
    expect(matchingVariant(atlas, 'as7-k')?.id).toBe('atlas-as7-k');
    expect(matchingVariant(atlas, 'Atlas AS7-K2')?.id).toBe('atlas-as7-k2');
    expect(matchingVariant(atlas, 'atlas-as7-k-dc')?.id).toBe('atlas-as7-k-dc');
    expect(matchingVariant(atlas, 'K-D')?.id).toBe('atlas-as7-k-dc');
    const named = {
      ...atlas,
      variants: ['AS7-D-DC', 'DC'],
      variantIds: ['atlas-as7-d-dc', 'atlas-dc'],
    };
    expect(matchingVariant(named, 'dc')?.id).toBe('atlas-dc');
  });

  it('leaves the representative for a chassis-only or empty search', () => {
    expect(matchingVariant(atlas, 'atlas')).toBeUndefined();
    expect(matchingVariant(atlas, 'atl')).toBeUndefined();
    expect(matchingVariant(atlas, '  ')).toBeUndefined();
  });

  it('finds bodies by chassis, designation or exact id', () => {
    expect(matchesWorkshopQuery(atlas, 'atlas as7-k2')).toBe(true);
    expect(matchesWorkshopQuery(atlas, 'atlas-as7-k-dc')).toBe(true);
    expect(matchesWorkshopQuery(atlas, 'marauder')).toBe(false);
  });

  it('carries every stock id in the gallery index, with no equipment', () => {
    const units = getNodeCanonicalUnitService().getIndexSync({
      family: 'battlemechs',
      strict: true,
    });
    const entries = workshopEntries();
    const ids = entries.flatMap((entry) => {
      expect(Object.keys(entry).sort()).toEqual([
        'chassis',
        'id',
        'tonnage',
        'variant',
        'variantIds',
        'variants',
      ]);
      expect(entry.variantIds).toHaveLength(entry.variants.length);
      expect(entry.variantIds).toContain(entry.id);
      return entry.variantIds ?? [];
    });
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(units.map((unit) => unit.id).sort());
    const byId = new Map(units.map((unit) => [unit.id, unit]));
    for (const entry of entries)
      entry.variantIds?.forEach((id, index) =>
        expect(byId.get(id)?.variant).toBe(entry.variants[index]),
      );
  });
});
