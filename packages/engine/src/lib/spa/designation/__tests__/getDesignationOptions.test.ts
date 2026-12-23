/**
 * getDesignationOptions — Wave 2b unit tests for the designation registry
 * that backs the picker's per-kind option lists.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ISPADefinition } from '@/types/spa/SPADefinition';

import { getSPADefinition } from '@/lib/spa';
import {
  getDesignationOptions,
  getOptionsForKind,
  isDeferredDesignationType,
} from '@/lib/spa/designation/getDesignationOptions';
import { isSameWeaponType } from '@/utils/gameplay/spaModifiers/weaponSpecialists';

describe('getOptionsForKind', () => {
  it('returns the weapon type list with canonical slug values', () => {
    const set = getOptionsForKind('weapon_type');
    expect(set.kind).toBe('weapon_type');
    expect(set.deferred).toBe(false);
    expect(set.options.length).toBeGreaterThan(0);

    const ppc = set.options.find((o) => o.value === 'ppc');
    expect(ppc).toBeDefined();
    expect(ppc?.label).toBe('PPC');

    const ml = set.options.find((o) => o.value === 'medium_laser');
    expect(ml?.label).toBe('Medium Laser');
  });

  // MegaMek has no physical gunnery specialization.
  it('returns the three weapon categories', () => {
    const set = getOptionsForKind('weapon_category');
    expect(set.options.map((o) => o.value)).toEqual([
      'energy',
      'ballistic',
      'missile',
    ]);
  });

  // Range Master swaps a bracket with short range, so short is no choice.
  it('returns the range brackets beyond short', () => {
    const set = getOptionsForKind('range_bracket');
    expect(set.options.map((o) => o.value)).toEqual([
      'medium',
      'long',
      'extreme',
    ]);
  });

  it('returns the generic terrain option list for terrain-designated SPAs', () => {
    const set = getOptionsForKind('terrain');
    const slugs = set.options.map((o) => o.value);
    // Spot-check terrain-oriented SPAs; Environmental Specialist is source-aligned separately.
    expect(slugs).toContain('woods');
    expect(slugs).toContain('vacuum');
    expect(slugs).toContain('low_gravity');
  });

  it('marks the target kind as deferred with no options', () => {
    const set = getOptionsForKind('target');
    expect(set.deferred).toBe(true);
    expect(set.options).toHaveLength(0);
  });

  it('returns the placeholder skill list', () => {
    const set = getOptionsForKind('skill');
    expect(set.options.length).toBe(2);
  });
});

describe('weapon type picks', () => {
  it('each name a weapon of the equipment catalog', () => {
    const folder = join(
      process.cwd(),
      'public/data/equipment/official/weapons',
    );
    const names = readdirSync(folder).flatMap((file) => {
      const { items } = JSON.parse(
        readFileSync(join(folder, file), 'utf8'),
      ) as {
        items?: readonly { name: string }[];
      };
      return (items ?? []).map(({ name }) => name);
    });
    const unmatched = getOptionsForKind('weapon_type').options.filter(
      ({ label }) => !names.some((name) => isSameWeaponType(label, name)),
    );
    expect(unmatched).toEqual([]);
  });
});

describe('getDesignationOptions(spa)', () => {
  it('returns kind:null for SPAs that do not require a designation', () => {
    const sniper = getSPADefinition('sniper');
    expect(sniper).toBeDefined();
    const set = getDesignationOptions(sniper as ISPADefinition);
    expect(set.kind).toBeNull();
    expect(set.options).toHaveLength(0);
  });

  it('returns the weapon_type list for Weapon Specialist', () => {
    const ws = getSPADefinition('weapon_specialist');
    expect(ws).toBeDefined();
    const set = getDesignationOptions(ws as ISPADefinition);
    expect(set.kind).toBe('weapon_type');
    expect(set.options.length).toBeGreaterThan(5);
  });

  it('returns the deferred target set for Blood Stalker', () => {
    const bs = getSPADefinition('blood_stalker');
    expect(bs).toBeDefined();
    const set = getDesignationOptions(bs as ISPADefinition);
    expect(set.kind).toBe('target');
    expect(set.deferred).toBe(true);
  });

  it('returns the range_bracket list for Range Master', () => {
    const rm = getSPADefinition('range_master');
    expect(rm).toBeDefined();
    const set = getDesignationOptions(rm as ISPADefinition);
    expect(set.kind).toBe('range_bracket');
    expect(set.options.length).toBe(3);
  });

  it('returns the weapon_category list for Gunnery Specialization', () => {
    const gs = getSPADefinition('specialist');
    expect(gs).toBeDefined();
    const set = getDesignationOptions(gs as ISPADefinition);
    expect(set.kind).toBe('weapon_category');
    expect(set.options.length).toBe(3);
  });

  it('returns MegaMek runtime-consumed environment choices for Environmental Specialist', () => {
    const env = getSPADefinition('env_specialist');
    expect(env).toBeDefined();
    const set = getDesignationOptions(env as ISPADefinition);
    expect(set.kind).toBe('terrain');
    expect(set.deferred).toBe(false);
    expect(set.options.map((o) => o.value)).toEqual([
      'fog',
      'light',
      'rain',
      'snow',
      'wind',
    ]);
    expect(set.options.map((o) => o.label)).toEqual([
      'Fog',
      'Light',
      'Rain',
      'Snow',
      'Wind',
    ]);
    expect(set.options.map((o) => o.value)).not.toEqual(
      expect.arrayContaining(['vacuum', 'underground', 'low_gravity']),
    );
  });
});

describe('isDeferredDesignationType', () => {
  it('returns true only for target', () => {
    expect(isDeferredDesignationType('target')).toBe(true);
    expect(isDeferredDesignationType('weapon_type')).toBe(false);
    expect(isDeferredDesignationType(undefined)).toBe(false);
  });
});
