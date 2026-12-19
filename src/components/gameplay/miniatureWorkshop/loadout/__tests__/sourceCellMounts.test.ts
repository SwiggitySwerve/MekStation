/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ISourceOnlyCriticalSlot } from '@/services/units/unitLoaderService/criticalSlotRecognitionTypes';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

import { describeMountStyle } from '../mountStyle';
import { loadedMounts } from '../stock/loadedMounts';
import {
  stockStateMounts,
  recordedJetMounts,
  type IStockLoadedState,
} from '../stock/sourceCellMounts';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

const LT = MechLocation.LEFT_TORSO;
const RT = MechLocation.RIGHT_TORSO;
const CT = MechLocation.CENTER_TORSO;
const LL = MechLocation.LEFT_LEG;
const LA = MechLocation.LEFT_ARM;
const RA = MechLocation.RIGHT_ARM;

const cell = (
  text: string,
  location: MechLocation,
  slot: number,
  kind: ISourceOnlyCriticalSlot['kind'] = 'unclassified',
): ISourceOnlyCriticalSlot => ({ text, location, slot, kind });

const placed = (
  equipmentId: string,
  location: MechLocation,
  slots: number[],
): IMountedEquipmentInstance =>
  ({
    instanceId: 'live:' + equipmentId + ':' + location,
    equipmentId,
    name: equipmentId,
    category: EquipmentCategory.ENERGY_WEAPON,
    weight: 1,
    criticalSlots: slots.length,
    heat: 0,
    techBase: 'Inner Sphere',
    location,
    slots,
    isRearMounted: false,
    linkedAmmoId: undefined,
    isRemovable: true,
    isOmniPodMounted: false,
  }) as unknown as IMountedEquipmentInstance;

const state = (
  sourceOnlySlots: readonly ISourceOnlyCriticalSlot[],
  equipment: readonly IMountedEquipmentInstance[] = [],
  tonnage = 50,
): IStockLoadedState => ({
  tonnage,
  equipment,
  bvContext: { sourceOnlySlots } as IStockLoadedState['bvContext'],
});

/** Source-derived mounts only, as `location:slots` keys. */
function sourceKeys(s: IStockLoadedState, equipmentId?: string) {
  return stockStateMounts(s)
    .slice(s.equipment.length)
    .filter((m) => !equipmentId || m.equipmentId === equipmentId)
    .map((m) => m.location + ':' + (m.slots ?? []).join(','));
}

describe('stockStateMounts: jump jets from source cells', () => {
  it.each(['Jump Jet', 'Improved Jump Jet'])(
    'skips unsupported superheavy %s cells in both projections',
    (name) => {
      const cells = [0, 1].map((slot) => cell(name, LT, slot));
      expect(sourceKeys(state(cells, [], 150))).toEqual([]);
      expect(
        recordedJetMounts(
          150,
          cells.map(({ location, slot }) => ({
            name,
            location,
            slotIndex: slot,
          })),
        ),
      ).toEqual([]);
    },
  );
  it.each([
    'IS Improved Jump Jet',
    'ISImprovedJump Jet',
    'ImprovedJump Jet',
    'Clan Improved Jump Jet',
    'CLImprovedJump Jet',
  ])('groups the loader’s native %s aliases', (name) => {
    expect(sourceKeys(state([cell(name, LT, 3), cell(name, LT, 4)]))).toEqual([
      LT + ':3,4',
    ]);
  });
  it('accepts the single-word standard spelling without guessing unrelated cells', () => {
    expect(
      sourceKeys(
        state([
          cell('JumpJet', RT, 0),
          cell('Prototype Improved Jump Jet', LT, 4),
        ]),
      ),
    ).toEqual([RT + ':0']);
  });
  it('returns one standard jet per real cell, sized by the jet owner', () => {
    const mounts = stockStateMounts(
      state(
        [
          cell('Jump Jet', CT, 10),
          cell('Jump Jet (OMNIPOD)', LT, 2),
          cell('Jump Jet (OMNIPOD)', LT, 3),
          cell('Jump Jet', LL, 4),
        ],
        [],
        60,
      ),
    );
    expect(mounts).toHaveLength(4);
    for (const mount of mounts) {
      expect(mount.equipmentId).toBe('jump-jet-medium');
      expect(mount.category).toBe(EquipmentCategory.MOVEMENT);
      expect(mount.criticalSlots).toBe(1);
      expect(mount.weight).toBe(1);
      expect(describeMountStyle(mount).style.family).toBe('jump');
    }
    expect(mounts.map((m) => [m.location, m.slots])).toEqual([
      [CT, [10]],
      [LT, [2]],
      [LT, [3]],
      [LL, [4]],
    ]);
    expect(new Set(mounts.map((m) => m.instanceId)).size).toBe(4);
  });

  it('pairs improved jets only on even contiguous runs, per location', () => {
    const s = state([
      ...[3, 4, 5, 6, 7, 8].map((n) => cell('Improved Jump Jet', LT, n)),
      // An odd run cannot be split without guessing: the location is skipped.
      ...[3, 4, 5].map((n) => cell('Improved Jump Jet', RT, n)),
      // Two pairs separated by a gap.
      cell('Improved Jump Jet', LL, 0),
      cell('Improved Jump Jet', LL, 1),
      cell('Improved Jump Jet', LL, 4),
      cell('Improved Jump Jet', LL, 5),
    ]);
    expect(sourceKeys(s)).toEqual([
      LT + ':3,4',
      LT + ':5,6',
      LT + ':7,8',
      LL + ':0,1',
      LL + ':4,5',
    ]);
    const jet = stockStateMounts(s)[0];
    expect(jet.equipmentId).toBe('improved-jump-jet-light');
    expect(jet.criticalSlots).toBe(2);
  });

  it('never guesses prototype, mechanical, UMU, rear, MASC or Supercharger cells', () => {
    expect(
      sourceKeys(
        state([
          cell('Prototype Jump Jet', LT, 0),
          cell('Prototype Improved Jump Jet', LT, 1),
          cell('Prototype Improved Jump Jet', LT, 2),
          cell('MechanicalJumpBooster:SIZE:3', CT, 10),
          cell('UMU', LL, 4),
          cell('Jump Jet (R)', RT, 0),
          cell('ISMASC', RT, 5, 'mobility'),
          cell('Supercharger', CT, 11, 'mobility'),
          cell('IS Endo Steel', LA, 7, 'structure-marker'),
        ]),
      ),
    ).toEqual([]);
  });

  it('rejects duplicate, out-of-range and overlapping cells', () => {
    const s = state(
      [
        cell('Jump Jet', LT, 0),
        cell('Jump Jet', LT, 0),
        cell('Jump Jet', LL, 6),
        cell('Jump Jet', LL, -1),
        cell('Jump Jet', LL, 1.5),
        cell('Jump Jet', 'Nowhere' as MechLocation, 1),
        cell('Jump Jet', RT, 2),
        cell('Jump Jet', RT, 3),
        cell('Jump Jet', CT, 10),
      ],
      [placed('medium-laser', RT, [2])],
    );
    expect(sourceKeys(s)).toEqual([RT + ':3', CT + ':10']);
  });

  it('skips a whole improved location when any of its cells is invalid', () => {
    const s = state(
      [
        ...[0, 1, 2, 3].map((n) => cell('Improved Jump Jet', LT, n)),
        ...[0, 1].map((n) => cell('Improved Jump Jet', RT, n)),
      ],
      [placed('medium-laser', LT, [1])],
    );
    expect(sourceKeys(s)).toEqual([RT + ':0,1']);
  });

  it('adds no jets when the loader already represents jets or the types mix', () => {
    const jets = [cell('Jump Jet', CT, 10), cell('Jump Jet', LL, 4)];
    expect(
      sourceKeys(state(jets, [placed('jump-jet-light', LT, [0])])),
    ).toEqual([]);
    expect(
      sourceKeys(
        state([
          ...jets,
          cell('Improved Jump Jet', LT, 0),
          cell('Improved Jump Jet', LT, 1),
        ]),
      ),
    ).toEqual([]);
  });
});

describe('stockStateMounts: weapon add-ons from source cells', () => {
  it('keeps one internal PPC Capacitor or Laser Insulator per cell', () => {
    const mounts = stockStateMounts(
      state([
        cell('PPC Capacitor', LA, 5),
        cell('PPC Capacitor', RA, 5),
        cell('ISLaserInsulator', LA, 7),
        cell('ISLaserInsulator', LA, 9),
      ]),
    );
    expect(mounts.map((m) => [m.equipmentId, m.location, m.slots])).toEqual([
      ['ppc-capacitor', LA, [5]],
      ['ppc-capacitor', RA, [5]],
      ['laserinsulator', LA, [7]],
      ['laserinsulator', LA, [9]],
    ]);
    for (const mount of mounts) {
      expect(mount.criticalSlots).toBe(1);
      expect(describeMountStyle(mount).style.internal).toBe(true);
    }
  });

  it('adds no add-on the loader already represents', () => {
    expect(
      sourceKeys(
        state(
          [cell('PPC Capacitor', LA, 5), cell('ISLaserInsulator', LA, 7)],
          [placed('ppc-capacitor', RA, [5])],
        ),
      ),
    ).toEqual([LA + ':7']);
  });
});

describe('stockStateMounts: loaded state', () => {
  it('appends source mounts after loadedMounts and never changes the state', () => {
    const equipment = [placed('medium-laser', RT, [2])];
    const sourceOnlySlots = [cell('Jump Jet', CT, 10)];
    const s = Object.freeze(state(Object.freeze(sourceOnlySlots), equipment));
    const before = JSON.stringify(s);
    const mounts = stockStateMounts(s);
    expect(mounts.slice(0, 1)).toEqual(loadedMounts(equipment));
    expect(mounts.slice(1).map((m) => m.location)).toEqual([CT]);
    expect(JSON.stringify(s)).toBe(before);
    expect(stockStateMounts({ tonnage: 50, equipment })).toEqual(
      loadedMounts(equipment),
    );
  });

  it('draws the Exterminator EXT-4DX jets and insulators from its record', async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
    const id = 'exterminator-ext-4dx';
    const unit = getNodeCanonicalUnitService().getByIdSync(id, {
      family: 'battlemechs',
      strict: true,
    });
    const loaded = new UnitLoaderService().mapToUnitState(
      parseUnit(unit, id),
      true,
    );
    const before = JSON.stringify([
      loaded.equipment,
      loaded.bvContext?.sourceOnlySlots,
    ]);
    const mounts = stockStateMounts(loaded);
    const added = mounts.slice(loaded.equipment.length);
    expect(
      added
        .filter((m) => m.equipmentId === 'jump-jet-medium')
        .map((m) => m.location + ':' + m.slots),
    ).toEqual([LT + ':3', LT + ':4', RT + ':3', RT + ':4', CT + ':10']);
    expect(
      added.filter((m) => m.equipmentId === 'laserinsulator'),
    ).toHaveLength(6);
    expect(added).toHaveLength(11);
    expect(
      JSON.stringify([loaded.equipment, loaded.bvContext?.sourceOnlySlots]),
    ).toBe(before);
  });
});
