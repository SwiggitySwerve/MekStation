/**
 * Portable vehicle contract fidelity across library save and reopen — both
 * normal (`vehicleEditor` intact) and raw contract consumers (`vehicleEditor`
 * stripped).
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json`
 * `goalPins.megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587` and `mm-data`
 * `50f7efef0c9f775b0258f8283525ed4f906e1985`):
 * - `megamek/src/megamek/common/equipment/MiscType.java:4709-4716` (IS CASE 0.5 t)
 * - `megamek/src/megamek/common/equipment/MiscType.java:4774-4782` (Clan CASE 0.0 t)
 * - `megamek/src/megamek/common/loaders/BLKFile.java:274-300,361-386`
 *   (`:SIZE:`, `:SHOTS<n>#`, `:OMNI`, `(PT)`, `(ST)`, `(R)`)
 * - `megamek/src/megamek/common/loaders/BLKFile.java:911-916` (`clan_engine` emission)
 * - `megamek/src/megamek/common/loaders/BLKTankFile.java:143-151,169-173`
 *   (`clan_engine` fallback and `internal_type`)
 * - `megamek/src/megamek/common/equipment/Engine.java:904-938,1016-1101,1332-1334`
 *   (Clan XL / Clan XXL `TechBase.CLAN` vs Fusion/ICE/Fuel Cell `TechBase.ALL`)
 * - `megamek/src/megamek/common/equipment/EquipmentType.java:139,141,144`
 *   (`T_STRUCTURE_STANDARD = 0`, `T_STRUCTURE_ENDO_STEEL = 2`, `T_STRUCTURE_COMPOSITE = 5`)
 * - `megamek/src/megamek/common/units/Tank.java:2617-2642` (Clan XXL 2 slots vs IS XXL 4 slots)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import {
  calculateWeightBreakdown,
  validateStatusBarState,
} from '@/components/customizer/vehicle/VehicleStatusBar';
import { adaptVehicleConstruction } from '@/engine/adapters/CompendiumAdapter.vehicle';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { projectCustomCombatSnapshot } from '@/types/contracts/CustomCombatSnapshot';
import { EquipmentCategory } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import { getEditorLibraryFingerprint } from '@/unit-editor/unitSaveStateAdapters';
import { createVehicleMountedEquipment } from '@/unit-editor/vehicleState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { VehicleStructureType } from '@/utils/construction/vehicle/structure';
import { computeVehicleBVFromState } from '@/utils/construction/vehicle/vehicleBVAdapter';
import {
  getEditorSaveEra,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

type RawDoc = Record<string, unknown> & {
  id: string;
  equipment?: Array<Record<string, unknown>>;
  vehicleEditor?: Record<string, unknown>;
};

function loadCatalogVehicle(fileName: string): RawDoc {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', fileName),
      'utf8',
    ),
  ) as RawDoc;
}

function saveVehicle(
  state: VehicleState,
  overrides?: Partial<{
    id: string;
    chassis: string;
    variant: string;
    era: Era;
  }>,
): RawDoc {
  return JSON.parse(
    JSON.stringify(
      serializeCustomVehicleState(state, {
        id:
          overrides?.id ??
          `custom-${state.chassis.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        chassis: overrides?.chassis ?? state.chassis,
        variant: overrides?.variant ?? state.model,
        era: overrides?.era ?? getEditorSaveEra(state),
      }),
    ),
  ) as RawDoc;
}

function stripVehicleEditor(saved: RawDoc): RawDoc {
  const { vehicleEditor: _stripped, ...portable } = saved;
  return portable as RawDoc;
}

function assertPortableParity(raw: RawDoc, expectedExact?: number) {
  const original = mapToVehicleState(raw);
  const wOrig = calculateWeightBreakdown(original, true);
  const vOrig = validateStatusBarState(original, wOrig);
  const bvOrigState = computeVehicleBVFromState(original).final;
  const bvOrigContract = calculateUnitBV(raw);

  expect(bvOrigState).toBe(bvOrigContract);
  if (expectedExact !== undefined) {
    expect(wOrig.exact).toBeCloseTo(expectedExact, 9);
  }

  const saved = saveVehicle(original, { id: `custom-${raw.id}` });
  const savedContract = UnitContract.parse(saved);
  const stripped = stripVehicleEditor(saved);
  const strippedContract = UnitContract.parse(stripped);

  const withEditor = mapToVehicleState(saved);
  const withoutEditor = mapToVehicleState(stripped);

  const wWith = calculateWeightBreakdown(withEditor, true);
  const wWithout = calculateWeightBreakdown(withoutEditor, true);
  const vWith = validateStatusBarState(withEditor, wWith);
  const vWithout = validateStatusBarState(withoutEditor, wWithout);

  // Mass parity on both normal and stripped reopen.
  expect(wWith.exact).toBeCloseTo(wOrig.exact!, 9);
  expect(wWithout.exact).toBeCloseTo(wOrig.exact!, 9);
  expect(wWith.equipment).toBeCloseTo(wOrig.equipment!, 9);
  expect(wWithout.equipment).toBeCloseTo(wOrig.equipment!, 9);
  expect(wWith.turret).toBeCloseTo(wOrig.turret!, 9);
  expect(wWithout.turret).toBeCloseTo(wOrig.turret!, 9);
  expect(wWith.isComplete).toBe(wOrig.isComplete);
  expect(wWithout.isComplete).toBe(wOrig.isComplete);

  // Validation parity on both normal and stripped reopen.
  expect(vWith.isValid).toBe(vOrig.isValid);
  expect(vWithout.isValid).toBe(vOrig.isValid);
  expect(vWith.errors).toEqual(vOrig.errors);
  expect(vWithout.errors).toEqual(vOrig.errors);

  // BV parity across live state, contract BV, and combat adapter for both normal and stripped.
  expect(computeVehicleBVFromState(withEditor).final).toBe(bvOrigState);
  expect(computeVehicleBVFromState(withoutEditor).final).toBe(bvOrigState);
  expect(calculateUnitBV(saved)).toBe(bvOrigContract);
  expect(calculateUnitBV(stripped)).toBe(bvOrigContract);
  expect(adaptVehicleConstruction(savedContract, {}).bv).toBe(bvOrigContract);
  expect(adaptVehicleConstruction(strippedContract, {}).bv).toBe(
    bvOrigContract,
  );

  // Canonical equipment IDs remain unchanged on normal reopen and agree on stripped reopen.
  expect(withEditor.equipment.map((m) => m.equipmentId)).toEqual(
    original.equipment.map((m) => m.equipmentId),
  );
  expect(withoutEditor.equipment.map((m) => m.equipmentId)).toEqual(
    original.equipment.map((m) => m.equipmentId),
  );

  // Second save is fingerprint-identical across normal and stripped reopen.
  expect(
    getEditorLibraryFingerprint({ store: 'vehicle', state: withEditor }),
  ).toBe(getEditorLibraryFingerprint({ store: 'vehicle', state: original }));
  expect(
    getEditorLibraryFingerprint({ store: 'vehicle', state: withoutEditor }),
  ).toBe(getEditorLibraryFingerprint({ store: 'vehicle', state: original }));

  return { original, saved, stripped, withEditor, withoutEditor };
}

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

describe('portable vehicle contract parity (with and without vehicleEditor)', () => {
  it('preserves Clan CASE Omni (0 t) and non-XL Clan Fusion clanEngine=false on Badger (C) A', () => {
    // Badger (C) Tracked Transport A.blk:68-70 has explicit <clan_engine>false</clan_engine>
    // (Engine.java:1028-1037,1332-1334: Fusion is TechBase.ALL, isClan() === false)
    // and CLCASE:OMNI (MiscType.java:4774-4782: 0.0 t).
    const badger = loadCatalogVehicle('Badger (C) Tracked Transport A.json');
    const { saved, stripped, withoutEditor } = assertPortableParity(badger, 30);

    expect(saved.clanEngine).toBe(false);
    expect(stripped.equipment?.[10]?.id).toBe('clcase:omni');
    expect(stripped.equipment?.[10]?.isOmniPodMounted).toBe(true);
    expect(withoutEditor.equipment[10]).toMatchObject({
      equipmentId: 'case',
      isOmniPodMounted: true,
      sourceIdentity: { sourceId: 'clcase:omni', resolvedId: 'case' },
    });
    expect(projectCustomCombatSnapshot(saved)).not.toBeNull();
  });

  it('preserves non-XL Clan XXL engine tech (clanEngine=true) and armored motive BV on Enyo Strike Tank XR', () => {
    // Engine.java:913-938,1052-1058,1332-1334: Clan XXL has CLAN_XXL_TA (isClan() === true,
    // intro 3030 vs IS XXL 3055); Tank.java:2617-2642: Clan XXL uses 2 item slots vs IS XXL 4.
    const enyo = loadCatalogVehicle('Enyo Strike Tank XR.json');
    const { saved, stripped } = assertPortableParity(enyo, 55);

    expect(saved.clanEngine).toBe(true);
    expect(stripped.equipment?.map((e) => e.id)).toContain(
      'clarmoredmotivesystem',
    );

    // Prove Clan XXL intro year (3030 vs IS 3055) holds in editor validation on a 3040 design.
    const earlyEnyo = mapToVehicleState({ ...enyo, year: 3040 });
    const earlyW = calculateWeightBreakdown(earlyEnyo, true);
    const earlyV = validateStatusBarState(earlyEnyo, earlyW);
    expect(earlyV.errors.some((e) => /XXL.*3055/i.test(e.message))).toBe(false);
  });

  it.each([
    [':shots5#', ':SHOTS5#'],
    [':5', ':5'],
  ] as const)(
    'preserves partial ammo shot count qualifier %s on top-level equipment across stripped reopen',
    (idSuffix, nameSuffix) => {
      // BLKFile.java:279-287,361-365: partial ammo bin retains shot count and full bin weight.
      const puma = loadCatalogVehicle('Puma Assault Tank PAT-001.json');
      const ammoIdx = (puma.equipment ?? []).findIndex((e) =>
        String(e.id).includes('ammo'),
      );
      expect(ammoIdx).toBeGreaterThanOrEqual(0);
      const partialDoc: RawDoc = {
        ...puma,
        equipment: (puma.equipment ?? []).map((e, i) =>
          i === ammoIdx
            ? {
                ...e,
                id: `${String(e.id)}${idSuffix}`,
                name: `${String(e.name)}${nameSuffix}`,
              }
            : e,
        ),
      };
      const expectedId = String(partialDoc.equipment![ammoIdx].id);
      const { saved, stripped, withoutEditor } = assertPortableParity(
        partialDoc,
        95,
      );

      expect(saved.equipment?.[ammoIdx]?.id).toBe(expectedId);
      expect(stripped.equipment?.[ammoIdx]?.id).toBe(expectedId);
      expect(withoutEditor.equipment[ammoIdx].sourceIdentity?.sourceId).toBe(
        expectedId,
      );
    },
  );

  it('preserves colliding ammo bins (MRM 40 / Clan Streak SRM 6) without turning bins into weapons on stripped reopen', () => {
    const ajax = loadCatalogVehicle('Ajax Assault Tank C.json');
    const { stripped, withoutEditor } = assertPortableParity(ajax, 92.5);
    expect(stripped.equipment?.[11]?.id).toBe('is-mrm-40-ammo:omni');
    expect(
      withoutEditor.equipment.filter(
        (m) => m.equipmentId === 'mrm-40' && m.isAmmo === true,
      ),
    ).toHaveLength(2);

    const asshur = loadCatalogVehicle('Asshur Artillery Spotter.json');
    assertPortableParity(asshur, 20);
  });

  it('preserves :SIZE:n clip amounts, pintle (PT), and sponson (ST) qualifiers on stripped reopen', () => {
    // Rock Rover Half-Track RRV has InfantryAssaultRifle(PT):SIZE:10.0 on RIGHT & LEFT.
    const rockRover = loadCatalogVehicle('Rock Rover Half-Track RRV.json');
    const { stripped: rrStripped, withoutEditor: rrReopened } =
      assertPortableParity(rockRover);
    const rrPintles = rrReopened.equipment.filter(
      (m) => m.isPintleTurretMounted,
    );
    expect(rrPintles).toHaveLength(2);
    expect(
      rrStripped.equipment?.filter((e) => String(e.id).includes(':size:10.0')),
    ).toHaveLength(2);
    expect(
      rrStripped.equipment?.filter((e) => /\(PT\)/i.test(String(e.name))),
    ).toHaveLength(2);

    // Ballista Artillery Trailer has 4x Light Machine Gun(ST).
    const ballista = loadCatalogVehicle('Ballista Artillery Trailer.json');
    const { stripped: balStripped, withoutEditor: balReopened } =
      assertPortableParity(ballista);
    expect(
      balReopened.equipment.filter((m) => m.isSponsonMounted),
    ).toHaveLength(4);
    expect(
      balStripped.equipment?.filter((e) => /\(ST\)/i.test(String(e.name))),
    ).toHaveLength(4);
  });

  it('preserves BV-sensitive native identities (CLArmoredMotiveSystem, ISMGA) and Mixed-Tech armor side on stripped reopen', () => {
    assertPortableParity(
      loadCatalogVehicle('Aesir Medium AA Vehicle (HAG).json'),
    );
    assertPortableParity(
      loadCatalogVehicle('Magi Infantry Support Vehicle (UCSV).json'),
    );
    assertPortableParity(
      loadCatalogVehicle('Chalchiuhtotolin Support Tank (Bombast Laser).json'),
    );
    const tokugawa = loadCatalogVehicle('Tokugawa Heavy Tank Yumi.json');
    const { saved } = assertPortableParity(tokugawa);
    // Mixed IS-chassis XXL keeps clanEngine=false (matches stock).
    expect(saved.clanEngine).toBe(false);
  });

  it('keeps historical legacy saved documents (canonical id + vehicleEditor.sourceIdentity) reopening intact', () => {
    const badger = loadCatalogVehicle('Badger (C) Tracked Transport A.json');
    const original = mapToVehicleState(badger);
    const saved = saveVehicle(original, { id: 'custom-legacy-badger' });

    // Simulate a historical saved document written before top-level source ID preservation.
    const legacySaved: RawDoc = {
      ...saved,
      equipment: saved.equipment!.map((eq, i) =>
        i === 10 ? { ...eq, id: 'case', name: 'CASE' } : eq,
      ),
    };
    const reopened = mapToVehicleState(legacySaved);
    expect(reopened.equipment[10]).toMatchObject({
      equipmentId: 'case',
      sourceIdentity: { sourceId: 'clcase:omni', resolvedId: 'case' },
    });
    expect(calculateWeightBreakdown(reopened, true).exact).toBe(30);
    expect(computeVehicleBVFromState(reopened).final).toBe(
      computeVehicleBVFromState(original).final,
    );
  });
});

describe('legitimate editor edits survive both normal and stripped vehicleEditor reopen', () => {
  it('expires sourceIdentity when replacing Clan CASE with another item (no stale clcase leak)', () => {
    const badger = mapToVehicleState(
      loadCatalogVehicle('Badger (C) Tracked Transport A.json'),
    );
    const medLaser = getEquipmentLookupService().getById('medium-laser')!;
    const edited: VehicleState = {
      ...badger,
      equipment: badger.equipment.map((m, i) =>
        i === 10 ? { ...m, equipmentId: medLaser.id, name: medLaser.name } : m,
      ),
    };
    const saved = saveVehicle(edited, { id: 'custom-badger-replaced-case' });
    expect(saved.equipment?.[10]?.id).toBe('medium-laser');

    const stripped = stripVehicleEditor(saved);
    const withEd = mapToVehicleState(saved);
    const withoutEd = mapToVehicleState(stripped);
    expect(withEd.equipment[10].equipmentId).toBe('medium-laser');
    expect(withoutEd.equipment[10].equipmentId).toBe('medium-laser');
    expect(withoutEd.equipment[10].sourceIdentity).toBeUndefined();
    expect(calculateWeightBreakdown(withEd, true).exact).toBe(31);
    expect(calculateWeightBreakdown(withoutEd, true).exact).toBe(31);
    expect(calculateUnitBV(stripped)).toBe(
      computeVehicleBVFromState(edited).final,
    );
  });

  it('strips :omni when isOmniPodMounted is toggled off on clcase:omni while keeping 0 t Clan CASE', () => {
    const badger = mapToVehicleState(
      loadCatalogVehicle('Badger (C) Tracked Transport A.json'),
    );
    const edited: VehicleState = {
      ...badger,
      equipment: badger.equipment.map((m, i) =>
        i === 10 ? { ...m, isOmniPodMounted: false } : m,
      ),
    };
    const saved = saveVehicle(edited, { id: 'custom-badger-fixed-case' });
    expect(saved.equipment?.[10]?.id).toBe('clcase');
    expect(saved.equipment?.[10]?.isOmniPodMounted).toBe(false);

    const stripped = stripVehicleEditor(saved);
    const withoutEd = mapToVehicleState(stripped);
    expect(withoutEd.equipment[10]).toMatchObject({
      equipmentId: 'case',
      isOmniPodMounted: false,
      sourceIdentity: { sourceId: 'clcase', resolvedId: 'case' },
    });
    expect(calculateWeightBreakdown(withoutEd, true).exact).toBe(30);
  });

  it('preserves editor-added colliding ammo (mrm-40 isAmmo=true) and sponson/pintle mounts on stripped reopen', () => {
    const scorpion = mapToVehicleState(
      loadCatalogVehicle('Scorpion Light Tank.json'),
    );
    const mrm40Ammo = getEquipmentLookupService()
      .getAllEquipment()
      .find(
        (e) => e.id === 'mrm-40' && e.category === EquipmentCategory.AMMUNITION,
      )!;
    const mg = getEquipmentLookupService().getById('machine-gun')!;

    const addedAmmo = createVehicleMountedEquipment(
      mrm40Ammo,
      'edited-mrm-ammo',
      VehicleLocation.BODY,
      false,
    );
    const addedSponson = {
      ...createVehicleMountedEquipment(
        mg,
        'edited-sponson-mg',
        VehicleLocation.RIGHT,
        false,
      ),
      isSponsonMounted: true,
    };

    const edited: VehicleState = {
      ...scorpion,
      equipment: [...scorpion.equipment, addedAmmo, addedSponson],
    };
    const expectedExact = calculateWeightBreakdown(edited, true).exact!;
    const expectedBV = computeVehicleBVFromState(edited).final;

    const saved = saveVehicle(edited, { id: 'custom-scorpion-edits' });
    expect(saved.equipment?.[saved.equipment.length - 2]?.isAmmo).toBe(true);
    expect(saved.equipment?.[saved.equipment.length - 1]?.name).toMatch(
      /\(ST\)$/,
    );

    const stripped = stripVehicleEditor(saved);
    const withoutEd = mapToVehicleState(stripped);
    expect(withoutEd.equipment[withoutEd.equipment.length - 2]).toMatchObject({
      equipmentId: 'mrm-40',
      isAmmo: true,
    });
    expect(withoutEd.equipment[withoutEd.equipment.length - 1]).toMatchObject({
      equipmentId: 'machine-gun',
      isSponsonMounted: true,
    });
    expect(calculateWeightBreakdown(withoutEd, true).exact).toBeCloseTo(
      expectedExact,
      9,
    );
    expect(computeVehicleBVFromState(withoutEd).final).toBe(expectedBV);
  });

  it('preserves explicit isRearMounted=false edit, structureType edit, engine swap, and Save-As identity on stripped reopen', () => {
    const base = mapToVehicleState(
      loadCatalogVehicle('Badger (C) Tracked Transport A.json'),
    );
    const store = createVehicleStore(base);
    store.getState().setEngineType(EngineType.XL_IS);
    store.getState().setStructureType(VehicleStructureType.COMPOSITE);

    const edited: VehicleState = {
      ...store.getState(),
      equipment: store
        .getState()
        .equipment.map((m, i) =>
          i === 0 ? { ...m, isRearMounted: false } : m,
        ),
    };
    const expectedExact = calculateWeightBreakdown(edited, true).exact!;
    const expectedBV = computeVehicleBVFromState(edited).final;

    const saved = saveVehicle(edited, {
      id: 'custom-badger-save-as',
      chassis: 'Badger Custom',
      variant: 'A-Mod',
      era: Era.DARK_AGE,
    });
    expect(saved.clanEngine).toBe(false);
    expect(saved.internalType).toBe(5);

    const stripped = stripVehicleEditor(saved);
    const withoutEd = mapToVehicleState(stripped);
    expect(withoutEd.chassis).toBe('Badger Custom');
    expect(withoutEd.model).toBe('A-Mod');
    expect(withoutEd.engineType).toBe(EngineType.XL_IS);
    expect(withoutEd.structureType).toBe(VehicleStructureType.COMPOSITE);
    expect(withoutEd.equipment[0].isRearMounted).toBe(false);
    expect(calculateWeightBreakdown(withoutEd, true).exact).toBeCloseTo(
      expectedExact,
      9,
    );
    expect(computeVehicleBVFromState(withoutEd).final).toBe(expectedBV);
    expect(calculateUnitBV(stripped)).toBe(expectedBV);
  });
});
