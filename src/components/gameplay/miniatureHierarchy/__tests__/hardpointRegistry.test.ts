/**
 * Tests for hardpoint table registry creation and canonical procedural tables.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  BIPED_LOCATIONS,
  hasRearArmor,
} from '@/types/construction/mechConfigHelpers';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

import {
  createHardpointRegistry,
  proceduralHardpointTable,
} from '../hardpointRegistry';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  isChassisHardpointTable,
} from '../hardpoints';
import { SECTION_TREE } from '../sectionHierarchy';

describe('hardpointRegistry', () => {
  it('generates the canonical 11-hardpoint procedural table derived from BIPED_LOCATIONS and hasRearArmor', () => {
    const table = proceduralHardpointTable('atlas-as7-d');
    expect(hardpointTableErrors(table)).toEqual([]);
    expect(isChassisHardpointTable(table)).toBe(true);

    expect(table.version).toBe(1);
    expect(table.chassisId).toBe('atlas-as7-d');
    expect(table.source).toBe(ChassisSource.PROCEDURAL_RECIPE);
    expect(table.configuration).toBe(MechConfiguration.BIPED);
    expect(table.sections).toEqual(SECTION_TREE.map((n) => n.id));
    expect(table.joints).toEqual([]);

    expect(table.hardpoints).toHaveLength(11);
    const fronts = table.hardpoints.filter(
      (h) => h.facing === HardpointFacing.FRONT,
    );
    const rears = table.hardpoints.filter(
      (h) => h.facing === HardpointFacing.REAR,
    );
    expect(fronts.map((h) => h.location)).toEqual(BIPED_LOCATIONS);
    expect(rears.map((h) => h.location)).toEqual(
      BIPED_LOCATIONS.filter((loc) => hasRearArmor(loc)),
    );
    expect(rears.map((h) => h.id)).toEqual([
      'center-torso/rear',
      'left-torso/rear',
      'right-torso/rear',
    ]);

    for (const hp of table.hardpoints) {
      expect(hp.anchor).toEqual({ kind: HardpointAnchorKind.PROCEDURAL });
      const expectLower =
        hp.location === MechLocation.LEFT_LEG ||
        hp.location === MechLocation.RIGHT_LEG;
      expect(hp.group).toBe(
        expectLower ? MechPartGroup.Lower : MechPartGroup.Upper,
      );
    }
  });

  it('indexes valid tables and drops invalid or duplicate tables with logger warnings', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    try {
      const atlas = proceduralHardpointTable('atlas-as7-d');
      const panther = proceduralHardpointTable('panther-pnt-9r');
      const dupA = proceduralHardpointTable('wasp-wsp-1a');
      const dupB = proceduralHardpointTable('wasp-wsp-1a');
      const broken = {
        ...proceduralHardpointTable('broken-chassis'),
        version: 99,
      };
      const garbage = 'not-an-object';

      const registry = createHardpointRegistry([
        atlas,
        broken,
        dupA,
        panther,
        dupB,
        garbage,
      ]);

      expect(registry.chassisIds).toEqual(['atlas-as7-d', 'panther-pnt-9r']);
      expect(registry.table('atlas-as7-d')).toEqual(atlas);
      expect(registry.table('panther-pnt-9r')).toEqual(panther);
      expect(registry.table('wasp-wsp-1a')).toBeUndefined();
      expect(registry.table('broken-chassis')).toBeUndefined();

      expect(registry.dropped.map((d) => d.chassisId)).toEqual([
        'broken-chassis',
        '<unknown>',
        'wasp-wsp-1a',
        'wasp-wsp-1a',
      ]);
      expect(warnSpy).toHaveBeenCalledTimes(4);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
