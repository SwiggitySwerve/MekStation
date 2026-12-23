/**
 * Remembered equipment lookups must follow every catalog and alias change.
 *
 * @spec openspec/specs/unit-services/spec.md
 */

import type { EquipmentCatalogEntry } from '../types';

import {
  initializeCatalog,
  loadEquipmentCatalog,
  loadNameMappings,
  memoizeEquipmentLookup,
  resetCatalogCache,
} from '../catalogLoader';
import { normalizeEquipmentId } from '../normalization';
import { getEquipmentEntry } from '../resolution';

function entry(id: string, battleValue: number): EquipmentCatalogEntry {
  return {
    id,
    name: id,
    category: 'Energy',
    techBase: 'INNER_SPHERE',
    battleValue,
  };
}

describe('remembered equipment lookups', () => {
  beforeEach(() => {
    initializeCatalog([entry('probe-one', 10)], { 'Probe Alias': 'probe-one' });
  });

  afterEach(() => {
    resetCatalogCache();
  });

  it('computes an id once while nothing changes, and again after a change', () => {
    const compute = jest.fn((id: string) => id.toUpperCase());
    const lookup = memoizeEquipmentLookup(compute);

    expect([lookup('a'), lookup('a'), lookup('b')]).toEqual(['A', 'A', 'B']);
    expect(compute).toHaveBeenCalledTimes(2);

    loadEquipmentCatalog().set('probe-two', entry('probe-two', 20));
    expect(lookup('a')).toBe('A');
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it('remembers undefined, but not an answer computed across a change', () => {
    const missing = jest.fn(() => undefined);
    const lookupMissing = memoizeEquipmentLookup(missing);
    lookupMissing('a');
    lookupMissing('a');
    expect(missing).toHaveBeenCalledTimes(1);

    let changes = 0;
    const changing = jest.fn(() => {
      changes += 1;
      if (changes === 1)
        loadEquipmentCatalog().set('probe-two', entry('probe-two', 20));
      return changes;
    });
    const lookupChanging = memoizeEquipmentLookup(changing);
    expect(lookupChanging('a')).toBe(1);
    expect(lookupChanging('a')).toBe(2);
    expect(lookupChanging('a')).toBe(2);
  });

  it('does not remember very long ids', () => {
    const compute = jest.fn((id: string) => id.length);
    const lookup = memoizeEquipmentLookup(compute);
    lookup('x'.repeat(1000));
    lookup('x'.repeat(1000));
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('sees added, edited and removed records', () => {
    expect(getEquipmentEntry('probe-two')).toBeUndefined();
    const catalog = loadEquipmentCatalog();
    catalog.set('probe-two', entry('probe-two', 20));
    expect(getEquipmentEntry('probe-two')?.battleValue).toBe(20);

    catalog.get('probe-two')!.battleValue = 30;
    expect(getEquipmentEntry('probe-two')?.battleValue).toBe(30);

    catalog.delete('probe-two');
    expect(getEquipmentEntry('probe-two')).toBeUndefined();
  });

  it('sees a changed alias', () => {
    loadEquipmentCatalog().set('probe-two', entry('probe-two', 20));
    expect(normalizeEquipmentId('Probe Alias')).toBe('probe-one');
    loadNameMappings()['Probe Alias'] = 'probe-two';
    expect(normalizeEquipmentId('Probe Alias')).toBe('probe-two');
  });

  it('reads a catalog passed by the caller afresh every time', () => {
    const ids = new Set<string>();
    const catalog = { has: (id: string) => ids.has(id) };
    expect(normalizeEquipmentId('caller-gun-3', catalog)).toBe('caller-gun');
    ids.add('caller-gun-3');
    expect(normalizeEquipmentId('caller-gun-3', catalog)).toBe('caller-gun-3');
  });
});
