import fs from 'fs';
import path from 'path';

import { createInfantryStore } from '@/stores/useInfantryStore';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromState,
} from '@/utils/construction/infantry/carryingWeight';
import {
  buildFieldGun,
  FIELD_GUN_CATALOG,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import { infantryEditedEquipment } from '@/utils/construction/infantry/infantrySourceMounts';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

const INFANTRY_DIR = 'public/data/units/infantry';

function loadCatalogDoc(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(INFANTRY_DIR, filename), 'utf8')),
  );
}

function openFromContract(doc: IUnitContract): InfantryState {
  const mapped = mapInfantryDefinition(doc);
  return { ...createDefaultInfantryState(mapped), ...mapped };
}

function saveFull(state: InfantryState): IUnitContract {
  return UnitContract.parse(
    JSON.parse(
      JSON.stringify(
        serializeCustomSmallUnitState(state, {
          id: `custom-${state.id}`,
          chassis: state.chassis,
          variant: state.model,
          era: getEditorSaveEra(state) ?? Era.LATE_SUCCESSION_WARS,
        }),
      ),
    ),
  );
}

function stripToPortable(saved: IUnitContract): IUnitContract {
  const raw = JSON.parse(JSON.stringify(saved)) as Record<string, unknown>;
  delete raw.smallUnitEditor;
  delete raw.sourceDefinition;
  delete raw.librarySource;
  return UnitContract.parse(raw);
}

describe('infantry fieldGuns identity mapping (pinned MegaMek 48fcb2f64)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  // Pinned MegaMek 48fcb2f64: BLKInfantryFile.java:229; ConvInfantry.java:2066-2068;
  // TestInfantry.java:276-299,361-363,657-658.
  it('maps 71st Mechanized ISThumper into editor fieldGuns and supports unedited & removed full/portable round-trips', () => {
    const doc = loadCatalogDoc(
      'mechanized-field-artillery-71st-mechanized.json',
    );
    const stockWeight = computeInfantryCarryingWeightFromContract(doc);
    expect(stockWeight.available).toBe(true);
    if (!stockWeight.available) return;
    expect(stockWeight.weightExact).toBeCloseTo(40, 9);
    const stockBV = calculateUnitBV(doc);

    // Opening into editor exposes the mounted ISThumper with exact row identity & crew (Math.max(2, ceil(15)) = 15).
    const opened = openFromContract(doc);
    expect(opened.fieldGuns).toHaveLength(1);
    expect(opened.fieldGuns[0]).toEqual(
      expect.objectContaining({
        weaponId: 'isthumper-registry',
        equipmentId: 'isthumper-registry',
        name: 'ISThumper',
        crewCount: 15,
        crew: 15,
        ammoRounds: 0,
        assignmentId: 'inf-mount-1',
        sourceRow: 1,
      }),
    );

    // Unedited full and detached portable round-trips preserve native facts, isRearMounted, mass, and BV.
    const uneditedFull = saveFull(opened);
    expect(uneditedFull.equipment).toEqual(doc.equipment);
    expect(uneditedFull.fieldGuns).toEqual(doc.fieldGuns);
    expect(calculateUnitBV(uneditedFull)).toBe(stockBV);
    expect(computeInfantryCarryingWeightFromContract(uneditedFull)).toEqual(
      stockWeight,
    );

    const uneditedPortable = stripToPortable(
      saveFull({ ...opened, librarySource: undefined }),
    );
    expect(uneditedPortable.equipment).toEqual(doc.equipment);
    expect(calculateUnitBV(uneditedPortable)).toBe(stockBV);
    expect(computeInfantryCarryingWeightFromContract(uneditedPortable)).toEqual(
      stockWeight,
    );
    const reopenedUnedited = openFromContract(uneditedPortable);
    expect(reopenedUnedited.fieldGuns).toEqual(opened.fieldGuns);
    expect(computeInfantryCarryingWeightFromState(reopenedUnedited)).toEqual(
      stockWeight,
    );
    expect(computeInfantryStateBV(reopenedUnedited).final).toBe(stockBV);

    // Removing the Thumper via the editor's removeFieldGun action prunes ISThumper + ISThumperAmmo,
    // drops mass 40 t -> 24 t, updates live BV, and preserves the unrelated trooper kit.
    const store = createInfantryStore(opened);
    const thumperId = store.getState().fieldGuns[0].equipmentId;
    store.getState().removeFieldGun(thumperId);

    const edited = store.getState();
    expect(edited.fieldGuns).toEqual([]);
    const editedWeight = computeInfantryCarryingWeightFromState(edited);
    expect(editedWeight.available).toBe(true);
    if (!editedWeight.available) return;
    expect(editedWeight.weightExact).toBeCloseTo(24, 9);
    expect(editedWeight.terms['fieldWeapon.0']).toBeUndefined();
    expect(editedWeight.terms['ammo.0']).toBeUndefined();
    const editedBV = edited.bvBreakdown!.final;
    expect(edited.bvBreakdown!.fieldGunBV).toBe(0);
    expect(editedBV).not.toBe(stockBV);

    // Full save + reopen preserves the deletion and unrelated Draconis Combine Infantry Kit.
    const removedFull = saveFull(edited);
    expect(removedFull.equipment).toEqual([doc.equipment![0]]);
    expect(removedFull.fieldGuns).toBeUndefined();
    expect(calculateUnitBV(removedFull)).toBe(editedBV);
    expect(computeInfantryCarryingWeightFromContract(removedFull)).toEqual(
      editedWeight,
    );

    const reopenedFull = openFromContract(removedFull);
    expect(reopenedFull.fieldGuns).toEqual([]);
    expect(computeInfantryCarryingWeightFromState(reopenedFull)).toEqual(
      editedWeight,
    );
    expect(computeInfantryStateBV(reopenedFull).final).toBe(editedBV);

    // Detached portable reopen agrees with full reopen on mass, BV, and equipment.
    const removedPortable = stripToPortable(removedFull);
    expect(removedPortable.equipment).toEqual([doc.equipment![0]]);
    expect(removedPortable.fieldGuns).toBeUndefined();
    expect(calculateUnitBV(removedPortable)).toBe(editedBV);
    expect(computeInfantryCarryingWeightFromContract(removedPortable)).toEqual(
      editedWeight,
    );

    const reopenedPortable = openFromContract(removedPortable);
    expect(reopenedPortable.fieldGuns).toEqual([]);
    expect(computeInfantryCarryingWeightFromState(reopenedPortable)).toEqual(
      editedWeight,
    );
    expect(computeInfantryStateBV(reopenedPortable).final).toBe(editedBV);
  });

  // Pinned MegaMek 48fcb2f64: TestInfantry.java:276-299,361-363,657-658.
  it('supports single-assignment and full removal on multi-gun Clan LB-X 10 field gun point without losing ammo prematurely', () => {
    const doc = loadCatalogDoc(
      'clan-field-gun-point-tracked-clbx10-advanced.json',
    );
    const stockWeight = computeInfantryCarryingWeightFromContract(doc);
    expect(stockWeight.available).toBe(true);
    if (!stockWeight.available) return;

    const opened = openFromContract(doc);
    expect(opened.fieldGuns).toHaveLength(2);
    expect(opened.fieldGuns.map((g) => g.weaponId)).toEqual([
      'clan-lb-10-x-ac',
      'clan-lb-10-x-ac',
    ]);
    expect(opened.fieldGuns.map((g) => g.crewCount)).toEqual([10, 10]);
    expect(opened.fieldGuns[0].assignmentId).not.toBe(
      opened.fieldGuns[1].assignmentId,
    );

    // Remove exactly ONE of the two CLLBXAC10 guns: -10 t, ammo bins stay because one gun still fires LBX-10.
    const store = createInfantryStore(opened);
    store
      .getState()
      .removeFieldGunAssignment(store.getState().fieldGuns[0].assignmentId!);
    expect(store.getState().fieldGuns).toHaveLength(1);
    const oneLeftWeight = computeInfantryCarryingWeightFromState(
      store.getState(),
    );
    expect(oneLeftWeight.available).toBe(true);
    if (!oneLeftWeight.available) return;
    expect(oneLeftWeight.weightExact).toBeCloseTo(
      stockWeight.weightExact - 10,
      9,
    );

    const oneLeftFull = saveFull(store.getState());
    const oneLeftPortable = stripToPortable(oneLeftFull);
    const oneLeftFG = (oneLeftPortable.equipment ?? []).filter(
      (m) => m.location === 'FIELD_GUNS',
    );
    expect(oneLeftFG.filter((m) => m.name === 'CLLBXAC10')).toHaveLength(1);
    expect(
      oneLeftFG.filter((m) => /ammo/i.test(m.name ?? m.id)).length,
    ).toBeGreaterThan(0);
    expect(calculateUnitBV(oneLeftPortable)).toBe(
      store.getState().bvBreakdown!.final,
    );
    expect(computeInfantryCarryingWeightFromContract(oneLeftPortable)).toEqual(
      oneLeftWeight,
    );
    expect(openFromContract(oneLeftPortable).fieldGuns).toHaveLength(1);

    // Remove the remaining CLLBXAC10: prunes orphaned ammo bins too.
    store
      .getState()
      .removeFieldGunAssignment(store.getState().fieldGuns[0].assignmentId!);
    expect(store.getState().fieldGuns).toEqual([]);
    const zeroLeftWeight = computeInfantryCarryingWeightFromState(
      store.getState(),
    );
    const zeroLeftPortable = stripToPortable(saveFull(store.getState()));
    expect(
      (zeroLeftPortable.equipment ?? []).filter(
        (m) => m.location === 'FIELD_GUNS',
      ),
    ).toEqual([]);
    expect(zeroLeftPortable.fieldGuns).toBeUndefined();
    expect(computeInfantryCarryingWeightFromContract(zeroLeftPortable)).toEqual(
      zeroLeftWeight,
    );
    expect(calculateUnitBV(zeroLeftPortable)).toBe(
      store.getState().bvBreakdown!.final,
    );
  });

  it('maps Clan Arrow IV, Thumper Cannon, AP Gauss (<2t floor -> crew 2), and ProtoMech AC/2 (3.5t -> crew 4) accurately', () => {
    const arrow = openFromContract(
      loadCatalogDoc('clan-field-artillery-arrow-iv.json'),
    );
    expect(arrow.fieldGuns).toHaveLength(1);
    expect(arrow.fieldGuns[0]).toEqual(
      expect.objectContaining({
        weaponId: 'clan-arrow-iv-launcher',
        name: 'CLArrowIV',
        crewCount: 12,
      }),
    );

    // clearFieldGuns removes CLArrowIV + CLArrowIVAmmo and persists through detached portable reopen.
    const arrowStore = createInfantryStore(arrow);
    arrowStore.getState().clearFieldGuns();
    const arrowClearedWeight = computeInfantryCarryingWeightFromState(
      arrowStore.getState(),
    );
    expect(
      arrowClearedWeight.available && arrowClearedWeight.weightExact,
    ).toBeCloseTo(25, 9);
    const arrowClearedPortable = stripToPortable(
      saveFull(arrowStore.getState()),
    );
    expect(
      (arrowClearedPortable.equipment ?? []).filter(
        (m) => m.location === 'FIELD_GUNS',
      ),
    ).toEqual([]);
    expect(calculateUnitBV(arrowClearedPortable)).toBe(
      arrowStore.getState().bvBreakdown!.final,
    );

    // Thumper Cannon: armor kit edit keeps Thumper Cannon intact in fieldGuns and portable save.
    const thumperCannon = openFromContract(
      loadCatalogDoc(
        'field-artillery-platoon-fwlm-motorized-thumper-cannon-3079+.json',
      ),
    );
    expect(thumperCannon.fieldGuns).toHaveLength(1);
    expect(thumperCannon.fieldGuns[0]).toEqual(
      expect.objectContaining({
        weaponId: 'thumper-cannon',
        name: 'ISThumperCannon',
        crewCount: 10,
      }),
    );
    const tcStore = createInfantryStore(thumperCannon);
    tcStore.getState().setArmorKit(InfantryArmorKit.NONE);
    expect(tcStore.getState().fieldGuns).toHaveLength(1);
    expect(
      openFromContract(stripToPortable(saveFull(tcStore.getState()))).fieldGuns,
    ).toHaveLength(1);

    // AP Gauss Rifle (0.5 t): TestInfantry.java:361-363 floors crew at 2.
    const apGauss = openFromContract(
      loadCatalogDoc('clan-field-gun-point-motorized-ap-gauss-advanced.json'),
    );
    expect(apGauss.fieldGuns).toHaveLength(10);
    expect(apGauss.fieldGuns[0]).toEqual(
      expect.objectContaining({
        weaponId: 'ap-gauss-rifle',
        name: 'CLAPGaussRifle',
        crewCount: 2,
      }),
    );

    // ProtoMech AC/2 (3.5 t): TestInfantry.java:361-363 ceils 3.5 -> crew 4.
    const pac2 = openFromContract(
      loadCatalogDoc('clan-field-gun-point-motorized-pac2-advanced.json'),
    );
    expect(pac2.fieldGuns).toHaveLength(6);
    expect(pac2.fieldGuns[0]).toEqual(
      expect.objectContaining({
        weaponId: 'protomechac2',
        name: 'CLProtoMechAC2',
        crewCount: 4,
      }),
    );
  });

  it('replaces a reassigned non-catalog field gun slot cleanly and preserves exact surviving spelling on duplicate non-catalog aliases', () => {
    const doc = loadCatalogDoc(
      'mechanized-field-artillery-71st-mechanized.json',
    );
    const opened = openFromContract(doc);
    const ac5 = findFieldGunById('ac5')!;

    // Reassigning the ISThumper slot to AC/5 removes ISThumper + orphaned ISThumperAmmo and appends bare AC/5.
    const reassigned: InfantryState = {
      ...opened,
      fieldGuns: [
        {
          ...buildFieldGun(ac5, 0),
          assignmentId: opened.fieldGuns[0].assignmentId,
          sourceRow: opened.fieldGuns[0].sourceRow,
        },
      ],
    };
    const reassignedPortable = stripToPortable(saveFull(reassigned));
    const fgRows = (reassignedPortable.equipment ?? []).filter(
      (m) => m.location === 'FIELD_GUNS',
    );
    expect(fgRows).toEqual([
      { id: 'ac-5', name: 'Autocannon/5', location: 'FIELD_GUNS' },
    ]);

    // Keeping row 1 (ISLBXAC10) while dropping row 0 (LB 10-X AC) preserves exact surviving spelling.
    const kept = infantryEditedEquipment(
      {
        mountedInstallations: [
          {
            id: 'inf-mount-0',
            equipmentId: 'lb-10-x-ac',
            name: 'LB 10-X AC',
            location: 'FIELD_GUNS',
            sourceRow: 0,
          },
          {
            id: 'inf-mount-1',
            equipmentId: 'islbxac10',
            name: 'ISLBXAC10',
            location: 'FIELD_GUNS',
            sourceRow: 1,
          },
        ],
      },
      [
        {
          weaponId: 'lb-10-x-ac',
          name: 'ISLBXAC10',
          assignmentId: 'inf-mount-1',
          sourceRow: 1,
        },
      ],
    );
    expect(kept).toEqual([
      { id: 'islbxac10', name: 'ISLBXAC10', location: 'FIELD_GUNS' },
    ]);

    // Untagged alias weaponId ('ISThumper') claims existing ISThumper without duplicating it.
    const claimedUntagged = infantryEditedEquipment(
      {
        equipment: [
          { id: 'isthumper', name: 'ISThumper', location: 'FIELD_GUNS' },
          {
            id: 'isthumperammo',
            name: 'ISThumperAmmo',
            location: 'FIELD_GUNS',
          },
        ],
      },
      [{ weaponId: 'ISThumper', name: 'ISThumper' }],
    );
    expect(claimedUntagged).toEqual([
      { id: 'isthumper', name: 'ISThumper', location: 'FIELD_GUNS' },
      { id: 'isthumperammo', name: 'ISThumperAmmo', location: 'FIELD_GUNS' },
    ]);
  });

  it('reattaches legacy untagged non-catalog field gun identities from librarySource and rejects duplicate/missing identities', () => {
    const doc = loadCatalogDoc(
      'mechanized-field-artillery-71st-mechanized.json',
    );
    const opened = openFromContract(doc);
    const fullSaved = saveFull(opened);

    // Simulate a legacy saved smallUnitEditor without mountedInstallations and with an untagged fieldGun entry.
    const legacyRaw = JSON.parse(JSON.stringify(fullSaved)) as Record<
      string,
      unknown
    >;
    const legacyEditor = legacyRaw.smallUnitEditor as Record<string, unknown>;
    delete legacyEditor.mountedInstallations;
    legacyEditor.fieldGuns = [
      {
        weaponId: 'isthumper',
        equipmentId: 'isthumper',
        name: 'ISThumper',
        crewCount: 15,
        crew: 15,
        ammoRounds: 0,
      },
    ];
    const reopenedLegacy = openFromContract(UnitContract.parse(legacyRaw));
    expect(reopenedLegacy.fieldGuns).toHaveLength(1);
    expect(reopenedLegacy.fieldGuns[0].assignmentId).toBe('inf-mount-1');
    expect(reopenedLegacy.fieldGuns[0].sourceRow).toBe(1);

    // Duplicate claim on a non-catalog mount still fails closed.
    expect(() =>
      infantryEditedEquipment(
        { mountedInstallations: opened.mountedInstallations },
        [opened.fieldGuns[0], opened.fieldGuns[0]],
      ),
    ).toThrow(/duplicate/i);
  });

  it('leaves default bare-row behavior, FIELD_GUN_CATALOG, unresolved rows, and ENGINEER enum intact', () => {
    // Only ENGINEER exists in InfantrySpecialization (no COMBAT_ENGINEERS enum member).
    expect(Object.values(InfantrySpecialization)).toContain('Engineer');
    expect(
      (InfantrySpecialization as Record<string, unknown>).COMBAT_ENGINEERS,
    ).toBeUndefined();

    // Passing InfantrySpecialization.ENGINEER serializes cleanly without ZodError.
    const engineerStore = createInfantryStore(
      openFromContract(
        loadCatalogDoc('mechanized-field-artillery-71st-mechanized.json'),
      ),
    );
    engineerStore.getState().setSpecialization(InfantrySpecialization.ENGINEER);
    expect(() => saveFull(engineerStore.getState())).not.toThrow();

    // Approved editor FIELD_GUN_CATALOG stays 13 entries; non-approved gauss-rifle stays outside findFieldGunById.
    expect(FIELD_GUN_CATALOG).toHaveLength(13);
    expect(findFieldGunById('gauss-rifle')).toBeUndefined();
    expect(findFieldGunById('isthumper-registry')).toBeUndefined();

    // Fresh bare-row editor addition keeps exact bare-row output.
    const freshStore = createInfantryStore(createDefaultInfantryState());
    freshStore.getState().addFieldGun(buildFieldGun(findFieldGunById('ac2')!));
    const freshSaved = saveFull(freshStore.getState());
    expect(freshSaved.equipment).toEqual([
      expect.objectContaining({
        id: 'ac-2',
        name: 'Autocannon/2',
        location: 'FIELD_GUNS',
      }),
    ]);

    // Unresolved FIELD_GUNS row is not fabricated into state.fieldGuns and fails closed on carrying weight.
    const unresolvedDoc = UnitContract.parse({
      ...loadCatalogDoc('foot-platoon-dcms-rifle-2620+.json'),
      equipment: [
        {
          id: 'nonexistent-field-gun-xyz',
          name: 'Nonexistent Field Gun XYZ',
          location: 'FIELD_GUNS',
        },
      ],
    });
    const unresolvedState = openFromContract(unresolvedDoc);
    expect(unresolvedState.fieldGuns).toEqual([]);
    expect(
      computeInfantryCarryingWeightFromState(unresolvedState).available,
    ).toBe(false);
  });

  it('discriminates an in-memory catalog-only identity mutant that a map-only test would miss', () => {
    const doc = loadCatalogDoc(
      'mechanized-field-artillery-71st-mechanized.json',
    );
    const opened = openFromContract(doc);
    expect(opened.fieldGuns).toHaveLength(1);

    // Mutant (in-memory via isolateModules + doMock): revert resolveFieldGunIdentity
    // to catalog-only matching while mapFieldGunAssignmentsFromInstallations still maps
    // ISThumper into state.fieldGuns. A weak test checking only opened.fieldGuns would pass.
    let mutantWeightExact: number | undefined;
    let mutantUntaggedCount = -1;
    jest.isolateModules(() => {
      jest.doMock('@/utils/construction/infantry/fieldGuns', () => {
        const actual = jest.requireActual<
          typeof import('@/utils/construction/infantry/fieldGuns')
        >('@/utils/construction/infantry/fieldGuns');
        return {
          ...actual,
          resolveFieldGunIdentity: (mount: { id?: string; name?: string }) =>
            actual.findFieldGunCatalogEntry(mount)?.id,
        };
      });
      // Use require() inside isolateModules so it binds the mocked fieldGuns module.
      const carryingMod =
        require('@/utils/construction/infantry/carryingWeight') as typeof import('@/utils/construction/infantry/carryingWeight');
      const mountsMod =
        require('@/utils/construction/infantry/infantrySourceMounts') as typeof import('@/utils/construction/infantry/infantrySourceMounts');
      const removedState: InfantryState = { ...opened, fieldGuns: [] };
      const res =
        carryingMod.computeInfantryCarryingWeightFromState(removedState);
      mutantWeightExact = res.available ? res.weightExact : undefined;
      mutantUntaggedCount = mountsMod.infantryEditedEquipment(
        {
          equipment: [
            { id: 'isthumper', name: 'ISThumper', location: 'FIELD_GUNS' },
            {
              id: 'isthumperammo',
              name: 'ISThumperAmmo',
              location: 'FIELD_GUNS',
            },
          ],
        },
        [{ weaponId: 'ISThumper', name: 'ISThumper' }],
      ).length;
    });

    // Under the mutant, removal silently leaves ISThumper (15 t) + ammo (1 t) -> 40 t,
    // and untagged ISThumper duplicates to 3 rows instead of claiming in place.
    expect(mutantWeightExact).toBeCloseTo(40, 9);
    expect(mutantUntaggedCount).toBe(3);

    // With the real implementation, removal drops mass to 24 t and untagged stays 2 rows.
    const fixedStore = createInfantryStore(opened);
    fixedStore
      .getState()
      .removeFieldGun(fixedStore.getState().fieldGuns[0].equipmentId);
    const fixedWeight = computeInfantryCarryingWeightFromState(
      fixedStore.getState(),
    );
    expect(fixedWeight.available && fixedWeight.weightExact).toBeCloseTo(24, 9);
  });
});
