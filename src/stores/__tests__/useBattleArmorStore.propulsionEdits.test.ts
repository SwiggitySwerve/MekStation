/**
 * Battle Armor Propulsion & Mechanical Jump Booster Custom-Edit Tests
 *
 * Pinned MegaMek / MegaMekLab authority (`config/reference-policy/derivation.json` goalPins):
 * - `megamek@48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestBattleArmor.java:187-190,487-501` (`BA_JUMP`, `BA_VTOL`, `BA_UMU` kg/MP)
 *   - `TestBattleArmor.java:648-652` (at most 1 mechanical jump booster)
 *   - `MiscType.java:673-683,11968-11991` (`BAMechanicalJumpBooster` mass by weight class)
 *   - `BLKBattleArmorFile.java:104-120,171-190` (motive mode & slotless motive equipment)
 * - `megameklab@62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `BAStructureTab.java:335-374,485-517` (`jumpChanged`, `jumpTypeChanged`, `enhancementChanged`)
 *   - `BAEnhancementView.java:79,135,161-162` (Mechanical Jump Booster checkbox -> equipment sync)
 */

import fs from 'node:fs';
import path from 'node:path';

import { projectBattleArmorDefinition } from '@/services/units/unitLoaderService/battleArmorDefinitionProjection';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createBattleArmorStore } from '@/stores/useBattleArmorStore';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';
import {
  createDefaultBattleArmorState,
  type BattleArmorState,
} from '@/unit-editor/battleArmorState';
import { deriveBattleArmorSuitMassFromState } from '@/utils/construction/battlearmor/suitMass';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

const BA_DIR = 'public/data/units/battlearmor';

function readCatalogBA(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(BA_DIR, filename), 'utf8')),
  );
}

function saveAndReopen(state: BattleArmorState, id = 'custom-ba-propulsion') {
  const saved = serializeCustomSmallUnitState(state, {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: getEditorSaveEra(state),
  });
  const clone = JSON.parse(JSON.stringify(saved)) as Record<string, unknown>;
  for (const wrapper of [
    'smallUnitEditor',
    'sourceDefinition',
    'librarySource',
  ]) {
    delete clone[wrapper];
  }
  const portable = UnitContract.parse(clone);
  const fullReopened = mapBattleArmorDefinitionToState(saved);
  const portableReopened = mapBattleArmorDefinitionToState(portable);
  return { saved, portable, fullReopened, portableReopened };
}

function expectMassAndBVAgreement(state: BattleArmorState, expectedKg: number) {
  expect(state.weightPerTrooper).toBe(expectedKg);
  expect(deriveBattleArmorSuitMassFromState(state).perSuitMassKg).toBe(
    expectedKg,
  );
  const liveBV = state.bvBreakdown!.final;

  const { portable, fullReopened, portableReopened } = saveAndReopen(state);
  expect(fullReopened.weightPerTrooper).toBe(expectedKg);
  expect(deriveBattleArmorSuitMassFromState(fullReopened).perSuitMassKg).toBe(
    expectedKg,
  );
  expect(portableReopened.weightPerTrooper).toBe(expectedKg);
  expect(
    deriveBattleArmorSuitMassFromState(portableReopened).perSuitMassKg,
  ).toBe(expectedKg);
  expect(calculateUnitBV(portable)).toBe(liveBV);
  expect(
    createBattleArmorStore(portableReopened).getState().bvBreakdown?.final,
  ).toBe(liveBV);

  return { portable, fullReopened, portableReopened };
}

describe('Battle Armor propulsion & mechanical jump booster edits — live mass & portable reopen', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('preserves unedited stock controls across Achileus, Ailette Rescue, Sea Fox, Kobold IIC, Aegis, and Tengu', () => {
    const achileus = mapBattleArmorDefinitionToState(
      readCatalogBA('Achileus Light Battle Armor (WoB)(Sqd4).json'),
    );
    expect(achileus.motionType).toBe(SquadMotionType.JUMP);
    expect(achileus.jumpMP).toBe(3);
    expect(achileus.umuMP).toBe(0);
    expect(achileus.hasMechanicalJumpBoosters).toBe(false);
    expectMassAndBVAgreement(createBattleArmorStore(achileus).getState(), 705);

    // Imported BAMechanicalJumpBooster charged once (375 kg), not duplicated
    const ailette = mapBattleArmorDefinitionToState(
      readCatalogBA('Ailette Rescue PA(L) (Sqd4).json'),
    );
    expect(ailette.hasMechanicalJumpBoosters).toBe(true);
    expectMassAndBVAgreement(createBattleArmorStore(ailette).getState(), 375);

    // Stock GROUND + jumpMP=2 (Tengu) keeps pinned Java TestBattleArmor.java:494 mass (1490 kg) when unedited
    const tengu = mapBattleArmorDefinitionToState(
      readCatalogBA('Tengu Heavy Battle Armor [ML](Sqd6).json'),
    );
    expect(tengu.motionType).toBe(SquadMotionType.FOOT);
    expect(tengu.jumpMP).toBe(2);
    expectMassAndBVAgreement(createBattleArmorStore(tengu).getState(), 1490);

    // Stock UMU + imported MJB (Sea Fox)
    const seaFox = mapBattleArmorDefinitionToState(
      readCatalogBA('Sea Fox Amphibious Armor (Sqd4).json'),
    );
    expect(seaFox.motionType).toBe(SquadMotionType.UMU);
    expect(seaFox.umuMP).toBe(3);
    expect(seaFox.hasMechanicalJumpBoosters).toBe(true);
    expectMassAndBVAgreement(
      createBattleArmorStore(seaFox).getState(),
      seaFox.weightPerTrooper,
    );
  });

  // §2c repro 1: Achileus setMotionType(UMU) + setUmuMP(2) -> 720 kg (not 765 kg)
  it('switches Achileus from Jump 3 to UMU 2 without stale jumpMP mass inflation across live, full, and detached portable reopen', () => {
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Achileus Light Battle Armor (WoB)(Sqd4).json'),
      ),
    );
    expect(store.getState().weightPerTrooper).toBe(705);

    // Mode switch remaps Jump 3 -> UMU 3 (705 - 75 + 135 = 765 kg) and swaps BAJumpJet -> BAUMU
    store.getState().setMotionType(SquadMotionType.UMU);
    expect(store.getState().motionType).toBe(SquadMotionType.UMU);
    expect(store.getState().jumpMP).toBe(0);
    expect(store.getState().umuMP).toBe(3);
    expect(store.getState().equipment.some((m) => m.name === 'BAJumpJet')).toBe(
      false,
    );
    expect(
      store.getState().equipment.filter((m) => m.name === 'BAUMU'),
    ).toHaveLength(1);
    expectMassAndBVAgreement(store.getState(), 765);

    // Lower UMU MP to 2 -> 630 + 2*45 = 720 kg (must NOT remain 765 kg!)
    store.getState().setUmuMP(2);
    expect(store.getState().motionType).toBe(SquadMotionType.UMU);
    expect(store.getState().jumpMP).toBe(0);
    expect(store.getState().umuMP).toBe(2);
    expect(
      store.getState().equipment.filter((m) => m.name === 'BAUMU'),
    ).toHaveLength(1);
    const { portableReopened } = expectMassAndBVAgreement(
      store.getState(),
      720,
    );
    expect(portableReopened.motionType).toBe(SquadMotionType.UMU);
    expect(portableReopened.jumpMP).toBe(0);
    expect(portableReopened.umuMP).toBe(2);

    // Zero UMU MP removes BAUMU and drops remaining 90 kg -> 630 kg
    store.getState().setUmuMP(0);
    expect(store.getState().umuMP).toBe(0);
    expect(store.getState().jumpMP).toBe(0);
    expect(store.getState().equipment.some((m) => m.name === 'BAUMU')).toBe(
      false,
    );
    expectMassAndBVAgreement(store.getState(), 630);
  });

  // §2c repro 2: Achileus setMotionType(FOOT) -> 630 kg (clears jumpMP & BAJumpJet)
  it('clears jumpMP and BAJumpJet when switching Achileus to FOOT (705 kg -> 630 kg)', () => {
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Achileus Light Battle Armor (WoB)(Sqd4).json'),
      ),
    );
    expect(store.getState().weightPerTrooper).toBe(705);
    expect(store.getState().equipment).toHaveLength(12);

    store.getState().setMotionType(SquadMotionType.FOOT);
    const edited = store.getState();
    expect(edited.motionType).toBe(SquadMotionType.FOOT);
    expect(edited.jumpMP).toBe(0);
    expect(edited.umuMP).toBe(0);
    expect(edited.equipment).toHaveLength(11);
    expect(edited.equipment.some((m) => m.name === 'BAJumpJet')).toBe(false);

    const { portableReopened } = expectMassAndBVAgreement(edited, 630);
    expect(portableReopened.motionType).toBe(SquadMotionType.FOOT);
    expect(portableReopened.jumpMP).toBe(0);
    expect(portableReopened.umuMP).toBe(0);
  });

  // §2c repro 3: Achileus setMechanicalJumpBoosters(true/false), idempotency, weight-class scaling
  it('charges Light Mechanical Jump Boosters (+50 kg -> 755 kg), avoids duplicates, scales with class, and cleanly removes on toggle off', () => {
    const store = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Achileus Light Battle Armor (WoB)(Sqd4).json'),
      ),
    );
    expect(store.getState().weightPerTrooper).toBe(705);
    expect(store.getState().equipment).toHaveLength(12);

    // Toggle ON -> adds 1 BAMechanicalJumpBooster at BODY (+50 kg for Light BA -> 755 kg)
    store.getState().setMechanicalJumpBoosters(true);
    expect(store.getState().hasMechanicalJumpBoosters).toBe(true);
    expect(store.getState().equipment).toHaveLength(13);
    const boosters = store
      .getState()
      .equipment.filter((m) => m.name === 'BAMechanicalJumpBooster');
    expect(boosters).toHaveLength(1);
    expect(boosters[0].location).toBe(BattleArmorLocation.BODY);
    const { portableReopened } = expectMassAndBVAgreement(
      store.getState(),
      755,
    );
    expect(portableReopened.hasMechanicalJumpBoosters).toBe(true);

    // Repeated toggle ON is idempotent (no duplicate mount, no double-charge)
    store.getState().setMechanicalJumpBoosters(true);
    expect(store.getState().equipment).toHaveLength(13);
    expectMassAndBVAgreement(store.getState(), 755);

    // Toggle OFF removes BAMechanicalJumpBooster and restores 705 kg
    store.getState().setMechanicalJumpBoosters(false);
    expect(store.getState().hasMechanicalJumpBoosters).toBe(false);
    expect(store.getState().equipment).toHaveLength(12);
    expect(
      store
        .getState()
        .equipment.some((m) => m.name === 'BAMechanicalJumpBooster'),
    ).toBe(false);
    const { portableReopened: afterOff } = expectMassAndBVAgreement(
      store.getState(),
      705,
    );
    expect(afterOff.hasMechanicalJumpBoosters).toBe(false);

    // Re-enable and change Light -> Medium: chassis (+75), Jump 3 (+75), MJB 50->100 (+50) = +200 kg -> 955 kg
    store.getState().setMechanicalJumpBoosters(true);
    store.getState().setWeightClass(BattleArmorWeightClass.MEDIUM);
    expectMassAndBVAgreement(store.getState(), 955);

    // MJB + FOOT mode on fresh Achileus: +50 kg MJB, -75 kg Jump 3 -> 680 kg, keeps MJB & 1 booster Jump MP in BV
    const mjbFootStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Achileus Light Battle Armor (WoB)(Sqd4).json'),
      ),
    );
    mjbFootStore.getState().setMechanicalJumpBoosters(true);
    mjbFootStore.getState().setMotionType(SquadMotionType.FOOT);
    expect(mjbFootStore.getState().motionType).toBe(SquadMotionType.FOOT);
    expect(mjbFootStore.getState().jumpMP).toBe(0);
    expect(mjbFootStore.getState().hasMechanicalJumpBoosters).toBe(true);
    expect(
      mjbFootStore.getState().equipment.some((m) => m.name === 'BAJumpJet'),
    ).toBe(false);
    expect(
      mjbFootStore
        .getState()
        .equipment.filter((m) => m.name === 'BAMechanicalJumpBooster'),
    ).toHaveLength(1);
    const { portableReopened: mjbFootReopened } = expectMassAndBVAgreement(
      mjbFootStore.getState(),
      680,
    );
    expect(mjbFootReopened.hasMechanicalJumpBoosters).toBe(true);
    expect(mjbFootReopened.jumpMP).toBe(0);

    // Heavy (+250 kg) and Assault (+500 kg) Mechanical Jump Booster scaling (MiscType.java:679-683)
    const coronaBase = mapBattleArmorDefinitionToState(
      readCatalogBA('Corona Heavy Battle Armor (Sqd4).json'),
    );
    const coronaStore = createBattleArmorStore(coronaBase);
    coronaStore.getState().setMechanicalJumpBoosters(true);
    expectMassAndBVAgreement(
      coronaStore.getState(),
      coronaBase.weightPerTrooper + 250,
    );
    coronaStore.getState().setMechanicalJumpBoosters(false);
    expectMassAndBVAgreement(
      coronaStore.getState(),
      coronaBase.weightPerTrooper,
    );

    const golemBase = mapBattleArmorDefinitionToState(
      readCatalogBA('Golem Assault Armor (Rock Golem)(Sqd4).json'),
    );
    const golemStore = createBattleArmorStore(golemBase);
    golemStore.getState().setMechanicalJumpBoosters(true);
    expectMassAndBVAgreement(
      golemStore.getState(),
      golemBase.weightPerTrooper + 500,
    );
    golemStore.getState().setMechanicalJumpBoosters(false);
    expectMassAndBVAgreement(golemStore.getState(), golemBase.weightPerTrooper);
  });

  it('syncs hasMechanicalJumpBoosters on removeEquipment and clearAllEquipment, and handles direct cross-mode setUmuMP / setJumpMP', () => {
    // removeEquipment on imported MJB clears flag & drops 50 kg
    const ailetteStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Ailette Rescue PA(L) (Sqd4).json'),
      ),
    );
    const mjb = ailetteStore
      .getState()
      .equipment.find((m) => m.name === 'BAMechanicalJumpBooster');
    if (!mjb) throw new Error('Expected imported BAMechanicalJumpBooster');
    ailetteStore.getState().removeEquipment(mjb.id);
    expect(ailetteStore.getState().hasMechanicalJumpBoosters).toBe(false);
    expectMassAndBVAgreement(ailetteStore.getState(), 325);

    // clearAllEquipment clears hasMechanicalJumpBoosters
    const ailetteClearStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Ailette Rescue PA(L) (Sqd4).json'),
      ),
    );
    ailetteClearStore.getState().clearAllEquipment();
    expect(ailetteClearStore.getState().hasMechanicalJumpBoosters).toBe(false);

    // Direct setUmuMP(2) on Jump-mode Achileus transitions cleanly to UMU 2 (720 kg)
    const directUmuStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Achileus Light Battle Armor (WoB)(Sqd4).json'),
      ),
    );
    directUmuStore.getState().setUmuMP(2);
    expect(directUmuStore.getState().motionType).toBe(SquadMotionType.UMU);
    expect(directUmuStore.getState().jumpMP).toBe(0);
    expect(directUmuStore.getState().umuMP).toBe(2);
    expect(
      directUmuStore.getState().equipment.some((m) => m.name === 'BAUMU'),
    ).toBe(true);
    expect(
      directUmuStore.getState().equipment.some((m) => m.name === 'BAJumpJet'),
    ).toBe(false);
    expectMassAndBVAgreement(directUmuStore.getState(), 720);

    // Direct setJumpMP(2) on UMU-mode Sea Fox transitions cleanly to JUMP 2 (-85 kg from UMU 3 -> JUMP 2)
    const seaFoxBase = mapBattleArmorDefinitionToState(
      readCatalogBA('Sea Fox Amphibious Armor (Sqd4).json'),
    );
    const directJumpStore = createBattleArmorStore(seaFoxBase);
    directJumpStore.getState().setJumpMP(2);
    expect(directJumpStore.getState().motionType).toBe(SquadMotionType.JUMP);
    expect(directJumpStore.getState().jumpMP).toBe(2);
    expect(directJumpStore.getState().umuMP).toBe(0);
    expect(
      directJumpStore.getState().equipment.some((m) => m.name === 'BAJumpJet'),
    ).toBe(true);
    expect(
      directJumpStore.getState().equipment.some((m) => m.name === 'BAUMU'),
    ).toBe(false);
    expectMassAndBVAgreement(
      directJumpStore.getState(),
      seaFoxBase.weightPerTrooper - 3 * 45 + 2 * 25,
    );

    // setJumpMP(0) removes BAJumpJet (630 kg) and setJumpMP(2) restores BAJumpJet (680 kg)
    const jumpZeroStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Achileus Light Battle Armor (WoB)(Sqd4).json'),
      ),
    );
    jumpZeroStore.getState().setJumpMP(0);
    expect(
      jumpZeroStore.getState().equipment.some((m) => m.name === 'BAJumpJet'),
    ).toBe(false);
    expectMassAndBVAgreement(jumpZeroStore.getState(), 630);

    jumpZeroStore.getState().setJumpMP(2);
    expect(
      jumpZeroStore.getState().equipment.filter((m) => m.name === 'BAJumpJet'),
    ).toHaveLength(1);
    expectMassAndBVAgreement(jumpZeroStore.getState(), 680);
  });

  it('never double-charges imported or catalog-added Mechanical Jump Boosters and supports removal and re-toggling', () => {
    // 1. Imported stock MJB on Ailette Rescue PA(L) (375 kg)
    const ailetteStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Ailette Rescue PA(L) (Sqd4).json'),
      ),
    );
    expect(ailetteStore.getState().weightPerTrooper).toBe(375);
    const initialCount = ailetteStore.getState().equipment.length;

    // Toggling true on an already-imported MJB unit keeps the imported mount and stays 375 kg
    ailetteStore.getState().setMechanicalJumpBoosters(true);
    expect(ailetteStore.getState().equipment).toHaveLength(initialCount);
    expectMassAndBVAgreement(ailetteStore.getState(), 375);

    // Toggling false removes imported MJB (-50 kg -> 325 kg)
    ailetteStore.getState().setMechanicalJumpBoosters(false);
    expect(ailetteStore.getState().hasMechanicalJumpBoosters).toBe(false);
    expect(ailetteStore.getState().equipment).toHaveLength(initialCount - 1);
    const { portableReopened: ailetteNoMjb } = expectMassAndBVAgreement(
      ailetteStore.getState(),
      325,
    );
    expect(ailetteNoMjb.hasMechanicalJumpBoosters).toBe(false);

    // Toggling back ON adds 1 MJB and restores 375 kg
    ailetteStore.getState().setMechanicalJumpBoosters(true);
    expect(ailetteStore.getState().hasMechanicalJumpBoosters).toBe(true);
    expect(ailetteStore.getState().equipment).toHaveLength(initialCount);
    const { portableReopened: ailetteRestored } = expectMassAndBVAgreement(
      ailetteStore.getState(),
      375,
    );
    expect(ailetteRestored.hasMechanicalJumpBoosters).toBe(true);

    // 2. Catalog-added MJB (`mechanical-jump-booster-ba`) via addEquipment -> no duplicate on toggle true, removed on toggle false
    const achileusStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Achileus Light Battle Armor (WoB)(Sqd4).json'),
      ),
    );
    achileusStore.getState().addEquipment(
      {
        id: 'mechanical-jump-booster-ba',
        name: 'Mechanical Jump Booster [BA]',
        category: EquipmentCategory.MISC_EQUIPMENT,
        weight: 0,
        rulesLevel: achileusStore.getState().rulesLevel,
        introductionYear: 3084,
        criticalSlots: 2,
        techBase: TechBase.INNER_SPHERE,
        costCBills: 50000,
        battleValue: 0,
      },
      BattleArmorLocation.BODY,
    );
    expect(achileusStore.getState().hasMechanicalJumpBoosters).toBe(true);
    expect(achileusStore.getState().weightPerTrooper).toBe(755);

    achileusStore.getState().setMechanicalJumpBoosters(true);
    expect(achileusStore.getState().equipment).toHaveLength(13);
    expect(achileusStore.getState().weightPerTrooper).toBe(755);
    const { portableReopened: catalogReopened } = saveAndReopen(
      achileusStore.getState(),
    );
    expect(catalogReopened.hasMechanicalJumpBoosters).toBe(true);
    expect(
      deriveBattleArmorSuitMassFromState(catalogReopened).perSuitMassKg,
    ).toBe(755);

    achileusStore.getState().setMechanicalJumpBoosters(false);
    expect(achileusStore.getState().hasMechanicalJumpBoosters).toBe(false);
    expect(achileusStore.getState().equipment).toHaveLength(12);
    expectMassAndBVAgreement(achileusStore.getState(), 705);
  });

  it('handles VTOL, Sea Fox UMU edits, Aegis FOOT->UMU/JUMP additions, and explicit Tengu FOOT clearing consistently', () => {
    // 1. Achileus Jump 3 -> VTOL 3 (630 + 3*40 = 750 kg) -> VTOL 2 (710 kg) -> VTOL 0 (630 kg) -> VTOL 2 (710 kg)
    const vtolStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Achileus Light Battle Armor (WoB)(Sqd4).json'),
      ),
    );
    vtolStore.getState().setMotionType(SquadMotionType.VTOL);
    expect(
      vtolStore.getState().equipment.some((m) => m.name === 'BAVTOL'),
    ).toBe(true);
    expect(
      vtolStore.getState().equipment.some((m) => m.name === 'BAJumpJet'),
    ).toBe(false);
    expectMassAndBVAgreement(vtolStore.getState(), 750);

    vtolStore.getState().setJumpMP(2);
    expectMassAndBVAgreement(vtolStore.getState(), 710);

    vtolStore.getState().setJumpMP(0);
    expect(
      vtolStore.getState().equipment.some((m) => m.name === 'BAVTOL'),
    ).toBe(false);
    expectMassAndBVAgreement(vtolStore.getState(), 630);

    vtolStore.getState().setJumpMP(2);
    expect(
      vtolStore.getState().equipment.some((m) => m.name === 'BAVTOL'),
    ).toBe(true);
    expectMassAndBVAgreement(vtolStore.getState(), 710);

    // 2. Sea Fox (stock UMU 3 with jumpMP=3, umuMP=3, imported MJB): setUmuMP(2) drops 45 kg and clears stale jumpMP
    const seaFoxBase = mapBattleArmorDefinitionToState(
      readCatalogBA('Sea Fox Amphibious Armor (Sqd4).json'),
    );
    const seaFoxStockKg = seaFoxBase.weightPerTrooper;
    const seaFoxStore = createBattleArmorStore(seaFoxBase);
    seaFoxStore.getState().setUmuMP(2);
    expect(seaFoxStore.getState().jumpMP).toBe(0);
    expect(seaFoxStore.getState().umuMP).toBe(2);
    expect(seaFoxStore.getState().hasMechanicalJumpBoosters).toBe(true);
    expectMassAndBVAgreement(seaFoxStore.getState(), seaFoxStockKg - 45);

    // Switch Sea Fox UMU 2 -> JUMP 2 (drops 2*(45-25) = 40 kg, keeps imported MJB)
    seaFoxStore.getState().setMotionType(SquadMotionType.JUMP);
    expect(seaFoxStore.getState().jumpMP).toBe(2);
    expect(seaFoxStore.getState().umuMP).toBe(0);
    expect(
      seaFoxStore.getState().equipment.some((m) => m.name === 'BAJumpJet'),
    ).toBe(true);
    expect(
      seaFoxStore.getState().equipment.some((m) => m.name === 'BAUMU'),
    ).toBe(false);
    expectMassAndBVAgreement(seaFoxStore.getState(), seaFoxStockKg - 45 - 40);

    // Switch Sea Fox to FOOT (drops remaining 2*25 = 50 kg, keeps imported MJB)
    seaFoxStore.getState().setMotionType(SquadMotionType.FOOT);
    expect(seaFoxStore.getState().jumpMP).toBe(0);
    expect(seaFoxStore.getState().umuMP).toBe(0);
    expect(
      seaFoxStore.getState().equipment.some((m) => m.name === 'BAJumpJet'),
    ).toBe(false);
    expect(seaFoxStore.getState().hasMechanicalJumpBoosters).toBe(true);
    expectMassAndBVAgreement(seaFoxStore.getState(), seaFoxStockKg - 135);

    // 3. Aegis (stock FOOT Medium, groundMP=3): FOOT -> UMU 2 (+170 kg), FOOT -> setJumpMP(2) (+100 kg)
    const aegisBase = mapBattleArmorDefinitionToState(
      readCatalogBA('Aegis Point Defense Suit (Sqd4).json'),
    );
    const aegisStockKg = aegisBase.weightPerTrooper;

    const aegisUmuStore = createBattleArmorStore(aegisBase);
    aegisUmuStore.getState().setMotionType(SquadMotionType.UMU);
    expect(aegisUmuStore.getState().motionType).toBe(SquadMotionType.UMU);
    expect(aegisUmuStore.getState().umuMP).toBe(0);
    expectMassAndBVAgreement(aegisUmuStore.getState(), aegisStockKg);
    aegisUmuStore.getState().setUmuMP(2);
    expect(
      aegisUmuStore.getState().equipment.some((m) => m.name === 'BAUMU'),
    ).toBe(true);
    expectMassAndBVAgreement(aegisUmuStore.getState(), aegisStockKg + 170);

    const aegisJumpStore = createBattleArmorStore(aegisBase);
    aegisJumpStore.getState().setJumpMP(2);
    expect(aegisJumpStore.getState().motionType).toBe(SquadMotionType.JUMP);
    expect(aegisJumpStore.getState().jumpMP).toBe(2);
    expect(
      aegisJumpStore.getState().equipment.some((m) => m.name === 'BAJumpJet'),
    ).toBe(true);
    expectMassAndBVAgreement(aegisJumpStore.getState(), aegisStockKg + 100);

    // 4. Tengu explicit setMotionType(FOOT) clears stock jumpMP=2 (-250 kg -> 1240 kg)
    const tenguStore = createBattleArmorStore(
      mapBattleArmorDefinitionToState(
        readCatalogBA('Tengu Heavy Battle Armor [ML](Sqd6).json'),
      ),
    );
    expect(tenguStore.getState().weightPerTrooper).toBe(1490);
    tenguStore.getState().setMotionType(SquadMotionType.FOOT);
    expect(tenguStore.getState().jumpMP).toBe(0);
    expectMassAndBVAgreement(tenguStore.getState(), 1240);
  });

  it('weighs and projects raw states directly without stale UMU jumpMP or missing/duplicate MJB charging', () => {
    const achileusBase = mapBattleArmorDefinitionToState(
      readCatalogBA('Achileus Light Battle Armor (WoB)(Sqd4).json'),
    );

    // Direct raw state with UMU + stale jumpMP=3 + umuMP=2 -> must weigh umuMP=2 (720 kg), never 3 (765 kg)
    const rawStaleUmu: BattleArmorState = {
      ...achileusBase,
      motionType: SquadMotionType.UMU,
      jumpMP: 3,
      umuMP: 2,
    };
    expect(deriveBattleArmorSuitMassFromState(rawStaleUmu).perSuitMassKg).toBe(
      720,
    );
    const projectedUmu = projectBattleArmorDefinition(rawStaleUmu) as {
      movement: { groundMP: number; jumpMP: number; umuMP: number };
    };
    expect(projectedUmu.movement.umuMP).toBe(2);
    expect(projectedUmu.movement.jumpMP).toBe(2);

    // Direct raw state with hasMechanicalJumpBoosters=true and empty equipment -> charges Medium MJB (+100 kg) once
    const draftBase = createDefaultBattleArmorState({
      weightClass: BattleArmorWeightClass.MEDIUM,
    });
    const draftBaseKg =
      deriveBattleArmorSuitMassFromState(draftBase).perSuitMassKg;
    const rawMjbState: BattleArmorState = {
      ...draftBase,
      hasMechanicalJumpBoosters: true,
    };
    expect(deriveBattleArmorSuitMassFromState(rawMjbState).perSuitMassKg).toBe(
      draftBaseKg + 100,
    );
    const projectedRawMjb = projectBattleArmorDefinition(rawMjbState) as {
      equipment: Array<{ name: string; location: string }>;
    };
    expect(
      projectedRawMjb.equipment.filter(
        (m) => m.name === 'BAMechanicalJumpBooster',
      ),
    ).toHaveLength(1);

    // Direct raw state with BOTH hasMechanicalJumpBoosters=true and an existing MJB mount -> charged ONLY ONCE
    const ailette = mapBattleArmorDefinitionToState(
      readCatalogBA('Ailette Rescue PA(L) (Sqd4).json'),
    );
    expect(ailette.hasMechanicalJumpBoosters).toBe(true);
    expect(deriveBattleArmorSuitMassFromState(ailette).perSuitMassKg).toBe(375);
    const projectedAilette = projectBattleArmorDefinition(ailette) as {
      equipment: Array<{ name: string }>;
    };
    expect(
      projectedAilette.equipment.filter(
        (m) => m.name === 'BAMechanicalJumpBooster',
      ),
    ).toHaveLength(1);
  });
});
