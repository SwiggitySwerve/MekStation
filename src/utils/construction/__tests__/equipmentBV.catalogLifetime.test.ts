/** The equipment lookup API accepts live catalogs. Cached work must be independent of the matches. */
import { resolveSourceEquipmentIdentity } from '@/utils/validation/failedEquipmentLookup';

import {
  isAmmunitionEquipmentId,
  loadAmmunitionCatalog,
  loadEquipmentCatalog,
} from '../equipmentBV/catalogLoader';
import { NORMALIZATION_PATTERNS } from '../equipmentBV/normalizationPatterns';
import {
  getAmmunitionEntry,
  getAmmunitionWeightEntry,
  getEquipmentEntry,
  initializeCatalog,
  normalizeEquipmentId,
  resetCatalogCache,
  type EquipmentCatalogEntry,
} from '../equipmentBVResolver';

afterEach(resetCatalogCache);

const item = (id: string, name: string): EquipmentCatalogEntry => ({
  id,
  name,
  weight: 1,
  battleValue: 1,
  category: 'Other',
  techBase: 'INNER_SPHERE',
  shotsPerTon: 10,
});

it('sees additions after a miss and deletion after a match in a caller-supplied map', () => {
  const map = new Map<string, unknown>();
  expect(normalizeEquipmentId('mediumlaser', map)).toBe('mediumlaser');
  map.set('medium-laser', true);
  expect(normalizeEquipmentId('mediumlaser', map)).toBe('medium-laser');
  map.delete('medium-laser');
  expect(normalizeEquipmentId('mediumlaser', map)).toBe('mediumlaser');
});

it('observes a same-size replacement and rechecks Clan and generic pattern priority', () => {
  const map = new Map([['medium-laser', true]]);
  expect(normalizeEquipmentId('clmediumlaser', map)).toBe('medium-laser');
  map.delete('medium-laser');
  map.set('clan-medium-laser', true);
  expect(normalizeEquipmentId('clmediumlaser', map)).toBe('clan-medium-laser');
  map.set('medium-laser', true);
  expect(normalizeEquipmentId('clmediumlaser', map)).toBe('clan-medium-laser');
  map.clear();
  expect(normalizeEquipmentId('clmediumlaser', map)).toBe('clmediumlaser');
});

it('keeps an initialized catalog distinct from previous name aliases, including when mappings are omitted', () => {
  const a = item('test-a', 'A');
  const b = item('test-b', 'B');
  initializeCatalog([a, b], { 'Catalog Lifetime Probe': 'test-a' });
  expect(getEquipmentEntry('catalog lifetime probe')?.id).toBe('test-a');
  initializeCatalog([a, b], { 'Catalog Lifetime Probe': 'test-b' });
  expect(getEquipmentEntry('catalog lifetime probe')?.id).toBe('test-b');
  initializeCatalog([a, b]);
  expect(getEquipmentEntry('catalog lifetime probe')).toBeUndefined();
  resetCatalogCache();
  expect(getEquipmentEntry('mediumlaser')?.id).toBe('medium-laser');
});

it('tracks physical bin aliases across same-id replacement, swaps, clear and reset', () => {
  const a = item('bin-a', 'Alpha Lifetime Ammo');
  const b = item('bin-b', 'Beta Lifetime Ammo');
  initializeCatalog([], {}, [a]);
  const catalog = loadAmmunitionCatalog();
  expect(getAmmunitionWeightEntry('IS Alpha Lifetime Ammo')?.id).toBe(a.id);
  catalog.set(a.id, { ...a, name: 'Gamma Lifetime Ammo' });
  expect(getAmmunitionWeightEntry('IS Alpha Lifetime Ammo')).toBeUndefined();
  expect(getAmmunitionWeightEntry('IS Gamma Lifetime Ammo')?.id).toBe(a.id);
  catalog.delete(a.id);
  catalog.set(b.id, b);
  expect(getAmmunitionWeightEntry('IS Beta Lifetime Ammo')?.id).toBe(b.id);
  catalog.clear();
  expect(getAmmunitionWeightEntry('IS Beta Lifetime Ammo')).toBeUndefined();
  resetCatalogCache();
  expect(getAmmunitionWeightEntry('IS Ammo LRM-20')?.id).toBe('ammo-lrm-20');
});

it.each([false, true])(
  'refreshes exact validation names after replacement (ammo %p)',
  (ammo) => {
    const a = item('probe-a', 'Alpha Lifetime');
    const b = item('probe-b', 'Beta Lifetime');
    initializeCatalog(ammo ? [] : [a], {}, ammo ? [a] : []);
    const catalog = ammo ? loadAmmunitionCatalog() : loadEquipmentCatalog();
    const check = (name: string) =>
      resolveSourceEquipmentIdentity(name, {
        family: 'blk-standard',
        isClan: false,
        isMixedTech: true,
        preferAmmo: ammo,
      });
    expect(check(a.name)).toEqual({
      id: 'probe-a',
      kind: ammo ? 'ammo' : 'misc',
    });
    catalog.delete(a.id);
    catalog.set(b.id, b);
    expect(check(a.name)).toBeUndefined();
    expect(check(b.name)).toEqual({
      id: 'probe-b',
      kind: ammo ? 'ammo' : 'misc',
    });
  },
);

it('reuses pattern candidates after misses but still consults the current catalog', () => {
  const pattern = NORMALIZATION_PATTERNS[0][0];
  const scan = jest.spyOn(pattern, 'test');
  try {
    const catalog = new Map<string, unknown>();
    normalizeEquipmentId('clstreaksrm943', catalog);
    const cold = scan.mock.calls.filter(
      ([token]) => token === 'clstreaksrm943',
    ).length;
    expect(cold).toBeGreaterThan(0);
    catalog.set('clan-streak-srm-943', true);
    expect(normalizeEquipmentId('clstreaksrm943', catalog)).toBe(
      'clan-streak-srm-943',
    );
    expect(
      scan.mock.calls.filter(([token]) => token === 'clstreaksrm943'),
    ).toHaveLength(cold);
  } finally {
    scan.mockRestore();
  }
});

it('never shares a resolved ID across registry modes or ammunition and weapon contexts', () => {
  const ammo = loadAmmunitionCatalog();
  const other = loadEquipmentCatalog();
  for (const include of [true, false, true]) {
    expect(normalizeEquipmentId('Coolant Pod:OMNI', ammo, include)).toBe(
      include ? 'coolant-pod-registry' : 'coolant pod',
    );
    expect(normalizeEquipmentId('Coolant Pod:OMNI', other, include)).not.toBe(
      'coolant-pod-registry',
    );
  }
  expect(getEquipmentEntry('mrm-20')?.battleValue).toBe(112);
  expect(getAmmunitionEntry('mrm-20')?.battleValue).toBe(14);
});

// MegaMek 48fcb2f64 AmmoType.java:15410-15423 and TestEntity.java:753-770.
it.each([
  'coolant-pod',
  'coolant-pod:omni',
  '(R) COOLANT-POD:OMNI',
  'r-coolant-pod:omni',
])('resolves the saved coolant bin %s exactly in ammunition context', (id) => {
  expect(isAmmunitionEquipmentId(id)).toBe(true);
  expect(getAmmunitionWeightEntry(id)).toMatchObject({
    id: 'coolant-pod-registry',
    weight: 1,
    shotsPerTon: 1,
    battleValue: 0,
  });
});

it('does not give similar spellings a coolant bin or replace a specific generic catalog entry', () => {
  expect(getEquipmentEntry('coolant-pod')?.id).toBe('coolant-pod');
  for (const name of [
    'coolant-pod-case',
    'coolant-pod-unknown',
    'B-Pods',
    'b-pod',
  ]) {
    expect(isAmmunitionEquipmentId(name)).toBe(false);
    expect(getAmmunitionEntry(name)).toBeUndefined();
  }
});
