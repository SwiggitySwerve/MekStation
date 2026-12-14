/**
 * Focused tests for the single passive equipment dependency revision owner
 * in `catalogLoader.ts`.
 *
 * @spec openspec/specs/equipment-services/spec.md
 * @spec openspec/specs/battle-value-system/spec.md
 */

import type { EquipmentCatalogEntry } from '../types';

import {
  createCatalogIndex,
  getAmmunitionCatalogCache,
  getCatalogCache,
  getEquipmentDependencyRevision,
  getLowerMappingsCache,
  getNameMappingsCache,
  initializeCatalog,
  loadAmmunitionCatalog,
  loadEquipmentCatalog,
  loadNameMappings,
  resetCatalogCache,
  setLowerMappingsCache,
} from '../catalogLoader';
import { getOrBuildLowerMappings } from '../normalization';

function makeEntry(
  id: string,
  overrides: Partial<EquipmentCatalogEntry> = {},
): EquipmentCatalogEntry {
  return {
    id,
    name: `Entry ${id}`,
    category: 'Energy',
    techBase: 'INNER_SPHERE',
    battleValue: 50,
    heat: 3,
    ...overrides,
  };
}

describe('catalogLoader single passive equipment dependency revision owner', () => {
  beforeEach(() => {
    resetCatalogCache();
  });

  afterEach(() => {
    resetCatalogCache();
  });

  it('returns the same tracked lowercase aliases on the first and subsequent reads', () => {
    initializeCatalog([], { 'Test Alias': 'first', 'TEST ALIAS': 'last' });
    const names = loadNameMappings();
    const start = getEquipmentDependencyRevision();
    const lower = getOrBuildLowerMappings(names);
    expect(lower.get('test alias')).toBe('last');
    expect(getEquipmentDependencyRevision()).toBe(start);
    expect(getOrBuildLowerMappings(names)).toBe(lower);
    lower.set('test alias', 'replacement');
    expect(getEquipmentDependencyRevision()).toBe(start + 1);
    expect(getOrBuildLowerMappings(names).get('test alias')).toBe(
      'replacement',
    );
  });
  it('reads revision passively without eagerly loading any unused catalogs and keeps cold lazy loads revision-stable', () => {
    expect(getCatalogCache()).toBeNull();
    expect(getAmmunitionCatalogCache()).toBeNull();
    expect(getNameMappingsCache()).toBeNull();
    expect(getLowerMappingsCache()).toBeNull();

    const r0 = getEquipmentDependencyRevision();
    expect(getCatalogCache()).toBeNull();
    expect(getAmmunitionCatalogCache()).toBeNull();
    expect(getNameMappingsCache()).toBeNull();
    expect(getLowerMappingsCache()).toBeNull();

    // Cold lazy loads of default bundled data must not spuriously bump revision
    // and loading equipment must not eagerly load ammunition or mappings.
    loadEquipmentCatalog();
    expect(getEquipmentDependencyRevision()).toBe(r0);
    expect(getCatalogCache()).not.toBeNull();
    expect(getAmmunitionCatalogCache()).toBeNull();
    expect(getNameMappingsCache()).toBeNull();
    expect(getLowerMappingsCache()).toBeNull();

    loadAmmunitionCatalog();
    expect(getEquipmentDependencyRevision()).toBe(r0);
    expect(getAmmunitionCatalogCache()).not.toBeNull();
    expect(getNameMappingsCache()).toBeNull();
    expect(getLowerMappingsCache()).toBeNull();

    const mappings = loadNameMappings();
    expect(getEquipmentDependencyRevision()).toBe(r0);
    expect(getLowerMappingsCache()).toBeNull();

    getOrBuildLowerMappings(mappings);
    expect(getEquipmentDependencyRevision()).toBe(r0);
    expect(getLowerMappingsCache()).not.toBeNull();
  });

  it('bumps revision for reset, initialize, .set/.delete/.clear, in-place entry writes, nameMappings writes, and lowerMappings mutations', () => {
    const eq = loadEquipmentCatalog();
    let prev = getEquipmentDependencyRevision();
    const expectBump = () => {
      const next = getEquipmentDependencyRevision();
      expect(next).toBeGreaterThan(prev);
      prev = next;
    };

    // Equipment Map .set / in-place write / delete / clear
    const med = eq.get('medium-laser')!;
    eq.set('medium-laser', { ...med, battleValue: 500 });
    expectBump();

    eq.get('medium-laser')!.battleValue = 600;
    expectBump();

    // No-op write of identical value does not bump.
    eq.get('medium-laser')!.battleValue = 600;
    expect(getEquipmentDependencyRevision()).toBe(prev);

    delete eq.get('medium-laser')!.heat;
    expectBump();

    eq.delete('medium-laser');
    expectBump();

    eq.clear();
    expectBump();

    // Ammunition Map .set / in-place write / delete / clear
    const ammo = loadAmmunitionCatalog();
    const ac20 = ammo.get('ac-20-ammo')!;
    ammo.set('ac-20-ammo', { ...ac20, battleValue: 99 });
    expectBump();

    ammo.get('ac-20-ammo')!.battleValue = 111;
    expectBump();

    ammo.delete('ac-20-ammo');
    expectBump();

    ammo.clear();
    expectBump();

    // resetCatalogCache()
    resetCatalogCache();
    expectBump();

    // Mutable nameMappings property add, update, delete (also clears derived lowerMappings)
    const mappings = loadNameMappings();
    getOrBuildLowerMappings(mappings);
    expect(getLowerMappingsCache()).not.toBeNull();

    mappings['Probe Alias'] = 'medium-laser';
    expectBump();
    expect(getLowerMappingsCache()).toBeNull();

    mappings['Probe Alias'] = 'large-laser';
    expectBump();

    delete mappings['Probe Alias'];
    expectBump();

    // Lower alias map .set / .delete / .clear / custom replacement / null clear
    getOrBuildLowerMappings(mappings);
    expect(getEquipmentDependencyRevision()).toBe(prev);

    const lower = getLowerMappingsCache()!;
    lower.set('probe lower alias', 'medium-laser');
    expectBump();

    lower.delete('probe lower alias');
    expectBump();

    lower.clear();
    expectBump();

    setLowerMappingsCache(new Map([['custom-lower', 'medium-laser']]));
    expectBump();

    setLowerMappingsCache(null);
    expectBump();

    // initializeCatalog()
    initializeCatalog([makeEntry('custom-a')], { CustomA: 'custom-a' }, [
      makeEntry('custom-ammo-a', { category: 'Ammunition' }),
    ]);
    expectBump();
  });

  it('never mutates or freezes caller-provided objects while freezing copies of explicitly readonly nested entry fields', () => {
    const callerSpecial = ['energy', 'direct-fire'];
    const callerAllowed = ['BattleMech'];
    const callerRanges = { minimum: 0, short: 3, medium: 6, long: 9 };
    const callerEntry = makeEntry('caller-laser', {
      special: callerSpecial,
      allowedUnitTypes: callerAllowed,
      ranges: callerRanges,
    });
    const callerMappings: Record<string, string> = {
      CallerLaser: 'caller-laser',
    };
    const callerLowerMap = new Map<string, string>([
      ['callerlaser', 'caller-laser'],
    ]);

    initializeCatalog([callerEntry], callerMappings, []);
    setLowerMappingsCache(callerLowerMap);

    // Caller-owned objects must remain untouched and unfrozen.
    expect(Object.isFrozen(callerEntry)).toBe(false);
    expect(Object.isFrozen(callerSpecial)).toBe(false);
    expect(Object.isFrozen(callerAllowed)).toBe(false);
    expect(Object.isFrozen(callerRanges)).toBe(false);
    expect(Object.isFrozen(callerMappings)).toBe(false);

    callerEntry.battleValue = 9999;
    callerSpecial.push('caller-only');
    callerMappings.Extra = 'caller-laser';
    callerLowerMap.set('extra', 'caller-laser');

    // Catalog-stored snapshots are isolated from caller's external mutations.
    const stored = loadEquipmentCatalog().get('caller-laser')!;
    expect(stored.battleValue).toBe(50);
    expect(stored.special).toEqual(['energy', 'direct-fire']);
    expect(Object.isFrozen(stored.special)).toBe(true);
    expect(Object.isFrozen(stored.allowedUnitTypes)).toBe(true);
    expect(Object.isFrozen(stored.ranges)).toBe(true);
    expect(() => {
      (stored.special as string[]).push('illegal-mutation');
    }).toThrow(TypeError);
    expect(loadNameMappings().Extra).toBeUndefined();
    expect(getLowerMappingsCache()?.has('extra')).toBe(false);

    // Replacing a readonly field on the stored entry works, freezes a copy, and bumps revision.
    const revBefore = getEquipmentDependencyRevision();
    const newSpecial = ['pulse'];
    stored.special = newSpecial;
    expect(getEquipmentDependencyRevision()).toBeGreaterThan(revBefore);
    expect(Object.isFrozen(newSpecial)).toBe(false);
    expect(Object.isFrozen(stored.special)).toBe(true);
    expect(stored.special).toEqual(['pulse']);
  });

  it('keeps createCatalogIndex synchronized on in-place entry mutation and ignores detached pre-reset catalogs', () => {
    initializeCatalog([makeEntry('idx-a', { name: 'Alpha Laser' })]);
    const staleCatalog = loadEquipmentCatalog();
    const byName = createCatalogIndex((entries) => {
      const names = new Map<string, string>();
      for (const entry of entries.values()) {
        names.set(entry.name, entry.id);
      }
      return names;
    });

    expect(byName(staleCatalog).get('Alpha Laser')).toBe('idx-a');
    staleCatalog.get('idx-a')!.name = 'Beta Laser';
    expect(byName(staleCatalog).get('Alpha Laser')).toBeUndefined();
    expect(byName(staleCatalog).get('Beta Laser')).toBe('idx-a');

    // After resetCatalogCache(), mutating the detached pre-reset catalog must
    // not spuriously bump the live dependency revision.
    resetCatalogCache();
    const revAfterReset = getEquipmentDependencyRevision();
    staleCatalog.get('idx-a')!.battleValue = 777;
    staleCatalog.set('idx-b', makeEntry('idx-b'));
    expect(getEquipmentDependencyRevision()).toBe(revAfterReset);
  });
});
