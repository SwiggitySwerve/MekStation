/**
 * A bin built in the editor weighs what its ammunition record says, never what
 * the launcher of its id or its ammunition group weighs, and it takes none of a
 * ProtoMech's slots (TestProtoMek.java:492-502, 572-585; TestEntity.java:716-725).
 */

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { initializeEquipment } from '@/services/printing/__tests__/catalogRecordSheets.helpers';
import {
  AerospaceLocation,
  ProtoMechLocation,
} from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import {
  createAerospaceMountedEquipment,
  createDefaultAerospaceState,
  type CreateAerospaceOptions,
} from '@/unit-editor/aerospaceState';
import {
  createDefaultProtoMechState,
  createProtoMechMountedEquipment,
} from '@/unit-editor/protoMechState';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { computeProtoWeightBreakdown } from '@/utils/construction/protomech';
import {
  getProtoArmorSlotErrors,
  getProtoPlacementErrors,
} from '@/utils/construction/protomech/mainGun';

beforeAll(initializeEquipment);

/** The bin the editor's equipment list has by `id`. */
function binOf(id: string) {
  const bin = getEquipmentLookupService()
    .getAllEquipment()
    .find(
      (item) =>
        item.id === id && item.category === EquipmentCategory.AMMUNITION,
    );
  if (!bin) throw new Error(`No bin ${id}`);
  return bin;
}

const bins = (id: string, count: number, location: ProtoMechLocation) =>
  Array.from({ length: count }, (_, i) =>
    createProtoMechMountedEquipment(binOf(id), `b${i}`, location),
  );

// The first six share their launcher's id, the next two only its ammunition
// group; a plasma rifle's bin is in the launcher's category.
const PROTO_BINS = [
  'clan-lb-5-x-ac',
  'clan-lb-10-x-ac',
  'clan-lb-20-x-ac',
  'mrm-10',
  'mrm-40',
  'ams',
  'ammo-lrm-20',
  'ammo-srm-6',
  'plasma-rifle-ammo',
];

describe('a ProtoMech', () => {
  const weigh = (equipment: ReturnType<typeof bins>) =>
    computeProtoWeightBreakdown({
      ...createDefaultProtoMechState({ tonnage: 15 }),
      equipment,
      weightPerUnit: 15,
    });

  it.each(PROTO_BINS)('weighs a bin of %s as a bin, with no heat', (id) => {
    const none = weigh([]);
    const one = weigh(bins(id, 1, ProtoMechLocation.TORSO));
    expect(one.mounts[0]!.weight).toBe(binOf(id).weight);
    expect(one.heatSinks).toBe(none.heatSinks);
    expect(one.minimum! - none.minimum!).toBeCloseTo(binOf(id).weight);
  });

  it('gives bins that share a launcher id no torso or arm slot', () => {
    const torso = bins('clan-lb-10-x-ac', 3, ProtoMechLocation.TORSO);
    const arm = bins('mrm-10', 2, ProtoMechLocation.LEFT_ARM);
    const { armorType } = createDefaultProtoMechState({ tonnage: 15 });
    expect(getProtoArmorSlotErrors(9, false, armorType, torso)).toEqual([]);
    expect(getProtoPlacementErrors(9, false, arm)).toEqual([]);
  });
});

const AIRCRAFT: readonly [string, Partial<CreateAerospaceOptions>][] = [
  ['an aerospace fighter', {}],
  ['a conventional fighter', { isConventional: true }],
  ['a small craft', { isSmallCraft: true, tonnage: 150 }],
  ['a fixed-wing support craft', { isFixedWingSupport: true }],
];

describe.each(AIRCRAFT)('%s', (_family, options) => {
  it.each(['mrm-20', 'clan-lb-10-x-ac', 'ams'])(
    'weighs a bin of %s as a bin',
    (id) => {
      const state = createDefaultAerospaceState({
        name: 'P',
        tonnage: 50,
        techBase: id.startsWith('clan') ? TechBase.CLAN : TechBase.INNER_SPHERE,
        ...options,
      });
      // Read for fixed-wing support only, which has no mass without them.
      Object.assign(state, {
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 3,
      });
      const bin = createAerospaceMountedEquipment(
        binOf(id),
        'b',
        AerospaceLocation.FUSELAGE,
      );
      const weigh = (equipment: (typeof bin)[]) => {
        const mass = computeAerospaceEditorMass({ ...state, equipment });
        const terms = mass.terms as
          | { getWeightWeapon?: number; getWeightAmmo?: number }
          | undefined;
        return {
          weapons: terms?.getWeightWeapon,
          ammo: terms?.getWeightAmmo,
        };
      };
      const none = weigh([]);
      const one = weigh([bin]);
      expect(one.weapons).toBe(none.weapons);
      expect(one.ammo! - none.ammo!).toBe(binOf(id).weight);
    },
  );
});
