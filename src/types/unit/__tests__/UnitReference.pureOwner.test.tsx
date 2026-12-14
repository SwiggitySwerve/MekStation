/**
 * Discriminating tests for the neutral dependency-free unit reference & stat
 * normalization owner (`src/types/unit/UnitReference.ts`) and its consolidated
 * pure UI / report consumers.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `battlevalue/BVCalculator.java:232-242` (`processBaseBV` — legitimate `0` BV)
 *   - `verifier/TestInfantry.java:550-556` (`getWeight` — infantry has no fixed chassis tonnage)
 *
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/specs/battle-value-system/spec.md
 */

import { render, screen } from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';

import type { IForce } from '@/types/force';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { MapConfigEditor } from '@/components/gameplay/pages/PreBattlePage.sections';
import { TerrainPreset } from '@/types/encounter';
import { ForcePosition, ForceStatus, ForceType } from '@/types/force';

describe('UnitReference — neutral dependency-free owner & pure UI isolation', () => {
  it('loads UnitReference and all pure UI presentation/report modules without initializing client/API/Zustand/server modules', () => {
    try {
      jest.isolateModules(() => {
        const failOnImport = () => {
          throw new Error(
            'Unit reference and its pure consumers must not load application services or stores',
          );
        };
        jest.doMock('@/services/units/assignedUnitLookup', failOnImport);
        jest.doMock('@/services/units/CanonicalUnitService', failOnImport);
        jest.doMock('@/services/units/CustomUnitApiService', failOnImport);
        jest.doMock('@/services/units/UnitSearchService', failOnImport);
        jest.doMock('@/services/units/NodeCanonicalUnitService', failOnImport);
        jest.doMock(
          '@/services/campaignPersistence/fetchAssignedDesign',
          failOnImport,
        );
        jest.doMock('@/services/persistence/SQLiteService', failOnImport);
        jest.doMock('@/stores/useForceStore', failOnImport);
        jest.doMock('@/stores/usePilotStore', failOnImport);
        jest.doMock('@/stores/campaign/useCampaignStore', failOnImport);
        jest.doMock('@/stores/campaign/useCampaignRosterStore', failOnImport);
        jest.doMock(
          '@/stores/campaign/useCampaignPersistenceStore',
          failOnImport,
        );

        const unitSelector = jest.requireActual<
          typeof import('@/components/force/UnitSelector')
        >('@/components/force/UnitSelector');
        const assignmentSlot = jest.requireActual<
          typeof import('@/components/force/AssignmentSlot')
        >('@/components/force/AssignmentSlot');
        const forceBuilder = jest.requireActual<
          typeof import('@/components/force/ForceBuilder')
        >('@/components/force/ForceBuilder');
        const forceDetailHelpers = jest.requireActual<
          typeof import('@/components/gameplay/pages/forces/detail/ForceDetailPage.helpers')
        >('@/components/gameplay/pages/forces/detail/ForceDetailPage.helpers');
        const catalogBVReport = jest.requireActual<
          typeof import('@/services/units/catalogBVReport')
        >('@/services/units/catalogBVReport');
        const unitRef = jest.requireActual<
          typeof import('@/types/unit/UnitReference')
        >('@/types/unit/UnitReference');

        expect(typeof unitSelector.UnitSelector).toBe('function');
        expect(typeof assignmentSlot.AssignmentSlot).toBe('function');
        expect(typeof forceBuilder.ForceBuilder).toBe('function');

        const force: IForce = {
          id: 'force-1',
          name: 'Isolated Lance',
          forceType: ForceType.Lance,
          status: ForceStatus.Active,
          childIds: [],
          assignments: [
            {
              id: 'slot-1',
              unitId: 'battlemechs:tomahawk-c',
              pilotId: null,
              position: ForcePosition.Commander,
              slot: 1,
            },
            {
              id: 'slot-2',
              unitId: 'aerospace:tomahawk-c',
              pilotId: null,
              position: ForcePosition.Lead,
              slot: 2,
            },
            {
              id: 'slot-3',
              unitId: 'aerospace:',
              pilotId: null,
              position: ForcePosition.Member,
              slot: 3,
            },
          ],
          stats: {
            totalBV: 0,
            totalTonnage: 145,
            assignedPilots: 0,
            assignedUnits: 3,
            emptySlots: 0,
            averageSkill: null,
          },
          createdAt: '2026-12-13T00:00:00.000Z',
          updatedAt: '2026-12-13T00:00:00.000Z',
        };

        expect(forceDetailHelpers.getAssignedUnitIds(force)).toEqual([
          'tomahawk-c',
          'aerospace:tomahawk-c',
        ]);
        expect(
          unitRef.normalizeUnitReferenceSafe('battlemechs:tomahawk-c'),
        ).toBe('tomahawk-c');
        expect(Object.is(catalogBVReport.normalizeValidBV(-0), 0)).toBe(true);
        expect(catalogBVReport.normalizeValidBV(undefined)).toBeUndefined();

        // PreBattlePage.sections itself uses only UnitReference statically
        // (its barrel re-export of SkirmishLauncher is stubbed here to isolate
        // PreBattlePage.sections' own dependency graph).
        jest.doMock('@/components/gameplay/pages/SkirmishLauncher', () => ({
          SkirmishLauncher: () => null,
        }));
        const preBattleSections = jest.requireActual<
          typeof import('@/components/gameplay/pages/PreBattlePage.sections')
        >('@/components/gameplay/pages/PreBattlePage.sections');
        expect(typeof preBattleSections.ForceCard).toBe('function');
        expect(typeof preBattleSections.MapConfigEditor).toBe('function');
      });
    } finally {
      jest.dontMock('@/services/units/assignedUnitLookup');
      jest.dontMock('@/services/units/CanonicalUnitService');
      jest.dontMock('@/services/units/CustomUnitApiService');
      jest.dontMock('@/services/units/UnitSearchService');
      jest.dontMock('@/services/units/NodeCanonicalUnitService');
      jest.dontMock('@/services/campaignPersistence/fetchAssignedDesign');
      jest.dontMock('@/services/persistence/SQLiteService');
      jest.dontMock('@/stores/useForceStore');
      jest.dontMock('@/stores/usePilotStore');
      jest.dontMock('@/stores/campaign/useCampaignStore');
      jest.dontMock('@/stores/campaign/useCampaignRosterStore');
      jest.dontMock('@/stores/campaign/useCampaignPersistenceStore');
      jest.dontMock('@/components/gameplay/pages/SkirmishLauncher');
    }
  });

  it('keeps UnitReference.ts strictly dependency-free (imports only ./UnitIndex)', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'src/types/unit/UnitReference.ts'),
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

  it('consolidates direct pure callers and removes local validator duplicates', () => {
    const pureUiFiles = [
      'src/components/force/UnitSelector.tsx',
      'src/components/force/AssignmentSlot.tsx',
      'src/components/force/ForceBuilder.tsx',
      'src/components/gameplay/pages/forces/detail/ForceDetailPage.helpers.ts',
      'src/components/gameplay/pages/PreBattlePage.sections.tsx',
    ];

    for (const relPath of pureUiFiles) {
      const source = fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
      expect(source).toContain('@/types/unit/UnitReference');
      expect(source).not.toContain('@/services/units/assignedUnitLookup');
      expect(source).not.toMatch(/function\s+toKnownNonNegativeStat\b/);
      expect(source).not.toMatch(/function\s+normalizeUnitReference\b/);
    }

    const catalogReportSource = fs.readFileSync(
      path.join(process.cwd(), 'src/services/units/catalogBVReport.ts'),
      'utf8',
    );
    expect(catalogReportSource).toContain('@/types/unit/UnitReference');
    expect(catalogReportSource).toContain('toKnownNonNegativeStat(');

    const builderSource = fs.readFileSync(
      path.join(process.cwd(), 'src/utils/gameplay/forceSummaryBuilder.ts'),
      'utf8',
    );
    expect(builderSource).toContain(
      "import { toKnownNonNegativeStat } from '@/types/unit/UnitReference';",
    );
  });

  it('preserves disabled controls in PreBattlePage MapConfigEditor', () => {
    render(
      <MapConfigEditor
        mapConfig={{
          radius: 8,
          terrain: TerrainPreset.Rough,
          playerDeploymentZone: 'south',
          opponentDeploymentZone: 'north',
        }}
        onChange={jest.fn()}
        disabled={true}
      />,
    );

    expect(screen.getByTestId('map-radius-select')).toBeDisabled();
    expect(screen.getByTestId('terrain-preset-select')).toBeDisabled();
  });
});
