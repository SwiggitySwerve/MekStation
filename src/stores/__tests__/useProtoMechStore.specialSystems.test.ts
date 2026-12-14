/**
 * ProtoMech custom edits (jump MP, myomer booster, magnetic clamps) and
 * live / full-save / detached-portable equivalence.
 *
 * Pinned upstream references (config/reference-policy/derivation.json goalPins):
 * - MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 *   - TestProtoMek.java:84-91, 135-178, 322-327, 392-399, 572-583
 *   - MiscType.java:496-497, 528-531, 825-832, 867-883, 2028-2077, 2105-2125, 9384-9413
 *   - EquipmentTypeLookup.java:77, 79, 83
 *   - BLKProtoMekFile.java:230-239
 * - MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878:
 *   - PMStructureTab.java:568-624 (walkChanged, jumpChanged), 754-784 (setEnhancement)
 *   - MovementView.java:216-222, 370-371, 493-494
 *
 * @spec openspec/changes/establish-all-unit-data-parity/specs/protomech-unit-system/spec.md
 */

import fs from 'node:fs';
import path from 'node:path';

import { mapProtoMechDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import {
  createDefaultProtoMechState,
  type ProtoMechState,
} from '@/stores/protoMechState';
import {
  createEditorLibrarySaveReceipt,
  getEditorLibrarySavePatch,
} from '@/stores/unitSaveStateAdapters';
import { createProtoMechStore } from '@/stores/useProtoMechStore';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { computeProtoWeightBreakdown } from '@/utils/construction/protomech';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

const PROTO_DIR = path.join(process.cwd(), 'public/data/units/protomechs');

function loadProtoDefinition(file: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(
      fs
        .readFileSync(path.join(PROTO_DIR, file), 'utf8')
        .replace(/^\uFEFF/, ''),
    ),
  );
}

const allCanonicalDefinitions: readonly [string, IUnitContract][] = fs
  .readdirSync(PROTO_DIR)
  .filter((file) => file !== 'index.json')
  .map((file) => {
    const def = loadProtoDefinition(file);
    return [`${def.chassis} ${def.model ?? ''}`.trim(), def] as const;
  });

function openProtoStore(file: string) {
  return createProtoMechStore(
    mapProtoMechDefinitionToState(loadProtoDefinition(file)),
  );
}

function measureMass(state: ProtoMechState) {
  const breakdown = computeProtoWeightBreakdown({
    weightPerUnit: state.tonnage,
    engineRating: state.engineRating,
    armorType: state.armorType,
    hasMainGun: state.hasMainGun,
    armorByLocation: state.armorByLocation,
    equipment: state.equipment,
    metadata: { year: state.year },
  });
  expect(breakdown.missingEquipment).toEqual([]);
  return {
    exact: breakdown.exact,
    total: breakdown.total,
  };
}

function saveAndReopenBoth(state: ProtoMechState, id = 'proto-edit-probe') {
  const serialized = serializeCustomSmallUnitState(state, {
    id,
    chassis: state.chassis,
    variant: state.model || 'Custom',
    era: Era.CLAN_INVASION,
  });
  const savedJson = JSON.parse(JSON.stringify(serialized));
  const fullReopened = mapProtoMechDefinitionToState(
    UnitContract.parse(savedJson),
  );

  // Detached portable document: strip editor-private state.
  const { smallUnitEditor: _omitted, ...portableRaw } = savedJson;
  const portableDoc = UnitContract.parse(portableRaw);
  const portableReopened = mapProtoMechDefinitionToState(portableDoc);

  return {
    savedDoc: UnitContract.parse(savedJson),
    portableDoc,
    fullReopened,
    portableReopened,
  };
}

function assertLiveFullPortableAgree(
  state: ProtoMechState,
  expectedKg: number,
) {
  const expectedTons = expectedKg / 1000;
  const liveMass = measureMass(state);
  expect(liveMass.total).toBeCloseTo(expectedTons, 6);
  expect(liveMass.exact).toBeCloseTo(expectedTons, 6);

  const { savedDoc, portableDoc, fullReopened, portableReopened } =
    saveAndReopenBoth(state);

  const fullMass = measureMass(fullReopened);
  const portableMass = measureMass(portableReopened);

  expect(fullMass.total).toBeCloseTo(expectedTons, 6);
  expect(portableMass.total).toBeCloseTo(expectedTons, 6);
  expect(portableMass.exact).toBeCloseTo(liveMass.exact!, 6);

  expect(portableReopened.jumpMP).toBe(state.jumpMP);
  expect(portableReopened.flankMP).toBe(state.flankMP);
  expect(portableReopened.hasMyomerBooster).toBe(state.hasMyomerBooster);
  expect(portableReopened.hasMagneticClamps).toBe(state.hasMagneticClamps);
  expect(portableReopened.equipment).toHaveLength(state.equipment.length);

  expect(fullReopened.jumpMP).toBe(state.jumpMP);
  expect(fullReopened.flankMP).toBe(state.flankMP);
  expect(fullReopened.hasMyomerBooster).toBe(state.hasMyomerBooster);
  expect(fullReopened.hasMagneticClamps).toBe(state.hasMagneticClamps);
  expect(fullReopened.equipment).toHaveLength(state.equipment.length);

  const liveBV = state.bvBreakdown!.final;
  expect(calculateUnitBV(savedDoc)).toBe(liveBV);
  expect(calculateUnitBV(portableDoc)).toBe(liveBV);
}

describe('Basilisk 2 custom edits (jump MP, myomer booster, magnetic clamps)', () => {
  beforeEach(() => localStorage.clear());

  it('syncs jump jet mounts, live mass, and portable reopen when changing and reversing jumpMP', () => {
    const store = openProtoStore('Basilisk 2.json');
    expect(store.getState().tonnage).toBe(7);
    expect(store.getState().jumpMP).toBe(4);
    expect(store.getState().equipment).toHaveLength(10);
    assertLiveFullPortableAgree(store.getState(), 7000);

    // Drop jump MP from 4 to 0: removes 4 x 100 kg standard jump jets (-400 kg)
    store.getState().setJumpMP(0);
    expect(store.getState().jumpMP).toBe(0);
    expect(store.getState().equipment).toHaveLength(6);
    assertLiveFullPortableAgree(store.getState(), 6600);

    // Raise to 2: adds 2 x 100 kg standard jump jets (+200 kg -> 6.8 t)
    store.getState().setJumpMP(2);
    expect(store.getState().jumpMP).toBe(2);
    expect(store.getState().equipment).toHaveLength(8);
    assertLiveFullPortableAgree(store.getState(), 6800);

    // Reverse back to 4: restores 7.0 t across live, full, and detached portable
    store.getState().setJumpMP(4);
    expect(store.getState().jumpMP).toBe(4);
    expect(store.getState().equipment).toHaveLength(10);
    assertLiveFullPortableAgree(store.getState(), 7000);
  });

  it('syncs myomer booster mount, flank MP, +175 kg mass, and portable reopen on toggle and reverse', () => {
    const store = openProtoStore('Basilisk 2.json');
    expect(store.getState().hasMyomerBooster).toBe(false);
    expect(store.getState().flankMP).toBe(6);

    // Enable: 7 t * 0.025 = 175 kg (MiscType.java:530), flank 4 * 2 = 8
    store.getState().setMyomerBooster(true);
    expect(store.getState().hasMyomerBooster).toBe(true);
    expect(store.getState().flankMP).toBe(8);
    expect(store.getState().equipment).toHaveLength(11);
    assertLiveFullPortableAgree(store.getState(), 7175);

    // Re-enabling does not add a duplicate mount
    store.getState().setMyomerBooster(true);
    expect(store.getState().equipment).toHaveLength(11);
    assertLiveFullPortableAgree(store.getState(), 7175);

    // Reverse back to false
    store.getState().setMyomerBooster(false);
    expect(store.getState().hasMyomerBooster).toBe(false);
    expect(store.getState().flankMP).toBe(6);
    expect(store.getState().equipment).toHaveLength(10);
    assertLiveFullPortableAgree(store.getState(), 7000);
  });

  it('syncs magnetic clamps mount, +500 kg mass, and portable reopen on toggle and reverse', () => {
    const store = openProtoStore('Basilisk 2.json');
    expect(store.getState().hasMagneticClamps).toBe(false);

    // Enable: 6–9 t ProtoMech magnetic clamps weigh 0.5 t = 500 kg (MiscType.java:825-832)
    store.getState().setMagneticClamps(true);
    expect(store.getState().hasMagneticClamps).toBe(true);
    expect(store.getState().equipment).toHaveLength(11);
    assertLiveFullPortableAgree(store.getState(), 7500);

    // Re-enabling does not add a duplicate mount
    store.getState().setMagneticClamps(true);
    expect(store.getState().equipment).toHaveLength(11);
    assertLiveFullPortableAgree(store.getState(), 7500);

    // Reverse back to false
    store.getState().setMagneticClamps(false);
    expect(store.getState().hasMagneticClamps).toBe(false);
    expect(store.getState().equipment).toHaveLength(10);
    assertLiveFullPortableAgree(store.getState(), 7000);
  });

  it('keeps combined jump + booster + clamp edits and full reversal consistent across live, full, and portable', () => {
    const store = openProtoStore('Basilisk 2.json');
    const baseline = { store: 'protomech', state: store.getState() } as const;
    const receipt = createEditorLibrarySaveReceipt(baseline, {
      id: 'basilisk-2-saved',
      version: 1,
    });
    store.setState(getEditorLibrarySavePatch(baseline, receipt));

    // Combined: -400 kg (4 JJ) + 175 kg (booster) + 500 kg (clamps) = 7275 kg
    store.getState().setJumpMP(0);
    store.getState().setMyomerBooster(true);
    store.getState().setMagneticClamps(true);
    assertLiveFullPortableAgree(store.getState(), 7275);
    expect(
      getEditorLibrarySavePatch(
        { store: 'protomech', state: store.getState() },
        receipt,
      ).isModified,
    ).toBe(true);

    // Reopen full save, reverse all three edits, and verify portable mass returns to 7000 kg
    const { fullReopened } = saveAndReopenBoth(store.getState());
    const reopenedStore = createProtoMechStore(fullReopened);
    reopenedStore.getState().setMagneticClamps(false);
    reopenedStore.getState().setMyomerBooster(false);
    reopenedStore.getState().setJumpMP(4);
    assertLiveFullPortableAgree(reopenedStore.getState(), 7000);
  });

  it('removes excess jump jets when setWalkMP or setChassisType(GLIDER) clamps jumpMP down', () => {
    const walkClamped = openProtoStore('Basilisk 2.json');
    // Walk 4 -> 2 lowers jump 4 -> 2 (-200 kg JJ) and engine 45 (1.0 t) -> 21 (0.525 t, -475 kg)
    // Total mass: 7000 - 200 - 475 = 6325 kg
    walkClamped.getState().setWalkMP(2);
    expect(walkClamped.getState().jumpMP).toBe(2);
    expect(walkClamped.getState().equipment).toHaveLength(8);
    assertLiveFullPortableAgree(walkClamped.getState(), 6325);

    const gliderClamped = openProtoStore('Basilisk 2.json');
    // Biped walk 4 / jump 4 -> Glider keeps walk 4, lowers engine 45 (1.0 t) -> 28 (0.7 t, -300 kg),
    // and clamps jump 4 -> 0 (-400 kg JJ): 7000 - 300 - 400 = 6300 kg
    gliderClamped.getState().setChassisType(ProtoChassis.GLIDER);
    expect(gliderClamped.getState().jumpMP).toBe(0);
    expect(gliderClamped.getState().equipment).toHaveLength(6);
    assertLiveFullPortableAgree(gliderClamped.getState(), 6300);
  });
});

describe('Extended Jump Jet preservation and existing-design no-duplicate stability', () => {
  beforeEach(() => localStorage.clear());

  it('preserves ExtendedJumpJetSystem type (200 kg/jet at 7 t) on Basilisk 3 when decreasing and reversing', () => {
    const store = openProtoStore('Basilisk 3.json');
    expect(store.getState().tonnage).toBe(7);
    expect(store.getState().jumpMP).toBe(5);
    assertLiveFullPortableAgree(store.getState(), 7000);

    // 5 -> 3 removes 2 x 200 kg Extended Jump Jets (-400 kg -> 6600 kg)
    store.getState().setJumpMP(3);
    expect(store.getState().jumpMP).toBe(3);
    expect(
      store
        .getState()
        .equipment.filter((m) => m.equipmentId === 'ExtendedJumpJetSystem'),
    ).toHaveLength(3);
    assertLiveFullPortableAgree(store.getState(), 6600);

    // Reversing 3 -> 5 adds Extended Jump Jets back (+400 kg -> 7000 kg), NOT standard 100 kg jets
    store.getState().setJumpMP(5);
    expect(store.getState().jumpMP).toBe(5);
    expect(
      store
        .getState()
        .equipment.filter((m) => m.equipmentId === 'ExtendedJumpJetSystem'),
    ).toHaveLength(5);
    assertLiveFullPortableAgree(store.getState(), 7000);
  });

  it('never duplicates CLMyomerBooster on Basilisk Quad B and supports remove + restore', () => {
    const store = openProtoStore('Basilisk ProtoMech (Quad) B.json');
    const stockMass = measureMass(store.getState()).total!;
    const stockCount = store.getState().equipment.length;
    const stockSourceRows = store.getState().equipment.map((m) => m.sourceRow);
    expect(store.getState().hasMyomerBooster).toBe(true);

    // Re-applying true keeps exact existing mount and sourceRow (no duplicate)
    store.getState().setMyomerBooster(true);
    expect(store.getState().equipment).toHaveLength(stockCount);
    expect(store.getState().equipment.map((m) => m.sourceRow)).toEqual(
      stockSourceRows,
    );
    assertLiveFullPortableAgree(store.getState(), Math.round(stockMass * 1000));

    // Removing drops 175 kg and flank MP 16 -> 12
    store.getState().setMyomerBooster(false);
    expect(store.getState().hasMyomerBooster).toBe(false);
    expect(store.getState().flankMP).toBe(12);
    expect(store.getState().equipment).toHaveLength(stockCount - 1);
    assertLiveFullPortableAgree(
      store.getState(),
      Math.round(stockMass * 1000) - 175,
    );

    // Restoring adds one mount and returns to stock mass and flank MP 16
    store.getState().setMyomerBooster(true);
    expect(store.getState().hasMyomerBooster).toBe(true);
    expect(store.getState().flankMP).toBe(16);
    expect(store.getState().equipment).toHaveLength(stockCount);
    assertLiveFullPortableAgree(store.getState(), Math.round(stockMass * 1000));
  });

  it('never duplicates ProtoMagneticClamp on Cecerops 5 (3 t, 250 kg clamp) and supports remove + restore', () => {
    const store = openProtoStore('Cecerops 5.json');
    const stockMass = measureMass(store.getState()).total!;
    const stockCount = store.getState().equipment.length;
    const stockSourceRows = store.getState().equipment.map((m) => m.sourceRow);
    expect(store.getState().hasMagneticClamps).toBe(true);

    // Re-applying true keeps exact existing mount and sourceRow (no duplicate)
    store.getState().setMagneticClamps(true);
    expect(store.getState().equipment).toHaveLength(stockCount);
    expect(store.getState().equipment.map((m) => m.sourceRow)).toEqual(
      stockSourceRows,
    );
    assertLiveFullPortableAgree(store.getState(), Math.round(stockMass * 1000));

    // Removing drops 250 kg (< 6 t tier, MiscType.java:826-827)
    store.getState().setMagneticClamps(false);
    expect(store.getState().hasMagneticClamps).toBe(false);
    expect(store.getState().equipment).toHaveLength(stockCount - 1);
    assertLiveFullPortableAgree(
      store.getState(),
      Math.round(stockMass * 1000) - 250,
    );

    // Restoring adds one mount and returns to stock mass
    store.getState().setMagneticClamps(true);
    expect(store.getState().hasMagneticClamps).toBe(true);
    expect(store.getState().equipment).toHaveLength(stockCount);
    assertLiveFullPortableAgree(store.getState(), Math.round(stockMass * 1000));
  });

  it('preserves stock equipment, sourceRow provenance, and mass across all 86 canonical ProtoMechs on re-apply', () => {
    expect(allCanonicalDefinitions).toHaveLength(86);
    for (const [_name, definition] of allCanonicalDefinitions) {
      const store = createProtoMechStore(
        mapProtoMechDefinitionToState(definition),
      );
      const before = store.getState();
      const beforeMass = measureMass(before);
      const beforeRows = before.equipment.map((m) => m.sourceRow);

      store.getState().setJumpMP(before.jumpMP);
      store.getState().setMyomerBooster(before.hasMyomerBooster);
      store.getState().setMagneticClamps(before.hasMagneticClamps);

      const after = store.getState();
      expect(after.equipment).toHaveLength(before.equipment.length);
      expect(after.equipment.map((m) => m.sourceRow)).toEqual(beforeRows);
      expect(measureMass(after)).toEqual(beforeMass);
    }
  });
});

describe('Detached (no librarySource) newly created ProtoMech mass & portable round-trip', () => {
  beforeEach(() => localStorage.clear());

  it('tracks ultraheavy (10 t) JJ (+150 kg/jet), booster (+250 kg), and clamps (+1000 kg) live and portable, plus clean fingerprint reversal', () => {
    const store = createProtoMechStore(
      createDefaultProtoMechState({
        chassis: 'Detached Probe',
        model: 'UH-1',
        tonnage: 10,
      }),
    );
    store.getState().setWalkMP(4);
    store.getState().autoAllocateArmor();

    const baseState = store.getState();
    expect(baseState.librarySource).toBeUndefined();
    const baseKg = Math.round(measureMass(baseState).total! * 1000);
    assertLiveFullPortableAgree(baseState, baseKg);

    const savedBaseline = { store: 'protomech', state: baseState } as const;
    const receipt = createEditorLibrarySaveReceipt(savedBaseline, {
      id: 'detached-uh',
      version: 1,
    });
    store.setState(getEditorLibrarySavePatch(savedBaseline, receipt));

    // Add 3 JJ (+450 kg), myomer booster (+250 kg), magnetic clamps (+1000 kg) = +1700 kg
    store.getState().setJumpMP(3);
    store.getState().setMyomerBooster(true);
    store.getState().setMagneticClamps(true);
    assertLiveFullPortableAgree(store.getState(), baseKg + 1700);
    expect(
      getEditorLibrarySavePatch(
        { store: 'protomech', state: store.getState() },
        receipt,
      ).isModified,
    ).toBe(true);

    // Reverse back to baseline: mass, portable reopen, and save fingerprint return cleanly
    store.getState().setMagneticClamps(false);
    store.getState().setMyomerBooster(false);
    store.getState().setJumpMP(0);
    assertLiveFullPortableAgree(store.getState(), baseKg);
    expect(
      getEditorLibrarySavePatch(
        { store: 'protomech', state: store.getState() },
        receipt,
      ).isModified,
    ).toBe(false);
  });
});
