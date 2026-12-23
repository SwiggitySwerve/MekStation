/**
 * Discriminating tests for the neutral dependency-free unit reference & stat
 * normalization owner (`packages/engine/src/types/unit/UnitReference.ts`) and its report
 * consumers. The pure UI consumers are checked in src
 * (UnitReference.pureOwner.pureConsumers.test.tsx).
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `battlevalue/BVCalculator.java:232-242` (`processBaseBV` — legitimate `0` BV)
 *   - `verifier/TestInfantry.java:550-556` (`getWeight` — infantry has no fixed chassis tonnage)
 */

import * as fs from 'fs';
import * as path from 'path';

import type { UnitFamily } from '@/types/unit/UnitIndex';

describe('UnitReference — neutral dependency-free owner & pure UI isolation', () => {
  it('keeps UnitReference.ts strictly dependency-free (imports only ./UnitIndex)', () => {
    const source = fs.readFileSync(
      path.join(
        process.cwd(),
        'packages/engine/src/types/unit/UnitReference.ts',
      ),
      'utf8',
    );
    const importTargets = Array.from(
      source.matchAll(/from\s+['"]([^'"]+)['"]/g),
      (match) => match[1],
    );
    expect(importTargets).toEqual(['./UnitIndex']);
  });

  it('normalizes canonical references, isolates family collisions, and rejects malformed/conflicting inputs', () => {
    const {
      normalizeUnitReferenceSafe,
      buildNormalizedUnitReferenceSet,
      isUnitReferenceAssigned,
      sameNormalizedUnitIdentity,
    } = jest.requireActual<typeof import('@/types/unit/UnitReference')>(
      '@/types/unit/UnitReference',
    );

    expect(normalizeUnitReferenceSafe('tomahawk-c')).toBe('tomahawk-c');
    expect(normalizeUnitReferenceSafe('battlemechs:tomahawk-c')).toBe(
      'tomahawk-c',
    );
    expect(normalizeUnitReferenceSafe('tomahawk-c', 'battlemechs')).toBe(
      'tomahawk-c',
    );
    expect(normalizeUnitReferenceSafe('aerospace:tomahawk-c')).toBe(
      'aerospace:tomahawk-c',
    );
    expect(normalizeUnitReferenceSafe('tomahawk-c', 'aerospace')).toBe(
      'aerospace:tomahawk-c',
    );
    expect(normalizeUnitReferenceSafe('vehicles:tomahawk-c', 'vehicles')).toBe(
      'vehicles:tomahawk-c',
    );

    expect(
      normalizeUnitReferenceSafe('vehicles:tomahawk-c', 'battlemechs'),
    ).toBeNull();
    expect(normalizeUnitReferenceSafe('')).toBeNull();
    expect(normalizeUnitReferenceSafe('   ')).toBeNull();
    expect(normalizeUnitReferenceSafe('aerospace:')).toBeNull();
    expect(normalizeUnitReferenceSafe('aerospace:   ')).toBeNull();
    expect(
      normalizeUnitReferenceSafe('tomahawk-c', 'mechs' as UnitFamily),
    ).toBeNull();

    const assigned = buildNormalizedUnitReferenceSet([
      'battlemechs:tomahawk-c',
      'aerospace:',
      '   ',
      'vehicles:custom-tank-1',
    ]);
    expect(Array.from(assigned)).toEqual([
      'tomahawk-c',
      'vehicles:custom-tank-1',
    ]);

    expect(isUnitReferenceAssigned(assigned, 'tomahawk-c')).toBe(true);
    expect(isUnitReferenceAssigned(assigned, 'battlemechs:tomahawk-c')).toBe(
      true,
    );
    expect(isUnitReferenceAssigned(assigned, 'tomahawk-c', 'battlemechs')).toBe(
      true,
    );
    expect(isUnitReferenceAssigned(assigned, 'aerospace:tomahawk-c')).toBe(
      false,
    );
    expect(isUnitReferenceAssigned(assigned, 'tomahawk-c', 'aerospace')).toBe(
      false,
    );
    expect(isUnitReferenceAssigned(assigned, 'custom-tank-1', 'vehicles')).toBe(
      true,
    );
    expect(isUnitReferenceAssigned(assigned, 'custom-tank-1')).toBe(false);
    expect(isUnitReferenceAssigned(assigned, 'aerospace:')).toBe(false);

    expect(
      sameNormalizedUnitIdentity('tomahawk-c', 'battlemechs:tomahawk-c'),
    ).toBe(true);
    expect(
      sameNormalizedUnitIdentity('tomahawk-c', 'aerospace:tomahawk-c'),
    ).toBe(false);
    expect(sameNormalizedUnitIdentity('aerospace:', 'aerospace:')).toBe(false);
  });

  it('preserves null vs undefined contracts, explicit 0, and -0 -> +0 across toKnownNonNegativeStat and catalogBVReport.normalizeValidBV', () => {
    const { toKnownNonNegativeStat } = jest.requireActual<
      typeof import('@/types/unit/UnitReference')
    >('@/types/unit/UnitReference');
    const { normalizeValidBV, isValidCatalogBV } = jest.requireActual<
      typeof import('@/services/units/catalogBVReport')
    >('@/services/units/catalogBVReport');

    expect(Object.is(toKnownNonNegativeStat(0), 0)).toBe(true);
    expect(Object.is(toKnownNonNegativeStat(-0), 0)).toBe(true);
    expect(toKnownNonNegativeStat(1897)).toBe(1897);
    expect(toKnownNonNegativeStat(0.5)).toBe(0.5);

    expect(Object.is(normalizeValidBV(0), 0)).toBe(true);
    expect(Object.is(normalizeValidBV(-0), 0)).toBe(true);
    expect(normalizeValidBV(1897)).toBe(1897);
    expect(isValidCatalogBV(0)).toBe(true);
    expect(isValidCatalogBV(-0)).toBe(true);

    const invalidInputs: readonly unknown[] = [
      undefined,
      null,
      -0.001,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '0',
      {},
    ];
    for (const invalid of invalidInputs) {
      expect(toKnownNonNegativeStat(invalid)).toBeNull();
      expect(normalizeValidBV(invalid)).toBeUndefined();
      expect(isValidCatalogBV(invalid)).toBe(false);
    }
  });

  it('keeps source-compatible exact function re-exports on assignedUnitLookup', () => {
    const unitRef = jest.requireActual<
      typeof import('@/types/unit/UnitReference')
    >('@/types/unit/UnitReference');
    const lookup = jest.requireActual<
      typeof import('@/services/units/assignedUnitLookup')
    >('@/services/units/assignedUnitLookup');

    expect(lookup.normalizeUnitReferenceSafe).toBe(
      unitRef.normalizeUnitReferenceSafe,
    );
    expect(lookup.buildNormalizedUnitReferenceSet).toBe(
      unitRef.buildNormalizedUnitReferenceSet,
    );
    expect(lookup.isUnitReferenceAssigned).toBe(
      unitRef.isUnitReferenceAssigned,
    );
    expect(lookup.sameNormalizedUnitIdentity).toBe(
      unitRef.sameNormalizedUnitIdentity,
    );
    expect(lookup.toKnownNonNegativeStat).toBe(unitRef.toKnownNonNegativeStat);
  });
});
