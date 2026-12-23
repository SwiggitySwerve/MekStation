/**
 * Narrow unit tests for the pure browser-safe shared catalog BV report owner
 * (`packages/engine/src/services/units/catalogBVReport.ts`).
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `battlevalue/BVCalculator.java:103-120` (`getBVCalculator` family dispatch)
 *   - `battlevalue/BVCalculator.java:190-194` (`calculateBaseBV` base unit BV)
 *   - `battlevalue/BVCalculator.java:232-242` (`processBaseBV` legitimate zero BV)
 *
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/specs/battle-value-system/spec.md
 */

import * as fs from 'fs';
import * as path from 'path';

import * as prewarmerHelpers from '@/services/encounter/bvCatalogPrewarmer.helpers';
import { isValidCatalogBV as nodeIsValidCatalogBV } from '@/services/units/nodeCatalogBV';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { UNIT_FAMILIES, type UnitFamily } from '@/types/unit/UnitIndex';

import {
  buildBVReportLookupFromJson,
  buildBVReportLookupFromReport,
  isValidCatalogBV,
  lookupReportedBV,
  normalizeValidBV,
  parseBVReportJson,
  resolveCatalogEntryIdentity,
  resolveExplicitReportPath,
  type BVReportFile,
} from '../catalogBVReport';

describe('catalogBVReport — pure browser-safe shared owner', () => {
  it('stays browser-safe with no Node fs/path imports or server-only guards', () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, '../catalogBVReport.ts'),
      'utf-8',
    );
    expect(source).not.toMatch(/from\s+['"](node:)?(fs|path)['"]/);
    expect(source).not.toMatch(/typeof\s+window/);
  });

  it('acts as the single function owner re-exported by both Node and prewarmer callers', () => {
    expect(nodeIsValidCatalogBV).toBe(isValidCatalogBV);
    expect(prewarmerHelpers.normalizeValidBV).toBe(normalizeValidBV);
    expect(prewarmerHelpers.resolveExplicitReportPath).toBe(
      resolveExplicitReportPath,
    );
    expect(prewarmerHelpers.resolveCatalogEntryIdentity).toBe(
      resolveCatalogEntryIdentity,
    );
    expect(prewarmerHelpers.buildBVReportLookupFromReport).toBe(
      buildBVReportLookupFromReport,
    );
    expect(prewarmerHelpers.buildBVReportLookupFromJson).toBe(
      buildBVReportLookupFromJson,
    );
    expect(prewarmerHelpers.parseBVReportJson).toBe(parseBVReportJson);
    expect(prewarmerHelpers.lookupReportedBV).toBe(lookupReportedBV);
  });

  it('normalizes valid finite non-negative BV including +0/-0 and rejects invalid values', () => {
    expect(normalizeValidBV(1897)).toBe(1897);
    expect(normalizeValidBV(0.5)).toBe(0.5);
    expect(Object.is(normalizeValidBV(0), 0)).toBe(true);
    expect(Object.is(normalizeValidBV(-0), 0)).toBe(true);

    expect(normalizeValidBV(-0.001)).toBeUndefined();
    expect(normalizeValidBV(-1)).toBeUndefined();
    expect(normalizeValidBV(Number.NaN)).toBeUndefined();
    expect(normalizeValidBV(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(normalizeValidBV(Number.NEGATIVE_INFINITY)).toBeUndefined();
    expect(normalizeValidBV(null)).toBeUndefined();
    expect(normalizeValidBV(undefined)).toBeUndefined();
    expect(normalizeValidBV('100')).toBeUndefined();
    expect(normalizeValidBV({})).toBeUndefined();

    expect(isValidCatalogBV(0)).toBe(true);
    expect(isValidCatalogBV(-0)).toBe(true);
    expect(isValidCatalogBV(42)).toBe(true);
    expect(isValidCatalogBV(-1)).toBe(false);
    expect(isValidCatalogBV(Number.NaN)).toBe(false);
    expect(isValidCatalogBV(null)).toBe(false);
  });

  it('normalizes explicit report paths and treats absent or blank paths as undefined', () => {
    expect(resolveExplicitReportPath(undefined)).toBeUndefined();
    expect(resolveExplicitReportPath('')).toBeUndefined();
    expect(resolveExplicitReportPath('   \t\n  ')).toBeUndefined();
    expect(resolveExplicitReportPath('/tmp/report.json')).toBe(
      '/tmp/report.json',
    );
    expect(resolveExplicitReportPath('  /tmp/report.json  ')).toBe(
      '/tmp/report.json',
    );
  });

  it('resolves catalog entry identity from explicit family, qualified id, unitType, and fallbackFamily', () => {
    expect(
      resolveCatalogEntryIdentity({
        id: 'atlas-as7-d',
        unitType: UnitType.BATTLEMECH,
      }),
    ).toEqual({
      id: 'atlas-as7-d',
      family: 'battlemechs',
      key: 'battlemechs:atlas-as7-d',
    });

    expect(
      resolveCatalogEntryIdentity({
        id: 'aerospace:tomahawk-c',
        unitType: UnitType.BATTLEMECH,
      }),
    ).toEqual({
      id: 'tomahawk-c',
      family: 'aerospace',
      key: 'aerospace:tomahawk-c',
    });

    expect(
      resolveCatalogEntryIdentity({
        id: 'tomahawk-c',
        family: 'vehicles',
        unitType: UnitType.VEHICLE,
      }),
    ).toEqual({
      id: 'tomahawk-c',
      family: 'vehicles',
      key: 'vehicles:tomahawk-c',
    });

    expect(
      resolveCatalogEntryIdentity({
        id: 'ac-2-carrier',
        unitType: UnitType.VEHICLE,
      }),
    ).toEqual({
      id: 'ac-2-carrier',
      family: 'vehicles',
      key: 'vehicles:ac-2-carrier',
    });

    expect(
      resolveCatalogEntryIdentity({ id: 'untyped-unit' }, 'protomechs'),
    ).toEqual({
      id: 'untyped-unit',
      family: 'protomechs',
      key: 'protomechs:untyped-unit',
    });

    expect(() =>
      resolveCatalogEntryIdentity({
        id: 'vehicles:tomahawk-c',
        family: 'battlemechs',
        unitType: UnitType.BATTLEMECH,
      }),
    ).toThrow(/conflicts/i);
  });

  it('parses valid report JSON and returns null for malformed JSON or invalid schemas', () => {
    expect(parseBVReportJson('{invalid')).toBeNull();
    expect(parseBVReportJson('null')).toBeNull();
    expect(parseBVReportJson('"text"')).toBeNull();
    expect(parseBVReportJson('[]')).toBeNull();
    expect(parseBVReportJson('{"entries":{}}')).toBeNull();
    expect(parseBVReportJson('{"allResults":"nope"}')).toBeNull();

    const parsed = parseBVReportJson(
      JSON.stringify({
        allResults: [{ unitId: 'atlas-as7-d', calculatedBV: 1897 }],
      }),
    );
    expect(parsed).toEqual({
      allResults: [{ unitId: 'atlas-as7-d', calculatedBV: 1897 }],
    });
  });

  it('isolates all seven families, resolves bare aliases to battlemechs, and handles duplicates and invalid rows', () => {
    const entries: Array<Record<string, unknown>> = [
      // All 7 families with the same colliding id
      ...UNIT_FAMILIES.map((family, idx) => ({
        unitId: family === 'battlemechs' ? 'shared-id' : `${family}:shared-id`,
        calculatedBV: (idx + 1) * 100,
      })),
      // Duplicate battlemechs alias via explicit prefix overwrites bare alias
      { unitId: 'alias-mech', calculatedBV: 500 },
      { unitId: 'battlemechs:alias-mech', calculatedBV: 555 },
      // Explicit family field for vehicles never leaks onto battlemechs
      { unitId: 'only-vehicle', family: 'vehicles', calculatedBV: 321 },
      // Zero and -0 preserved as +0
      { unitId: 'zero-unit', calculatedBV: -0 },
      // Valid row followed by invalid duplicates retains valid value
      { unitId: 'stable-unit', family: 'aerospace', calculatedBV: 888 },
      { unitId: 'aerospace:stable-unit', calculatedBV: -5 },
      { unitId: 'aerospace:stable-unit', calculatedBV: null },
      { unitId: 'aerospace:stable-unit', calculatedBV: Number.NaN },
      // Malformed/unknown/conflicting rows are skipped
      { unitId: '', calculatedBV: 10 },
      { unitId: '   ', calculatedBV: 10 },
      { unitId: 'vehicles:', calculatedBV: 10 },
      { unitId: 'vehicles:   ', calculatedBV: 10 },
      { unitId: 'bad-family', family: 'mechs', calculatedBV: 10 },
      {
        unitId: 'vehicles:conflict',
        family: 'battlemechs',
        calculatedBV: 10,
      },
      { unitId: 'constructor', calculatedBV: 77 },
    ];

    const lookup = buildBVReportLookupFromReport({
      allResults: [
        null,
        'bad',
        ...entries,
      ] as unknown as BVReportFile['allResults'],
    });

    for (let i = 0; i < UNIT_FAMILIES.length; i++) {
      const family: UnitFamily = UNIT_FAMILIES[i];
      expect(
        lookupReportedBV(lookup, {
          id: 'shared-id',
          family: family === 'battlemechs' ? undefined : family,
        }),
      ).toBe((i + 1) * 100);
    }

    expect(lookupReportedBV(lookup, { id: 'alias-mech' })).toBe(555);
    expect(lookupReportedBV(lookup, { id: 'only-vehicle' })).toBeUndefined();
    expect(
      lookupReportedBV(lookup, { id: 'only-vehicle', family: 'vehicles' }),
    ).toBe(321);
    expect(Object.is(lookupReportedBV(lookup, { id: 'zero-unit' }), 0)).toBe(
      true,
    );
    expect(
      lookupReportedBV(lookup, { id: 'stable-unit', family: 'aerospace' }),
    ).toBe(888);
    expect(lookupReportedBV(lookup, { id: 'bad-family' })).toBeUndefined();
    expect(lookupReportedBV(lookup, { id: 'conflict' })).toBeUndefined();
    expect(
      lookupReportedBV(lookup, { id: 'conflict', family: 'vehicles' }),
    ).toBeUndefined();
    expect(lookupReportedBV(lookup, { id: 'constructor' })).toBe(77);
    expect(lookupReportedBV(lookup, { id: 'toString' })).toBeUndefined();
  });

  it('builds an empty lookup for null, undefined, or invalid JSON', () => {
    expect(buildBVReportLookupFromReport(null).size).toBe(0);
    expect(buildBVReportLookupFromReport(undefined).size).toBe(0);
    expect(
      buildBVReportLookupFromReport({
        allResults: 'invalid' as unknown as BVReportFile['allResults'],
      }).size,
    ).toBe(0);
    expect(buildBVReportLookupFromJson('{broken').size).toBe(0);
  });
});
