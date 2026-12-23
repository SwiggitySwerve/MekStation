/**
 * The pure UI consumers of the unit reference owner
 * (`packages/engine/src/types/unit/UnitReference.ts`) load without application
 * services or stores. The owner's own cases are in the engine's
 * UnitReference.pureOwner.test.tsx.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IForce } from '@/types/force';

import { MapConfigEditor } from '@/pages-modules/gameplay/encounters/PreBattlePage.sections';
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
        jest.doMock('@/lib/campaign/fetchAssignedDesign', failOnImport);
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
          typeof import('@/pages-modules/gameplay/forces/detail/ForceDetailPage.helpers')
        >('@/pages-modules/gameplay/forces/detail/ForceDetailPage.helpers');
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
        jest.doMock(
          '@/pages-modules/gameplay/encounters/SkirmishLauncher',
          () => ({
            SkirmishLauncher: () => null,
          }),
        );
        const preBattleSections = jest.requireActual<
          typeof import('@/pages-modules/gameplay/encounters/PreBattlePage.sections')
        >('@/pages-modules/gameplay/encounters/PreBattlePage.sections');
        expect(typeof preBattleSections.ForceCard).toBe('function');
        expect(typeof preBattleSections.MapConfigEditor).toBe('function');
      });
    } finally {
      jest.dontMock('@/services/units/assignedUnitLookup');
      jest.dontMock('@/services/units/CanonicalUnitService');
      jest.dontMock('@/services/units/CustomUnitApiService');
      jest.dontMock('@/services/units/UnitSearchService');
      jest.dontMock('@/services/units/NodeCanonicalUnitService');
      jest.dontMock('@/lib/campaign/fetchAssignedDesign');
      jest.dontMock('@/services/persistence/SQLiteService');
      jest.dontMock('@/stores/useForceStore');
      jest.dontMock('@/stores/usePilotStore');
      jest.dontMock('@/stores/campaign/useCampaignStore');
      jest.dontMock('@/stores/campaign/useCampaignRosterStore');
      jest.dontMock('@/stores/campaign/useCampaignPersistenceStore');
      jest.dontMock('@/pages-modules/gameplay/encounters/SkirmishLauncher');
    }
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
