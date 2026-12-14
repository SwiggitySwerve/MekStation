/**
 * Aerospace uniform Reflective / Reactive armor tech-side fidelity across
 * definition mapping -> custom serialization -> reopen, including live
 * construction-weight terms, live & saved-contract BV parity, and absence of
 * invented component tech sides.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `megamek/src/megamek/common/loaders/BLKFile.java:501-525,1950-1958`
 *     (`loadSVArmor`, `setArmorTechLevelFromDataFile`)
 *   - `megamek/src/megamek/common/equipment/ArmorType.java:96-101,565-664,783-784,822-851,887-917`
 *     (`ArmorType.forEntity` side resolution, Clan Reactive/Reflective)
 *   - `megamek/src/megamek/common/EquipmentType.java:87-88`
 *     (`T_ARMOR_REACTIVE = 2`, `T_ARMOR_REFLECTIVE = 3`)
 *   - `megamek/src/megamek/common/battleValue/BVCalculator.java:1489-1498`
 *     (`armorMultiplier`: `1.5` for both IS and Clan Reactive/Reflective)
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import fs from 'node:fs';
import path from 'node:path';

import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { computeAerospaceBVFromState } from '@/utils/construction/aerospace/aerospaceStateBVProjection';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { contractUnitToBVUnit } from '@/utils/construction/contractBVUnitAdapter';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '../aerospaceDefinitionMapper';
import { mapAerospaceArmorType } from '../aerospaceDefinitionMapper.helpers';
import { isDefinitionForFamily } from '../definitionTypes';

const AEROSPACE_DATA_DIR = path.join(
  process.cwd(),
  'public/data/units/aerospace',
);

function loadCatalogAerospaceDefinition(fileName: string): AerospaceDefinition {
  const raw = JSON.parse(
    fs.readFileSync(path.join(AEROSPACE_DATA_DIR, fileName), 'utf8'),
  );
  const parsed = UnitContract.parse(raw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition: ${fileName}`);
  }
  return parsed;
}

function saveAndReopenAerospace(
  state: ReturnType<typeof mapAerospaceDefinitionToState>,
  id: string,
) {
  const savedRaw = serializeCustomAerospaceState(state, {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: Era.DARK_AGE,
  });
  const saved = UnitContract.parse(JSON.parse(JSON.stringify(savedRaw)));
  if (!isDefinitionForFamily('aerospace', saved)) {
    throw new Error(`Saved unit ${id} is not an aerospace definition`);
  }
  const reopened = mapAerospaceDefinitionToState(saved);
  return { saved, reopened };
}

function computeSavedContractBV(saved: AerospaceDefinition): number {
  const result = calculateBattleValueForUnit(
    contractUnitToBVUnit(saved as Parameters<typeof contractUnitToBVUnit>[0]),
  );
  if (!result || result.kind !== 'aerospace') {
    throw new Error(`Expected aerospace BV for saved unit ${saved.id}`);
  }
  return result.breakdown.final;
}

describe('mapAerospaceArmorType shared BLK armor identity', () => {
  it('preserves Clan vs Inner Sphere side for Reflective and Reactive tags and explicit enum/contract tags', () => {
    expect(mapAerospaceArmorType('REFLECTIVE', TechBase.CLAN)).toBe(
      ArmorTypeEnum.REFLECTIVE_CLAN,
    );
    expect(mapAerospaceArmorType('REFLECTIVE', TechBase.INNER_SPHERE)).toBe(
      ArmorTypeEnum.REFLECTIVE,
    );
    expect(
      mapAerospaceArmorType('REFLECTIVE_CLAN', TechBase.INNER_SPHERE),
    ).toBe(ArmorTypeEnum.REFLECTIVE_CLAN);
    expect(mapAerospaceArmorType('REACTIVE', TechBase.CLAN)).toBe(
      ArmorTypeEnum.REACTIVE_CLAN,
    );
    expect(mapAerospaceArmorType('REACTIVE', TechBase.INNER_SPHERE)).toBe(
      ArmorTypeEnum.REACTIVE,
    );
    expect(mapAerospaceArmorType('REACTIVE_CLAN', TechBase.INNER_SPHERE)).toBe(
      ArmorTypeEnum.REACTIVE_CLAN,
    );
    // Enum values round-trip unchanged regardless of tech base parameter.
    expect(
      mapAerospaceArmorType(
        ArmorTypeEnum.REFLECTIVE_CLAN,
        TechBase.INNER_SPHERE,
      ),
    ).toBe(ArmorTypeEnum.REFLECTIVE_CLAN);
    expect(
      mapAerospaceArmorType(ArmorTypeEnum.REACTIVE_CLAN, TechBase.INNER_SPHERE),
    ).toBe(ArmorTypeEnum.REACTIVE_CLAN);
  });

  it('retains fighter-specific ferro-aluminum and special aerospace tags', () => {
    expect(mapAerospaceArmorType('FERRO_ALUMINUM', TechBase.CLAN)).toBe(
      ArmorTypeEnum.FERRO_FIBROUS_CLAN,
    );
    expect(mapAerospaceArmorType('FERRO_ALUMINUM', TechBase.INNER_SPHERE)).toBe(
      ArmorTypeEnum.FERRO_FIBROUS_IS,
    );
    expect(
      mapAerospaceArmorType('HEAVY_FERRO_ALUMINUM', TechBase.INNER_SPHERE),
    ).toBe(ArmorTypeEnum.HEAVY_FERRO);
    expect(
      mapAerospaceArmorType('LIGHT_FERRO_ALUMINUM', TechBase.INNER_SPHERE),
    ).toBe(ArmorTypeEnum.LIGHT_FERRO);
    expect(
      mapAerospaceArmorType('FERRO_ALUMINUM_PROTO', TechBase.INNER_SPHERE),
    ).toBe(ArmorTypeEnum.FERRO_FIBROUS_PROTO);
    expect(mapAerospaceArmorType('PRIMITIVE', TechBase.INNER_SPHERE)).toBe(
      ArmorTypeEnum.PRIMITIVE,
    );
    expect(
      mapAerospaceArmorType('ANTI_PENETRATIVE_ABLATION', TechBase.INNER_SPHERE),
    ).toBe(ArmorTypeEnum.ANTI_PENETRATIVE_ABLATION);
    expect(mapAerospaceArmorType('STANDARD', TechBase.CLAN)).toBe(
      ArmorTypeEnum.STANDARD,
    );
  });
});

describe('aerospace armor tech-side map -> save -> reopen parity', () => {
  it.each([
    {
      label:
        'Cheetah IIC (pure Clan Reflective — no invented componentTechBases)',
      fileName: 'Cheetah IIC.json',
      expectedArmorType: ArmorTypeEnum.REFLECTIVE_CLAN,
      expectedSavedArmorTag: 'REFLECTIVE_CLAN',
      expectedSavedTechBase: 'CLAN',
      expectedSavedComponentTechBases: undefined,
      expectedTechBaseMode: undefined,
      expectedChassisTechBase: undefined,
      expectedArmorWeight: 5,
      expectedTotalWeight: 25,
      expectedBV: 1339,
      expectedBlkArmorTech: '2',
      expectedTerms: {
        getWeightEngine: 4.5,
        getWeightControls: 2,
        getWeightFuel: 4,
        getWeightHeatSinks: 5,
        getWeightArmor: 5,
        getWeightMisc: 0,
        getWeightMiscEquip: 0.5,
        getWeightWeapon: 4,
        getWeightAmmo: 0,
        getWeightPowerAmp: 0,
        getWeightCarryingSpace: 0,
      },
    },
    {
      label: 'Seydlitz C (Mixed IS chassis + Clan Reflective)',
      fileName: 'Seydlitz C.json',
      expectedArmorType: ArmorTypeEnum.REFLECTIVE_CLAN,
      expectedSavedArmorTag: 'REFLECTIVE_CLAN',
      expectedSavedTechBase: 'MIXED',
      expectedSavedComponentTechBases: {
        chassis: 'INNER_SPHERE',
        armor: 'CLAN',
      },
      expectedTechBaseMode: TechBaseMode.MIXED,
      expectedChassisTechBase: TechBase.INNER_SPHERE,
      expectedArmorWeight: 3.5,
      expectedTotalWeight: 20,
      expectedBV: 1690,
      expectedBlkArmorTech: '2',
      expectedTerms: {
        getWeightEngine: 3.5,
        getWeightControls: 3,
        getWeightFuel: 3,
        getWeightHeatSinks: 0,
        getWeightArmor: 3.5,
        getWeightMisc: 0,
        getWeightMiscEquip: 1,
        getWeightWeapon: 6,
        getWeightAmmo: 0,
        getWeightPowerAmp: 0,
        getWeightCarryingSpace: 0,
      },
    },
    {
      label: 'Kublai E (Mixed Clan chassis + Clan Reflective)',
      fileName: 'Kublai E.json',
      expectedArmorType: ArmorTypeEnum.REFLECTIVE_CLAN,
      expectedSavedArmorTag: 'REFLECTIVE_CLAN',
      expectedSavedTechBase: 'MIXED',
      expectedSavedComponentTechBases: {
        chassis: 'CLAN',
        armor: 'CLAN',
      },
      expectedTechBaseMode: TechBaseMode.MIXED,
      expectedChassisTechBase: TechBase.CLAN,
      expectedArmorWeight: 11.5,
      expectedTotalWeight: 79,
      expectedBV: 2181,
      expectedBlkArmorTech: '2',
      expectedTerms: {
        getWeightEngine: 26.5,
        getWeightControls: 3,
        getWeightFuel: 5,
        getWeightHeatSinks: 10,
        getWeightArmor: 11.5,
        getWeightMisc: 0,
        getWeightMiscEquip: 0,
        getWeightWeapon: 21,
        getWeightAmmo: 2,
        getWeightPowerAmp: 0,
        getWeightCarryingSpace: 0,
      },
    },
    {
      label:
        'Cutlass CUT-01D (pure IS Reflective — no invented componentTechBases)',
      fileName: 'Cutlass CUT-01D.json',
      expectedArmorType: ArmorTypeEnum.REFLECTIVE,
      expectedSavedArmorTag: 'REFLECTIVE',
      expectedSavedTechBase: 'INNER_SPHERE',
      expectedSavedComponentTechBases: undefined,
      expectedTechBaseMode: undefined,
      expectedChassisTechBase: undefined,
      expectedArmorWeight: 16,
      expectedTotalWeight: 70,
      expectedBV: 2680,
      expectedBlkArmorTech: '1',
      expectedTerms: {
        getWeightEngine: 15,
        getWeightControls: 3,
        getWeightFuel: 5,
        getWeightHeatSinks: 2,
        getWeightArmor: 16,
        getWeightMisc: 0,
        getWeightMiscEquip: 3,
        getWeightWeapon: 24,
        getWeightAmmo: 2,
        getWeightPowerAmp: 0,
        getWeightCarryingSpace: 0,
      },
    },
  ])(
    '$label preserves armor side, weight terms, and BV across map -> save -> reopen',
    ({
      fileName,
      expectedArmorType,
      expectedSavedArmorTag,
      expectedSavedTechBase,
      expectedSavedComponentTechBases,
      expectedTechBaseMode,
      expectedChassisTechBase,
      expectedArmorWeight,
      expectedTotalWeight,
      expectedBV,
      expectedBlkArmorTech,
      expectedTerms,
    }) => {
      const def = loadCatalogAerospaceDefinition(fileName);
      const mapped = mapAerospaceDefinitionToState(def);

      expect(mapped.armorType).toBe(expectedArmorType);
      expect(mapped.armorTonnage).toBe(expectedArmorWeight);
      expect(mapped.techBaseMode).toBe(expectedTechBaseMode);
      expect(mapped.chassisTechBase).toBe(expectedChassisTechBase);

      const mappedMass = computeAerospaceEditorMass(mapped);
      expect(mappedMass.available).toBe(true);
      if (!mappedMass.available) return;
      expect(mappedMass.terms).toEqual(expectedTerms);
      expect(mappedMass.exact).toBe(expectedTotalWeight);
      expect(mappedMass.used).toBe(expectedTotalWeight);
      expect(computeAerospaceBVFromState(mapped).final).toBe(expectedBV);

      const { saved, reopened } = saveAndReopenAerospace(
        mapped,
        `custom-${def.id}-side-check`,
      );
      expect(saved.techBase).toBe(expectedSavedTechBase);
      expect(saved.armor?.type).toBe(expectedSavedArmorTag);
      expect(saved.componentTechBases).toEqual(expectedSavedComponentTechBases);
      expect(computeSavedContractBV(saved)).toBe(expectedBV);

      expect(reopened.armorType).toBe(expectedArmorType);
      expect(reopened.armorTonnage).toBe(expectedArmorWeight);
      expect(reopened.techBaseMode).toBe(expectedTechBaseMode);
      expect(reopened.chassisTechBase).toBe(expectedChassisTechBase);

      const reopenedMass = computeAerospaceEditorMass(reopened);
      expect(reopenedMass.available).toBe(true);
      if (!reopenedMass.available) return;
      expect(reopenedMass.terms).toEqual(expectedTerms);
      expect(reopenedMass.exact).toBe(expectedTotalWeight);
      expect(reopenedMass.used).toBe(expectedTotalWeight);
      expect(computeAerospaceBVFromState(reopened).final).toBe(expectedBV);

      const exported = exportAerospaceUnit(reopened);
      expect(exported.success).toBe(true);
      expect(exported.content).toContain('<armor_type>\n3\n</armor_type>');
      expect(exported.content).toContain(
        `<armor_tech>\n${expectedBlkArmorTech}\n</armor_tech>`,
      );
    },
  );

  it.each([
    {
      label: 'pure Clan + REACTIVE (no invented componentTechBases)',
      baseFile: 'Cheetah IIC.json',
      armorTag: 'REACTIVE',
      componentTechBases: undefined,
      expectedArmorType: ArmorTypeEnum.REACTIVE_CLAN,
      expectedSavedArmorTag: 'REACTIVE_CLAN',
      expectedSavedComponentTechBases: undefined,
      expectedBV: 1339,
      expectedArmorWeight: 5,
    },
    {
      label: 'pure IS + REACTIVE (no invented componentTechBases)',
      baseFile: 'Cutlass CUT-01D.json',
      armorTag: 'REACTIVE',
      componentTechBases: undefined,
      expectedArmorType: ArmorTypeEnum.REACTIVE,
      expectedSavedArmorTag: 'REACTIVE',
      expectedSavedComponentTechBases: undefined,
      expectedBV: 2680,
      expectedArmorWeight: 16,
    },
    {
      label: 'Mixed IS chassis + Clan REACTIVE',
      baseFile: 'Seydlitz C.json',
      armorTag: 'REACTIVE',
      componentTechBases: {
        chassis: 'INNER_SPHERE' as const,
        armor: 'CLAN' as const,
      },
      expectedArmorType: ArmorTypeEnum.REACTIVE_CLAN,
      expectedSavedArmorTag: 'REACTIVE_CLAN',
      expectedSavedComponentTechBases: {
        chassis: 'INNER_SPHERE',
        armor: 'CLAN',
      },
      expectedBV: 1690,
      expectedArmorWeight: 3.5,
    },
    {
      label: 'Mixed Clan chassis + IS REFLECTIVE',
      baseFile: 'Kublai E.json',
      armorTag: 'REFLECTIVE',
      componentTechBases: {
        chassis: 'CLAN' as const,
        armor: 'INNER_SPHERE' as const,
      },
      expectedArmorType: ArmorTypeEnum.REFLECTIVE,
      expectedSavedArmorTag: 'REFLECTIVE',
      expectedSavedComponentTechBases: {
        chassis: 'CLAN',
        armor: 'INNER_SPHERE',
      },
      expectedBV: 2181,
      expectedArmorWeight: 11.5,
    },
    {
      label: 'Mixed Clan chassis + IS REACTIVE',
      baseFile: 'Kublai E.json',
      armorTag: 'REACTIVE',
      componentTechBases: {
        chassis: 'CLAN' as const,
        armor: 'INNER_SPHERE' as const,
      },
      expectedArmorType: ArmorTypeEnum.REACTIVE,
      expectedSavedArmorTag: 'REACTIVE',
      expectedSavedComponentTechBases: {
        chassis: 'CLAN',
        armor: 'INNER_SPHERE',
      },
      expectedBV: 2181,
      expectedArmorWeight: 11.5,
    },
  ])(
    'round-trips $label with exact armor side, BV, and weight',
    ({
      baseFile,
      armorTag,
      componentTechBases,
      expectedArmorType,
      expectedSavedArmorTag,
      expectedSavedComponentTechBases,
      expectedBV,
      expectedArmorWeight,
    }) => {
      const base = loadCatalogAerospaceDefinition(baseFile);
      const variant: AerospaceDefinition = {
        ...base,
        armor: {
          ...base.armor!,
          type: armorTag as NonNullable<AerospaceDefinition['armor']>['type'],
        },
        ...(componentTechBases !== undefined ? { componentTechBases } : {}),
      };
      const mapped = mapAerospaceDefinitionToState(variant);
      expect(mapped.armorType).toBe(expectedArmorType);
      expect(computeAerospaceBVFromState(mapped).final).toBe(expectedBV);

      const { saved, reopened } = saveAndReopenAerospace(
        mapped,
        `custom-${base.id}-${armorTag.toLowerCase()}`,
      );
      expect(saved.armor?.type).toBe(expectedSavedArmorTag);
      expect(saved.componentTechBases).toEqual(expectedSavedComponentTechBases);
      expect(computeSavedContractBV(saved)).toBe(expectedBV);
      expect(reopened.armorType).toBe(expectedArmorType);
      expect(computeAerospaceBVFromState(reopened).final).toBe(expectedBV);

      const reopenedMass = computeAerospaceEditorMass(reopened);
      expect(reopenedMass.available).toBe(true);
      if (!reopenedMass.available) return;
      expect(reopenedMass.terms.getWeightArmor).toBe(expectedArmorWeight);
    },
  );

  it('preserves Mixed IS and Clan Ferro-Aluminum fighters across map -> save -> reopen', () => {
    const sabreDef = loadCatalogAerospaceDefinition('Sabre SB-27b-EC.json');
    const sabreMapped = mapAerospaceDefinitionToState(sabreDef);
    expect(sabreMapped.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);
    expect(computeAerospaceBVFromState(sabreMapped).final).toBe(987);
    const sabreRoundTrip = saveAndReopenAerospace(
      sabreMapped,
      'custom-sabre-ff',
    );
    expect(sabreRoundTrip.saved.armor?.type).toBe('FERRO_FIBROUS');
    expect(sabreRoundTrip.saved.componentTechBases).toEqual({
      chassis: 'INNER_SPHERE',
      armor: 'INNER_SPHERE',
    });
    expect(sabreRoundTrip.reopened.armorType).toBe(
      ArmorTypeEnum.FERRO_FIBROUS_IS,
    );
    expect(computeSavedContractBV(sabreRoundTrip.saved)).toBe(987);
    const sabreMass = computeAerospaceEditorMass(sabreRoundTrip.reopened);
    expect(sabreMass.available).toBe(true);
    if (sabreMass.available) {
      expect(sabreMass.terms.getWeightArmor).toBe(6);
      expect(sabreMass.exact).toBe(25);
    }

    const tomahawkDef = loadCatalogAerospaceDefinition(
      'Tomahawk THK-63-EC.json',
    );
    const tomahawkMapped = mapAerospaceDefinitionToState(tomahawkDef);
    expect(tomahawkMapped.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_CLAN);
    expect(computeAerospaceBVFromState(tomahawkMapped).final).toBe(1038);
    const tomahawkRoundTrip = saveAndReopenAerospace(
      tomahawkMapped,
      'custom-tomahawk-ff',
    );
    expect(tomahawkRoundTrip.saved.armor?.type).toBe('FERRO_FIBROUS_CLAN');
    expect(tomahawkRoundTrip.saved.componentTechBases).toEqual({
      chassis: 'CLAN',
      armor: 'CLAN',
    });
    expect(tomahawkRoundTrip.reopened.armorType).toBe(
      ArmorTypeEnum.FERRO_FIBROUS_CLAN,
    );
    expect(computeSavedContractBV(tomahawkRoundTrip.saved)).toBe(1038);
    const tomahawkMass = computeAerospaceEditorMass(tomahawkRoundTrip.reopened);
    expect(tomahawkMass.available).toBe(true);
    if (tomahawkMass.available) {
      expect(tomahawkMass.terms.getWeightArmor).toBe(9.5);
    }
  });

  it('never invents componentTechBases.armor for side-neutral armors, Patchwork, or FWS BAR while preserving FWS flag/price/fuel', () => {
    // Mixed Standard armor -> chassis only, no armor side invented.
    const corax = mapAerospaceDefinitionToState(
      loadCatalogAerospaceDefinition('Corax CRX-OR.json'),
    );
    const coraxRt = saveAndReopenAerospace(corax, 'custom-corax-std');
    expect(coraxRt.saved.componentTechBases).toEqual({
      chassis: 'INNER_SPHERE',
    });
    expect(coraxRt.reopened.armorType).toBe(ArmorTypeEnum.STANDARD);
    expect(computeAerospaceBVFromState(coraxRt.reopened).final).toBe(1649);
    const coraxMass = computeAerospaceEditorMass(coraxRt.reopened);
    expect(coraxMass.available).toBe(true);
    if (coraxMass.available) {
      expect(coraxMass.terms.getWeightArmor).toBe(8.5);
    }

    // Mixed Ferro-Lamellor (Clan-only material, not an IS/Clan pair) -> no armor side invented.
    const lightning = mapAerospaceDefinitionToState(
      loadCatalogAerospaceDefinition('Lightning LTN-G16-P (Branson).json'),
    );
    const lightningRt = saveAndReopenAerospace(
      lightning,
      'custom-lightning-fl',
    );
    expect(lightningRt.saved.armor?.type).toBe('FERRO_LAMELLOR');
    expect(lightningRt.saved.componentTechBases).toEqual({
      chassis: 'INNER_SPHERE',
    });
    expect(lightningRt.reopened.armorType).toBe(ArmorTypeEnum.FERRO_LAMELLOR);
    expect(computeAerospaceBVFromState(lightningRt.reopened).final).toBe(1126);
    const lightningMass = computeAerospaceEditorMass(lightningRt.reopened);
    expect(lightningMass.available).toBe(true);
    if (lightningMass.available) {
      expect(lightningMass.terms.getWeightArmor).toBe(10.5);
    }

    // Mixed Patchwork fighter -> preserves PATCHWORK + typeByArc, no armor side invented.
    const nanook = mapAerospaceDefinitionToState(
      loadCatalogAerospaceDefinition("Sangihe Shrike-Thrush 'Nanook'.json"),
    );
    const nanookRt = saveAndReopenAerospace(nanook, 'custom-nanook-pw');
    expect(nanookRt.saved.armor?.type).toBe('PATCHWORK');
    expect(nanookRt.saved.armor?.typeByArc).toEqual(nanook.armorTypeByArc);
    expect(nanookRt.saved.componentTechBases).toEqual({
      chassis: 'INNER_SPHERE',
    });
    expect(nanookRt.reopened.armorTypeByArc).toEqual(nanook.armorTypeByArc);
    const nanookMass = computeAerospaceEditorMass(nanookRt.reopened);
    expect(nanookMass.available).toBe(true);
    if (nanookMass.available) {
      expect(nanookMass.exact).toBe(24.5);
    }

    // Mixed Fixed-Wing Support BAR (hydrated in-memory only) -> preserves FWS flag, BAR price, fuel, no armor side invented.
    const zugvogelBase = loadCatalogAerospaceDefinition(
      'Zugvogel Omni Support Aircraft F.json',
    );
    const zugvogelHydrated: AerospaceDefinition = {
      ...zugvogelBase,
      structuralTechRating: 3,
      engineTechRating: 3,
      armorTechRating: 3,
      baseChassisFireConWeight: 0,
    };
    const zugvogel = mapAerospaceDefinitionToState(zugvogelHydrated);
    expect(zugvogel.isFixedWingSupport).toBe(true);
    expect(zugvogel.usesBarArmor).toBe(true);
    expect(zugvogel.fuelPoints).toBe(zugvogelBase.fuel);
    const zugvogelRt = saveAndReopenAerospace(zugvogel, 'custom-zugvogel-fws');
    expect(zugvogelRt.saved.subType).toBe('FixedWingSupport');
    expect(zugvogelRt.saved.armor?.type).toBe('BAR');
    expect(zugvogelRt.saved.componentTechBases).toEqual({
      chassis: 'INNER_SPHERE',
    });
    expect(zugvogelRt.reopened.isFixedWingSupport).toBe(true);
    expect(zugvogelRt.reopened.usesBarArmor).toBe(true);
    expect(zugvogelRt.reopened.barRating).toBe(zugvogel.barRating);
    expect(zugvogelRt.reopened.fuelPoints).toBe(zugvogel.fuelPoints);
    expect(zugvogelRt.reopened.armorTonnage).toBe(zugvogel.armorTonnage);
  });

  it('preserves explicit REFLECTIVE_CLAN/REACTIVE_CLAN tags without componentTechBases and keeps editor armor edits intact', () => {
    const seydlitz = mapAerospaceDefinitionToState(
      loadCatalogAerospaceDefinition('Seydlitz C.json'),
    );
    const { saved } = saveAndReopenAerospace(
      seydlitz,
      'custom-seydlitz-legacy',
    );
    const withoutArmorComponentSide: AerospaceDefinition = {
      ...saved,
      componentTechBases: { chassis: 'INNER_SPHERE' },
    };
    expect(
      mapAerospaceDefinitionToState(withoutArmorComponentSide).armorType,
    ).toBe(ArmorTypeEnum.REFLECTIVE_CLAN);

    // Editor behavior: switching a Clan Reflective fighter to IS Ferro-Fibrous updates side cleanly.
    const store = createAerospaceStore(seydlitz);
    store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
    const editedRt = saveAndReopenAerospace(
      store.getState(),
      'custom-seydlitz-edited-ff-is',
    );
    expect(editedRt.saved.armor?.type).toBe('FERRO_FIBROUS');
    expect(editedRt.saved.componentTechBases).toEqual({
      chassis: 'INNER_SPHERE',
      armor: 'INNER_SPHERE',
    });
    expect(editedRt.reopened.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);
  });
});
