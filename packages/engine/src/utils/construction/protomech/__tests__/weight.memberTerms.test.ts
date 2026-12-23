/**
 * Independently measured Java member masses for grouped ProtoMech mounted
 * equipment through the real pricing owner (`computeProtoWeightBreakdown`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `TestEntity.java:627-668,716-725,1011-1033,2065-2067`
 * - `TestProtoMek.java:135-178,240-243,492-507`
 * - `Entity.java:5105-5139`, `Mounted.java:272-279`, `ArmorType.java:59`
 * - `TAGWeapon.java:55`, `CLLightTAG.java:49`, `MiscType.java:9415-9455`
 *
 * @spec openspec/changes/establish-all-unit-data-parity/specs/protomech-unit-system/spec.md
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { BlkParserService } from '@/services/conversion/BlkParserService';
import sources from '@/services/units/handlers/__tests__/fixtures/source-load-legality.json';
import { ProtoMechUnitHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
import { mapProtoMechDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { ProtoMechLocation as L } from '@/types/construction/UnitLocation';

import {
  initializeCatalog,
  resetCatalogCache,
} from '../../equipmentBV/catalogLoader';
import { getEquipmentEntry } from '../../equipmentBVResolver';
import { classifyProtoCatalogMount } from '../mountWeightClass';
import {
  computeProtoWeight,
  computeProtoWeightBreakdown,
  getProtoMinimumWeight,
} from '../weight';
import oracle from './fixtures/weight-java.json';

const parser = new BlkParserService();
const handler = new ProtoMechUnitHandler();

const SAMPLED_PATHS = [
  'protomeks/3060/Centaur.blk',
  'protomeks/3060/Centaur 4.blk',
  'protomeks/3060/Gorgon 2.blk',
  'protomeks/3060/Gorgon 4.blk',
  'protomeks/3060/Hydra 2.blk',
  'protomeks/3060/Roc 4.blk',
  'protomeks/3060/Satyr.blk',
  'protomeks/3060/Satyr 4.blk',
  'protomeks/3075/Basilisk 3.blk',
  'protomeks/3145/HippogriffProtomech.blk',
  'protomeks/3145/NTNU/Cecerops 5.blk',
  'protomeks/3145/NTNU/Gorgon 6.blk',
  'protomeks/3145/NTNU/Roc 5.blk',
  'protomeks/WoR/Basilisk ProtoMech (Quad) B.blk',
  'protomeks/WoR/Boggart Ultraheavy ProtoMech.blk',
  'protomeks/WoR/Hobgoblin Ultraheavy ProtoMech.blk',
  'synthetic/UMU4-std.blk',
] as const;

const SAMPLED_ORACLE_ROWS = SAMPLED_PATHS.map((targetPath) => {
  const row = oracle.rows.find((entry) => entry.path === targetPath);
  if (!row) throw new Error(`Missing oracle row: ${targetPath}`);
  return row;
});

function loadNativeOracleUnit(reference: (typeof oracle.rows)[number]) {
  const content =
    reference.content ??
    sources.nativeValidity.rows.find((row) => row.path === reference.path)
      ?.content;
  if (!content) throw new Error(`Missing source: ${reference.path}`);
  expect(createHash('sha256').update(content).digest('hex')).toBe(
    reference.sha256,
  );
  const document = parser.parse(content);
  if (!document.success) throw new Error(JSON.stringify(document.error));
  const parsed = handler.parse(document.data.document);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
  return parsed.data.unit;
}

const baseUnit = {
  weightPerUnit: 5,
  engineRating: 0,
  armorType: 42,
  hasMainGun: false,
  armorByLocation: {
    [L.HEAD]: 3,
    [L.TORSO]: 0,
    [L.LEFT_ARM]: 0,
    [L.RIGHT_ARM]: 0,
    [L.LEGS]: 0,
    [L.MAIN_GUN]: 0,
  },
  equipment: [],
};

describe('ProtoMech mounted-equipment Java member masses', () => {
  afterEach(() => {
    resetCatalogCache();
  });

  describe('native BLK calculation (curated <=30-unit pinned sample)', () => {
    it.each(SAMPLED_ORACLE_ROWS)(
      'matches every Java member term independently for $path',
      (reference) => {
        const unit = loadNativeOracleUnit(reference);
        const breakdown = computeProtoWeightBreakdown(unit);

        const expectedMiscEquip =
          reference.terms.jumpJets +
          reference.terms.umu +
          reference.terms.myomer +
          reference.terms.ei +
          reference.terms.otherEquipment;

        expect(breakdown.mounted.misc).toBe(reference.terms.motiveExtras);
        expect(breakdown.mounted.powerAmplifiers).toBe(
          reference.terms.powerAmp,
        );
        expect(breakdown.mounted.carryingSpace).toBe(
          reference.terms.carryingSpace,
        );
        expect(breakdown.mounted.armoredComponents).toBe(
          reference.terms.armoredComponents,
        );

        expect(breakdown.mounted.weapons).not.toBeNull();
        expect(breakdown.mounted.ammo).not.toBeNull();
        expect(breakdown.mounted.miscEquipment).not.toBeNull();

        expect(breakdown.mounted.weapons!).toBeCloseTo(
          reference.terms.weapons,
          9,
        );
        expect(breakdown.mounted.ammo!).toBeCloseTo(reference.terms.ammo, 9);
        expect(breakdown.mounted.miscEquipment!).toBeCloseTo(
          expectedMiscEquip,
          9,
        );

        // Preserve exact sum, mount ordering, and verbatim source equipmentId identity.
        expect(breakdown.missingEquipment).toEqual([]);
        expect(breakdown.exact).not.toBeNull();
        expect(breakdown.total).toBe(reference.total);

        const activeSourceIds = unit.equipment
          .filter(
            (mount) => !(mount.location === L.MAIN_GUN && !unit.hasMainGun),
          )
          .map((mount) => mount.equipmentId);
        expect(breakdown.mounts.map((mount) => mount.equipmentId)).toEqual(
          activeSourceIds,
        );
        expect(
          breakdown.mounts.every(
            (mount) => mount.weight !== null && mount.category !== null,
          ),
        ).toBe(true);

        const memberSum =
          breakdown.mounted.misc +
          breakdown.mounted.miscEquipment! +
          breakdown.mounted.weapons! +
          breakdown.mounted.ammo! +
          breakdown.mounted.powerAmplifiers +
          breakdown.mounted.carryingSpace +
          breakdown.mounted.armoredComponents;
        const mountSum = breakdown.mounts.reduce(
          (sum, mount) => sum + (mount.weight ?? 0),
          0,
        );
        expect(memberSum).toBeCloseTo(mountSum, 12);
      },
    );

    it('classifies EDP armor mount outside getWeightMiscEquip while keeping armor mass in core.armor', () => {
      const reference = SAMPLED_ORACLE_ROWS.find((row) =>
        row.path.endsWith('/Basilisk ProtoMech (Quad) B.blk'),
      )!;
      const breakdown = computeProtoWeightBreakdown(
        loadNativeOracleUnit(reference),
      );
      const edpMount = breakdown.mounts.find(
        (mount) => mount.equipmentId === 'Clan Electric Discharge ProtoMech',
      );
      expect(edpMount).toEqual({
        equipmentId: 'Clan Electric Discharge ProtoMech',
        weight: 0,
        category: 'armor',
      });
      expect(breakdown.core.armor).toBeCloseTo(2.1, 9);
      expect(breakdown.mounted.weapons).toBe(0);
      expect(breakdown.mounted.ammo).toBe(0);
      expect(breakdown.mounted.miscEquipment).toBeCloseTo(1.175, 9);
    });
  });

  describe('editor calculation path (store state and catalog IDs)', () => {
    it('measures individual Java member terms for library-opened editor ProtoMechs', () => {
      const def = JSON.parse(
        fs
          .readFileSync(
            path.join(
              process.cwd(),
              'public/data/units/protomechs/Centaur.json',
            ),
            'utf8',
          )
          .replace(/^\uFEFF/, ''),
      );
      const state = mapProtoMechDefinitionToState(def);
      const breakdown = computeProtoWeightBreakdown({
        weightPerUnit: state.tonnage,
        engineRating: state.engineRating,
        armorType: state.armorType,
        hasMainGun: state.hasMainGun,
        armorByLocation: state.armorByLocation,
        equipment: state.equipment,
        metadata: { year: state.year },
      });

      expect(breakdown.mounted).toEqual({
        misc: 0,
        miscEquipment: 0,
        weapons: expect.closeTo(1.35, 9),
        ammo: expect.closeTo(0.4, 9),
        powerAmplifiers: 0,
        carryingSpace: 0,
        armoredComponents: 0,
      });
      expect(breakdown.total).toBe(5);
    });

    it('classifies editor catalog IDs, rear prefixes, and absent Main Gun consistently', () => {
      const equipment = [
        { equipmentId: 'clan-er-medium-laser', location: L.TORSO },
        { equipmentId: 'clan-light-tag', location: L.LEFT_ARM },
        { equipmentId: 'clan-lrm-10', location: L.TORSO },
        { equipmentId: '(R) CLERMicroLaser', location: L.TORSO },
        { equipmentId: 'clan-light-active-probe', location: L.TORSO },
        { equipmentId: 'clan-ecm', location: L.TORSO },
        { equipmentId: 'protomech-melee-weapon', location: L.RIGHT_ARM },
        { equipmentId: 'protomech-quad-melee-system', location: L.TORSO },
        { equipmentId: 'clan-electric-discharge-protomech', location: L.TORSO },
        { equipmentId: 'Clan Ammo SRM-2 (10)', location: L.TORSO },
        { equipmentId: 'CLERLargeLaser', location: L.MAIN_GUN },
      ];
      const breakdown = computeProtoWeightBreakdown({
        ...baseUnit,
        hasMainGun: false,
        equipment,
      });

      expect(breakdown.mounts.map((m) => m.equipmentId)).toEqual(
        equipment.slice(0, -1).map((m) => m.equipmentId),
      );
      expect(breakdown.mounts.map((m) => m.category)).toEqual([
        'weapon',
        'weapon',
        'weapon',
        'weapon',
        'miscEquipment',
        'miscEquipment',
        'miscEquipment',
        'miscEquipment',
        'armor',
        'ammo',
      ]);
      // Weapons: ERML (1.0) + Light TAG (0.5) + Proto LRM-10 (2.0) + (R) ERMicroLaser (0.25) = 3.75
      expect(breakdown.mounted.weapons).toBeCloseTo(3.75, 9);
      // MiscEquip: Light Active Probe (0.5) + Clan ECM (1.0) + Proto Melee (0.5) + Quad Melee (1.0) = 3.0
      expect(breakdown.mounted.miscEquipment).toBeCloseTo(3.0, 9);
      // Ammo: SRM-2 (10 shots) = 0.2
      expect(breakdown.mounted.ammo).toBeCloseTo(0.2, 9);
      expect(breakdown.mounted.misc).toBe(0);
      expect(breakdown.mounted.powerAmplifiers).toBe(0);
      expect(breakdown.mounted.carryingSpace).toBe(0);
      expect(breakdown.mounted.armoredComponents).toBe(0);
    });
  });

  describe('equal-and-opposite drift hidden by a grouped total', () => {
    it('exposes weapon-vs-miscEquipment and weapon-vs-ammo drift that leaves the mounted total unchanged', () => {
      const unit = {
        ...baseUnit,
        equipment: [
          { equipmentId: 'CLLightTAG', location: L.TORSO },
          { equipmentId: 'CLLightActiveProbe', location: L.TORSO },
          { equipmentId: 'CLSRM2', location: L.TORSO },
          { equipmentId: 'Clan Ammo SRM-2 (10)', location: L.TORSO },
        ],
      };
      const breakdown = computeProtoWeightBreakdown(unit);
      const groupedTotal = breakdown.mounts.reduce(
        (sum, mount) => sum + (mount.weight ?? 0),
        0,
      );

      // Actual Java split: weapons = 0.5 (CLLightTAG) + 0.5 (CLSRM2) = 1.0,
      // miscEquipment = 0.5 (CLLightActiveProbe), ammo = 0.2 (SRM-2 x10). Total = 1.7.
      expect(groupedTotal).toBeCloseTo(1.7, 12);
      expect(breakdown.mounted.weapons).toBeCloseTo(1.0, 12);
      expect(breakdown.mounted.miscEquipment).toBeCloseTo(0.5, 12);
      expect(breakdown.mounted.ammo).toBeCloseTo(0.2, 12);

      // Equal-and-opposite drift #1: misclassifying CLLightTAG as miscEquipment
      // shifts -0.5 out of weapons and +0.5 into miscEquipment, leaving the group total exact.
      const driftedMisc = {
        weapons: 0.5,
        miscEquipment: 1.0,
        ammo: 0.2,
      };
      expect(
        driftedMisc.weapons + driftedMisc.miscEquipment + driftedMisc.ammo,
      ).toBeCloseTo(groupedTotal, 12);
      expect(breakdown.mounted.weapons! - driftedMisc.weapons).toBeCloseTo(
        0.5,
        12,
      );
      expect(
        breakdown.mounted.miscEquipment! - driftedMisc.miscEquipment,
      ).toBeCloseTo(-0.5, 12);

      // Equal-and-opposite drift #2: -0.2 on weapons and +0.2 on ammo keeps total exact.
      const driftedAmmo = {
        weapons: 0.8,
        miscEquipment: 0.5,
        ammo: 0.4,
      };
      expect(
        driftedAmmo.weapons + driftedAmmo.miscEquipment + driftedAmmo.ammo,
      ).toBeCloseTo(groupedTotal, 12);
      expect(breakdown.mounted.weapons! - driftedAmmo.weapons).toBeCloseTo(
        0.2,
        12,
      );
      expect(breakdown.mounted.ammo! - driftedAmmo.ammo).toBeCloseTo(-0.2, 12);
    });
  });

  describe('missing or ambiguous class and unknown-not-zero discipline', () => {
    it.each([
      ['unknown equipment id', 'not-in-catalog'],
      ['malformed shot count', 'Clan Ammo SRM-2 (abc)'],
      ['stray shot count on launcher', 'CLERMediumLaser (5)'],
    ])(
      'returns null (never 0) for all mount-fed buckets on %s',
      (_label, badId) => {
        const unit = {
          ...baseUnit,
          equipment: [
            { equipmentId: 'CLERMediumLaser', location: L.TORSO },
            { equipmentId: 'ProtoMechJumpJet', location: L.TORSO },
            { equipmentId: 'Clan Ammo SRM-2 (10)', location: L.TORSO },
            { equipmentId: badId, location: L.TORSO },
          ],
        };
        const breakdown = computeProtoWeightBreakdown(unit);
        expect(breakdown.mounts[3]).toEqual({
          equipmentId: badId,
          weight: null,
          category: null,
        });
        expect(breakdown.mounted.weapons).toBeNull();
        expect(breakdown.mounted.ammo).toBeNull();
        expect(breakdown.mounted.miscEquipment).toBeNull();
        // Unconditionally-zero TestProtoMek getters remain exact 0.
        expect(breakdown.mounted.misc).toBe(0);
        expect(breakdown.mounted.powerAmplifiers).toBe(0);
        expect(breakdown.mounted.carryingSpace).toBe(0);
        expect(breakdown.mounted.armoredComponents).toBe(0);
        expect(breakdown.exact).toBeNull();
        expect(breakdown.total).toBeNull();
      },
    );

    it('keeps shotless known proto ammo unavailable (null, never 0) while reporting known sibling terms', () => {
      const unit = {
        ...baseUnit,
        equipment: [
          { equipmentId: 'CLERMediumLaser', location: L.TORSO },
          { equipmentId: 'ProtoMechJumpJet', location: L.TORSO },
          { equipmentId: 'clan-ammo-srm-2', location: L.TORSO },
        ],
      };
      const breakdown = computeProtoWeightBreakdown(unit);
      expect(breakdown.mounts[2]).toEqual({
        equipmentId: 'clan-ammo-srm-2',
        weight: null,
        category: 'ammo',
      });
      expect(breakdown.mounted.ammo).toBeNull();
      expect(breakdown.mounted.weapons).toBe(1);
      expect(breakdown.mounted.miscEquipment).toBe(0.05);
      expect(breakdown.total).toBeNull();
    });

    it('keeps variable-weight known misc unavailable (null, never 0) while reporting known sibling terms', () => {
      const unit = {
        ...baseUnit,
        equipment: [
          { equipmentId: 'CLERMediumLaser', location: L.TORSO },
          { equipmentId: 'Clan Ammo SRM-2 (10)', location: L.TORSO },
          { equipmentId: 'ISMASC', location: L.TORSO },
        ],
      };
      const breakdown = computeProtoWeightBreakdown(unit);
      expect(breakdown.mounts[2]).toEqual({
        equipmentId: 'ISMASC',
        weight: null,
        category: 'miscEquipment',
      });
      expect(breakdown.mounted.miscEquipment).toBeNull();
      expect(breakdown.mounted.weapons).toBe(1);
      expect(breakdown.mounted.ammo).toBeCloseTo(0.2, 9);
      expect(breakdown.total).toBeNull();
    });

    it.each([
      ['ISAPDS (risc-apds)', 'ISAPDS', 3],
      ['B-Pod (b-pod)', 'b-pod', 1],
      ['M-Pod (m-pod)', 'm-pod', 1],
    ])(
      'classifies native WeaponType stored under Miscellaneous (%s) as weapon, never miscEquipment',
      (_label, equipmentId, expectedWeight) => {
        const breakdown = computeProtoWeightBreakdown({
          ...baseUnit,
          equipment: [
            { equipmentId: 'CLERMediumLaser', location: L.TORSO },
            { equipmentId, location: L.TORSO },
          ],
        });
        expect(breakdown.mounts[1]).toEqual({
          equipmentId,
          weight: expectedWeight,
          category: 'weapon',
        });
        expect(breakdown.mounted.weapons).toBeCloseTo(1 + expectedWeight, 9);
        expect(breakdown.mounted.miscEquipment).toBe(0);
        expect(breakdown.mounted.ammo).toBe(0);
      },
    );

    it('classifies genuine MiscType heavy-armor as miscEquipment (not excluded armor) while failing closed on real ArmorType and non-registry structure/armor', () => {
      const heavyArmor = computeProtoWeightBreakdown({
        ...baseUnit,
        equipment: [
          { equipmentId: 'CLERMediumLaser', location: L.TORSO },
          { equipmentId: 'heavy-armor', location: L.TORSO },
        ],
      });
      expect(heavyArmor.mounts[1]).toEqual({
        equipmentId: 'heavy-armor',
        weight: 0,
        category: 'miscEquipment',
      });
      expect(heavyArmor.mounted.weapons).toBe(1);
      expect(heavyArmor.mounted.miscEquipment).toBe(0);
      expect(heavyArmor.mounted.ammo).toBe(0);

      for (const armorId of [
        'is-reflective-registry',
        'clan-reflective-registry',
        'is-vehicular-stealth-registry',
        'is-ba-stealth-basic-registry',
        'clan-ferro-lamellor-registry',
      ]) {
        expect(
          classifyProtoCatalogMount(armorId, getEquipmentEntry(armorId)),
        ).toBeNull();
      }

      // Non-registry excluded structure/armor fail closed; non-registry negative MiscType stays miscEquipment.
      expect(
        classifyProtoCatalogMount('is-endo-steel', {
          id: 'is-endo-steel',
          name: 'IS Endo Steel',
          category: 'Miscellaneous',
          techBase: 'Inner Sphere',
          battleValue: 0,
          weight: 0,
        }),
      ).toBeNull();
      expect(
        classifyProtoCatalogMount('custom-stealth-sensor', {
          id: 'custom-stealth-sensor',
          name: 'Custom Stealth Sensor',
          category: 'Miscellaneous',
          techBase: 'Clan',
          battleValue: 0,
          weight: 0.5,
        }),
      ).toBe('miscEquipment');
      // Synthetic alias resolving to Coolant Pod (AmmoType) fails closed even if lookupName bypasses isAmmunitionEquipmentId.
      expect(
        classifyProtoCatalogMount('ISCoolantPod', {
          id: 'coolant-pod',
          name: 'Coolant Pod',
          category: 'Miscellaneous',
          techBase: 'Inner Sphere',
          battleValue: 0,
          weight: 1,
        }),
      ).toBeNull();
    });

    it.each([
      ['excluded Heat Sink category', 'single-heat-sink'],
      ['excluded Miscellaneous compact heat sink', '1-compact-heat-sink'],
      ['excluded ArmorType registry entry', 'is-reflective-registry'],
      [
        'catalog ammo without ProtoMech per-shot record',
        'clan-ammo-lrm-10-registry',
      ],
    ])(
      'treats ambiguous/excluded fixed-weight catalog mount (%s) as null class without changing total rules',
      (_label, equipmentId) => {
        const unit = {
          ...baseUnit,
          equipment: [
            { equipmentId: 'CLERMediumLaser', location: L.TORSO },
            { equipmentId, location: L.TORSO },
          ],
        };
        const breakdown = computeProtoWeightBreakdown(unit);
        expect(breakdown.mounts[1].equipmentId).toBe(equipmentId);
        expect(breakdown.mounts[1].weight).not.toBeNull();
        expect(breakdown.mounts[1].category).toBeNull();
        expect(breakdown.mounted.weapons).toBeNull();
        expect(breakdown.mounted.ammo).toBeNull();
        expect(breakdown.mounted.miscEquipment).toBeNull();
        // Existing total / wrapper behavior is preserved without rule changes.
        expect(computeProtoWeight(unit)).toEqual({
          total: breakdown.total,
          missingEquipment: [],
        });
        expect(getProtoMinimumWeight(unit)).toBe(breakdown.minimum);
      },
    );

    it('withholds mount-fed buckets when a synthetic catalog entry has an unrecognized category', () => {
      initializeCatalog([
        {
          id: 'mystery-module',
          name: 'Mystery Module',
          category: 'Experimental',
          techBase: 'Clan',
          battleValue: 0,
          weight: 1,
        },
      ]);
      const breakdown = computeProtoWeightBreakdown({
        ...baseUnit,
        equipment: [{ equipmentId: 'mystery-module', location: L.TORSO }],
      });
      expect(breakdown.mounts).toEqual([
        { equipmentId: 'mystery-module', weight: 1, category: null },
      ]);
      expect(breakdown.mounted.weapons).toBeNull();
      expect(breakdown.mounted.ammo).toBeNull();
      expect(breakdown.mounted.miscEquipment).toBeNull();
    });

    it('withholds mount-fed buckets (null, never 0) when core engine or armor is unavailable', () => {
      const badArmor = computeProtoWeightBreakdown({
        ...baseUnit,
        armorType: 99,
        equipment: [{ equipmentId: 'CLERMediumLaser', location: L.TORSO }],
      });
      expect(badArmor.mounted).toEqual({
        misc: 0,
        miscEquipment: null,
        weapons: null,
        ammo: null,
        powerAmplifiers: 0,
        carryingSpace: 0,
        armoredComponents: 0,
      });

      const badEngine = computeProtoWeightBreakdown({
        ...baseUnit,
        engineRating: 501,
        equipment: [{ equipmentId: 'CLERMediumLaser', location: L.TORSO }],
      });
      expect(badEngine.mounted).toEqual({
        misc: 0,
        miscEquipment: null,
        weapons: null,
        ammo: null,
        powerAmplifiers: 0,
        carryingSpace: 0,
        armoredComponents: 0,
      });
    });
  });
});
