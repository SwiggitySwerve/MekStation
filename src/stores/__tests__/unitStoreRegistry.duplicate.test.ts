/**
 * BattleMech duplication numerical fidelity, identity isolation, and save-state separation.
 *
 * Pinned authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - MtfFile.java:335-341,1193,1239 (`original era:` / `originalBuildYear`, failed equipment)
 * - Entity.java:351,710,17365-17370,17917-17926 (`hasOriginalBuildYear`, `failedEquipmentList`)
 * - TestEntity.java:1612-1622 (`getIntroYearValidationYears`)
 * - Mek.java:1720-1734 (`calculateWalk`)
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getSavedHistoryDisabledReason } from '@/components/customizer/tabs/savedHistoryAccess';
import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  parseUnit,
  UnitLoaderService,
} from '@/services/units/unitLoaderService';
import { unitStateBV } from '@/services/units/unitLoaderService/__tests__/unitStateBV.helpers';
import { initializeUnitValidationRules } from '@/services/validation/initializeUnitValidation';
import { getUnitValidationOrchestrator } from '@/services/validation/UnitValidationOrchestrator';
import { getUnitEditHistory } from '@/stores/unit/unitEditHistory';
import {
  clearAllStores,
  createAndRegisterUnit,
  createUnitFromFullState,
  duplicateUnit,
  getUnitStore,
  hydrateOrCreateUnit,
  unregisterStore,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import {
  LAMMode,
  QuadVeeMode,
} from '@/types/construction/MechConfigurationSystem';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import {
  TechBaseComponent,
  TechBaseMode,
} from '@/types/construction/TechBaseConfiguration';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { MechConfiguration, UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  getUnitDraftFingerprint,
  getUnitLibraryFingerprint,
  recordUnitLibrarySave,
} from '@/unit-editor/unitEditSnapshot';
import { getUnitSaveState } from '@/unit-editor/unitSaveState';
import { type UnitState } from '@/unit-editor/unitState';
import { getEditorMechWeight } from '@/utils/construction/editorMechWeight';
import { calculateWalkMP } from '@/utils/construction/engineCalculations';
import { JumpJetType } from '@/utils/construction/movementCalculations';
import { resolveValidationYears } from '@/utils/construction/validationYear';
import { getEquipmentPayloadWeight } from '@/utils/equipment/equipmentWeightAccounting';
import { isValidUUID } from '@/utils/uuid';
import {
  getMechConstructionSelections,
  projectMechArmor,
  projectMechValidation,
  projectMechWeight,
} from '@/utils/validation/mechValidationProjection';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

const atlasJson = parseUnit(
  JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
      ),
      'utf8',
    ),
  ),
);

const aresJson = parseUnit(
  JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'public/data/units/battlemechs/6-dark-age/experimental/Ares ARS-V1 Zeus.json',
      ),
      'utf8',
    ),
  ),
);

function bvInputFor(state: UnitState) {
  const walkMP = calculateWalkMP(
    state.engineRating,
    state.tonnage,
    state.cockpitType,
  );
  return buildEditableMechBVInput(
    projectEditableMech(buildEditableMechProjectionInput(state), walkMP),
  );
}

function editorWeightFor(state: UnitState) {
  return getEditorMechWeight(
    state.tonnage,
    getMechConstructionSelections(state),
    state.armorTonnage,
    state.configuration,
  );
}

describe('duplicateUnit BattleMech fidelity and isolation', () => {
  beforeAll(async () => {
    const registry = getEquipmentRegistry();
    const outcome = await registry.initialize();
    if (outcome !== 'ready') {
      throw new Error(
        `EquipmentRegistry failed to initialize: ${registry.getError() ?? outcome}`,
      );
    }
    await getEquipmentLookupService().initialize();
    initializeUnitValidationRules();
  });

  beforeEach(() => {
    clearAllStores(true);
    localStorage.clear();
    useTabManagerStore.setState({
      tabs: [],
      activeTabId: null,
      isLoading: false,
      isNewTabModalOpen: false,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    clearAllStores(true);
  });

  it('preserves mass, armor, equipment, ammo links, BV inputs, and validation years for a real loaded and edited Mech', () => {
    const loader = new UnitLoaderService();
    const loaded = loader.mapToUnitState(
      {
        ...atlasJson,
        originalBuildYear: 2750,
      },
      true,
      { source: 'canonical', id: 'atlas-as7-d' },
    );
    const source = createUnitFromFullState(loaded);

    // Perform realistic editor edits before duplicating
    const initialState = source.getState();
    const ac20 = initialState.equipment.find(
      (item) => item.equipmentId === 'ac-20',
    );
    const ac20Ammo = initialState.equipment.find(
      (item) =>
        item.category === EquipmentCategory.AMMUNITION &&
        item.name.toLowerCase().includes('ac/20'),
    );
    expect(ac20).toBeDefined();
    expect(ac20Ammo).toBeDefined();

    source.getState().setYear(3050);
    source.getState().setLocationArmor(MechLocation.CENTER_TORSO, 45, 16);
    source.getState().setHeatSinkCount(21);
    source.getState().setRole('Juggernaut');
    source.getState().setClanName('Skull King');
    source.getState().updateFluff({
      overview: 'Field-refit Atlas',
      systemManufacturer: { engine: 'Vlar 300' },
    });
    source.getState().linkAmmo(ac20!.instanceId, ac20Ammo!.instanceId);

    const sourceState = source.getState();
    const duplicate = duplicateUnit(sourceState.id);
    expect(duplicate).not.toBeNull();
    const dupState = duplicate!.getState();

    // Name semantics preserved, chassis/model retained
    expect(dupState.name).toBe(`${sourceState.name} (Copy)`);
    expect(dupState.chassis).toBe('Atlas');
    expect(dupState.model).toBe('AS7-D');
    expect(dupState.clanName).toBe('Skull King');
    expect(dupState.role).toBe('Juggernaut');
    expect(dupState.fluff).toEqual(sourceState.fluff);

    // Validation years (TestEntity.java:1612-1622; Entity.java:17924-17926)
    expect(dupState.year).toBe(3050);
    expect(dupState.originalBuildYear).toBe(2750);
    expect(
      resolveValidationYears(dupState.year, dupState.originalBuildYear),
    ).toEqual([3050, 2750]);

    // Mass & weight breakdown fidelity
    const sourceWeight = editorWeightFor(sourceState);
    const dupWeight = editorWeightFor(dupState);
    expect(dupWeight).toEqual(sourceWeight);
    expect(sourceWeight.weights.totalStructuralWeight).toBeGreaterThan(0);
    expect(getEquipmentPayloadWeight(dupState.equipment)).toBe(
      getEquipmentPayloadWeight(sourceState.equipment),
    );
    expect(
      projectMechWeight(dupState, dupWeight.weights.totalStructuralWeight),
    ).toEqual(
      projectMechWeight(
        sourceState,
        sourceWeight.weights.totalStructuralWeight,
      ),
    );

    // Armor allocation & tonnage fidelity
    expect(dupState.armorType).toBe(sourceState.armorType);
    expect(dupState.armorTonnage).toBe(sourceState.armorTonnage);
    expect(dupState.armorAllocation).toEqual(sourceState.armorAllocation);
    expect(projectMechArmor(dupState)).toEqual(projectMechArmor(sourceState));

    // Equipment fidelity with remapped unique instanceIds & preserved linkedAmmoId
    expect(dupState.equipment).toHaveLength(sourceState.equipment.length);
    const sourceIds = new Set(sourceState.equipment.map((e) => e.instanceId));
    const dupIds = new Set(dupState.equipment.map((e) => e.instanceId));
    expect(dupIds.size).toBe(dupState.equipment.length);
    for (const id of dupIds) {
      expect(sourceIds.has(id)).toBe(false);
    }

    const dupAc20 = dupState.equipment.find(
      (item) => item.equipmentId === 'ac-20',
    );
    const dupAc20Ammo = dupState.equipment.find(
      (item) =>
        item.category === EquipmentCategory.AMMUNITION &&
        item.name.toLowerCase().includes('ac/20'),
    );
    expect(dupAc20?.linkedAmmoId).toBe(dupAc20Ammo?.instanceId);
    expect(dupAc20?.linkedAmmoId).not.toBe(ac20Ammo!.instanceId);

    // BV input and computed BV fidelity (including rear-mounted CT Medium Lasers via bvContext)
    expect(bvInputFor(dupState)).toEqual(bvInputFor(sourceState));
    expect(unitStateBV(dupState)).toEqual(unitStateBV(sourceState));

    // Validation projection & orchestrator parity
    const catalog = getEquipmentLookupService().getAllEquipment();
    const sourceProjected = projectMechValidation(sourceState, {
      equipmentRegistryReady: true,
      equipmentCatalog: catalog,
      totalStructuralWeight: sourceWeight.weights.totalStructuralWeight,
    });
    const dupProjected = projectMechValidation(dupState, {
      equipmentRegistryReady: true,
      equipmentCatalog: catalog,
      totalStructuralWeight: dupWeight.weights.totalStructuralWeight,
    });
    expect(dupProjected.introductionYear).toBe(3050);
    expect(dupProjected.originalBuildYear).toBe(2750);
    expect(dupProjected.allocatedWeight).toBe(sourceProjected.allocatedWeight);
    expect(dupProjected.totalArmorPoints).toBe(
      sourceProjected.totalArmorPoints,
    );
    const orchestrator = getUnitValidationOrchestrator();
    expect(orchestrator.validate(dupProjected).isValid).toBe(
      orchestrator.validate(sourceProjected).isValid,
    );
  });

  it('mints new identity and timestamps, drops stale receipts/provenance, and deep-clones all nested structures', () => {
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1_700_000_001_000);

    const loader = new UnitLoaderService();
    const loadedAres = loader.mapToUnitState(
      {
        ...aresJson,
        originalBuildYear: 3130,
      },
      true,
      { source: 'canonical', id: 'ares-ars-v1-zeus' },
    );
    const source = createUnitFromFullState(loadedAres);
    source.setState({
      engineType: EngineType.XL_CLAN,
      gyroType: GyroType.XL,
      heatSinkType: HeatSinkType.DOUBLE_CLAN,
      internalStructureType: InternalStructureType.ENDO_STEEL_CLAN,
      techBaseMode: TechBaseMode.MIXED,
      componentTechBases: {
        ...source.getState().componentTechBases,
        armor: TechBase.CLAN,
      },
      lamMode: LAMMode.AIRMECH,
      lamType: 'BIMODAL',
      quadVeeMode: QuadVeeMode.VEHICLE,
      isOmni: true,
      baseChassisHeatSinks: 12,
      rulesLevel: RulesLevel.EXPERIMENTAL,
      enhancement: MovementEnhancementType.MASC,
      jumpMP: 3,
      jumpJetType: JumpJetType.IMPROVED,
      crewSeats: [
        { slotIndex: 0, name: 'Cmdr Vance', gunnery: 3, piloting: 4 },
      ],
      armActuators: {
        [MechLocation.LEFT_ARM]: { lowerArm: true, hand: false },
      },
      frankenStructure: {
        type: 'STANDARD',
        locationTonnage: { LEFT_ARM: 100 },
        typeByLocation: { LEFT_ARM: 'STANDARD' },
      },
      fluff: {
        overview: 'Superheavy tripod',
        systemManufacturer: { armor: 'Durallex' },
      },
      unrecoveredCriticalSlots: [
        { location: MechLocation.LEFT_TORSO, slot: 11, text: 'Mystery Slot' },
      ],
      failedEquipment: ['ISUnknownProbe9999'],
      equipment: [
        ...source.getState().equipment,
        {
          instanceId: 'split-mount-src',
          equipmentId: 'ac-20',
          name: 'AC/20',
          category: EquipmentCategory.BALLISTIC_WEAPON,
          weight: 14,
          criticalSlots: 10,
          heat: 7,
          techBase: TechBase.INNER_SPHERE,
          location: MechLocation.RIGHT_ARM,
          slots: [4, 5, 6, 7],
          splitSlots: {
            location: MechLocation.RIGHT_TORSO,
            slots: [0, 1, 2, 3, 4, 5],
          },
          spreadSlots: [
            { location: MechLocation.RIGHT_ARM, slots: [4, 5] },
            { location: MechLocation.RIGHT_TORSO, slots: [0, 1] },
          ],
          isRearMounted: false,
          isRemovable: true,
          isOmniPodMounted: true,
        },
      ],
    });
    // Record a confirmed library save receipt on the source
    recordUnitLibrarySave(
      source,
      { id: 'custom-ares-lib', version: 4 },
      source.getState(),
    );
    expect(source.getState().isModified).toBe(false);
    expect(source.getState().librarySave?.id).toBe('custom-ares-lib');

    // Duplicate at a later timestamp with custom name
    nowSpy.mockReturnValue(1_700_000_099_000);
    const duplicate = duplicateUnit(source.getState().id, 'Ares Custom Copy');
    expect(duplicate).not.toBeNull();

    const sourceState = source.getState();
    const dupState = duplicate!.getState();

    // New identity, fresh timestamps, custom name semantics
    expect(isValidUUID(dupState.id)).toBe(true);
    expect(dupState.id).not.toBe(sourceState.id);
    expect(dupState.name).toBe('Ares Custom Copy');
    expect(dupState.createdAt).toBe(1_700_000_099_000);
    expect(dupState.lastModifiedAt).toBe(1_700_000_099_000);
    expect(dupState.createdAt).not.toBe(sourceState.createdAt);

    // No stale save receipts or canonical/library provenance; always modified draft
    expect(dupState.isModified).toBe(true);
    expect(dupState.librarySave).toBeUndefined();
    expect(dupState.sourceDefinition).toBeUndefined();

    // Special Mech fields and loader diagnostics preserved
    expect(dupState.configuration).toBe(MechConfiguration.TRIPOD);
    for (const field of [
      'tonnage',
      'techBase',
      'engineType',
      'gyroType',
      'heatSinkType',
      'internalStructureType',
      'techBaseMode',
    ] as const) {
      expect(dupState[field]).toBe(sourceState[field]);
    }
    expect(dupState.componentTechBases).toEqual(sourceState.componentTechBases);
    expect(dupState.lamMode).toBe(LAMMode.AIRMECH);
    expect(dupState.lamType).toBe('BIMODAL');
    expect(dupState.quadVeeMode).toBe(QuadVeeMode.VEHICLE);
    expect(dupState.isOmni).toBe(true);
    expect(dupState.baseChassisHeatSinks).toBe(12);
    expect(dupState.rulesLevel).toBe(RulesLevel.EXPERIMENTAL);
    expect(dupState.enhancement).toBe(MovementEnhancementType.MASC);
    expect(dupState.jumpMP).toBe(3);
    expect(dupState.jumpJetType).toBe(JumpJetType.IMPROVED);
    expect(dupState.originalBuildYear).toBe(3130);
    expect(dupState.crewSeats).toEqual(sourceState.crewSeats);
    expect(dupState.armActuators).toEqual(sourceState.armActuators);
    expect(dupState.unrecoveredCriticalSlots).toEqual(
      sourceState.unrecoveredCriticalSlots,
    );
    expect(dupState.failedEquipment).toEqual(['ISUnknownProbe9999']);

    // Failed equipment validation parity (VAL-UNIV-016; MtfFile.java:1193,1239; Entity.java:710)
    const dupProjected = projectMechValidation(dupState, {
      equipmentRegistryReady: true,
      equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
      totalStructuralWeight:
        editorWeightFor(dupState).weights.totalStructuralWeight,
    });
    expect(dupProjected.failedEquipment).toEqual(['ISUnknownProbe9999']);
    const valResult = getUnitValidationOrchestrator().validate(dupProjected);
    expect(
      valResult.results.some(
        (ruleResult) =>
          ruleResult.ruleId === 'VAL-UNIV-016' && !ruleResult.passed,
      ),
    ).toBe(true);

    // Deep-clone reference independence for every nested field
    expect(dupState.armorAllocation).not.toBe(sourceState.armorAllocation);
    expect(dupState.componentTechBases).not.toBe(
      sourceState.componentTechBases,
    );
    expect(dupState.selectionMemory).not.toBe(sourceState.selectionMemory);
    expect(dupState.selectionMemory.engine).not.toBe(
      sourceState.selectionMemory.engine,
    );
    expect(dupState.fluff).not.toBe(sourceState.fluff);
    expect(dupState.fluff?.systemManufacturer).not.toBe(
      sourceState.fluff?.systemManufacturer,
    );
    expect(dupState.crewSeats).not.toBe(sourceState.crewSeats);
    expect(dupState.crewSeats?.[0]).not.toBe(sourceState.crewSeats?.[0]);
    expect(dupState.armActuators).not.toBe(sourceState.armActuators);
    expect(dupState.armActuators?.[MechLocation.LEFT_ARM]).not.toBe(
      sourceState.armActuators?.[MechLocation.LEFT_ARM],
    );
    expect(dupState.frankenStructure).not.toBe(sourceState.frankenStructure);
    expect(dupState.frankenStructure?.locationTonnage).not.toBe(
      sourceState.frankenStructure?.locationTonnage,
    );
    expect(dupState.frankenStructure?.typeByLocation).not.toBe(
      sourceState.frankenStructure?.typeByLocation,
    );
    expect(dupState.bvContext).not.toBe(sourceState.bvContext);
    expect(dupState.bvContext?.source).not.toBe(sourceState.bvContext?.source);
    expect(dupState.bvContext?.source.criticalSlots).not.toBe(
      sourceState.bvContext?.source.criticalSlots,
    );
    expect(dupState.bvContext?.equipment).not.toBe(
      sourceState.bvContext?.equipment,
    );
    expect(dupState.bvContext?.types).not.toBe(sourceState.bvContext?.types);
    expect(dupState.unrecoveredCriticalSlots).not.toBe(
      sourceState.unrecoveredCriticalSlots,
    );
    expect(dupState.unrecoveredCriticalSlots?.[0]).not.toBe(
      sourceState.unrecoveredCriticalSlots?.[0],
    );
    expect(dupState.failedEquipment).not.toBe(sourceState.failedEquipment);

    const srcSplit = sourceState.equipment.find(
      (item) => item.instanceId === 'split-mount-src',
    );
    const dupSplit = dupState.equipment.find(
      (item) => item.splitSlots !== undefined,
    );
    expect(dupSplit).toBeDefined();
    expect(dupSplit!.instanceId).not.toBe(srcSplit!.instanceId);
    expect(dupSplit!.slots).toEqual(srcSplit!.slots);
    expect(dupSplit!.slots).not.toBe(srcSplit!.slots);
    expect(dupSplit!.splitSlots).toEqual(srcSplit!.splitSlots);
    expect(dupSplit!.splitSlots).not.toBe(srcSplit!.splitSlots);
    expect(dupSplit!.splitSlots?.slots).not.toBe(srcSplit!.splitSlots?.slots);
    expect(dupSplit!.spreadSlots).toEqual(srcSplit!.spreadSlots);
    expect(dupSplit!.spreadSlots).not.toBe(srcSplit!.spreadSlots);
    expect(dupSplit!.spreadSlots?.[0]).not.toBe(srcSplit!.spreadSlots?.[0]);
    expect(dupSplit!.spreadSlots?.[0]?.slots).not.toBe(
      srcSplit!.spreadSlots?.[0]?.slots,
    );

    // Initial draft persisted independently in localStorage for reload recovery
    const savedDupDraft = localStorage.getItem(`megamek-unit-${dupState.id}`);
    expect(savedDupDraft).not.toBeNull();
    unregisterStore(dupState.id);
    const hydrated = hydrateOrCreateUnit(dupState.id, {
      name: 'Fallback',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    expect(hydrated.getState().year).toBe(dupState.year);
    expect(hydrated.getState().originalBuildYear).toBe(3130);
    expect(hydrated.getState().equipment).toHaveLength(
      dupState.equipment.length,
    );
  });

  it('keeps source and duplicate edits and undo histories completely independent', () => {
    const loader = new UnitLoaderService();
    const loaded = loader.mapToUnitState(atlasJson, true, {
      source: 'canonical',
      id: 'atlas-as7-d',
    });
    const source = createUnitFromFullState(loaded);
    source.getState().setYear(3049);
    expect(getUnitEditHistory(source).getState().canUndo).toBe(true);

    const beforeBV = unitStateBV(source.getState()).bv;
    const beforeEquipmentCount = source.getState().equipment.length;
    const beforeOverview = source.getState().fluff?.overview;

    const duplicate = duplicateUnit(source.getState().id)!;
    // Duplicate starts with a fresh edit history (does not inherit source's undo stack)
    expect(getUnitEditHistory(duplicate).getState().canUndo).toBe(false);
    expect(duplicate.getState().equipment).toHaveLength(beforeEquipmentCount);

    // Edit duplicate heavily
    duplicate.getState().setYear(3145);
    duplicate.getState().setEngineType(EngineType.XL_IS);
    duplicate.getState().setLocationArmor(MechLocation.HEAD, 5);
    duplicate
      .getState()
      .removeEquipment(duplicate.getState().equipment[0].instanceId);
    duplicate.getState().setTechBaseMode(TechBaseMode.MIXED);
    duplicate
      .getState()
      .setComponentTechBase(TechBaseComponent.ARMOR, TechBase.CLAN);
    duplicate.getState().updateFluff({ overview: 'Duplicate-only fluff' });

    // Source must be completely unaffected
    expect(source.getState().year).toBe(3049);
    expect(source.getState().engineType).toBe(EngineType.STANDARD);
    expect(source.getState().armorAllocation[MechLocation.HEAD]).toBe(9);
    expect(source.getState().equipment).toHaveLength(beforeEquipmentCount);
    expect(source.getState().techBaseMode).toBe(TechBaseMode.INNER_SPHERE);
    expect(source.getState().fluff?.overview).toBe(beforeOverview);
    expect(unitStateBV(source.getState()).bv).toBe(beforeBV);

    // Edit source in the other direction; duplicate must stay unaffected
    const dupHeadBefore =
      duplicate.getState().armorAllocation[MechLocation.HEAD];
    const dupEquipCountBefore = duplicate.getState().equipment.length;
    const dupYearBefore = duplicate.getState().year;

    source.getState().setYear(2800);
    source.getState().setLocationArmor(MechLocation.HEAD, 6);
    source
      .getState()
      .removeEquipment(source.getState().equipment[0].instanceId);

    expect(duplicate.getState().year).toBe(dupYearBefore);
    expect(duplicate.getState().armorAllocation[MechLocation.HEAD]).toBe(
      dupHeadBefore,
    );
    expect(duplicate.getState().equipment).toHaveLength(dupEquipCountBefore);

    // Undoing on duplicate never touches source
    getUnitEditHistory(duplicate).getState().undo();
    expect(source.getState().year).toBe(2800);
    expect(source.getState().armorAllocation[MechLocation.HEAD]).toBe(6);
  });

  it('distinguishes a duplicate draft from both a loaded canonical design and a Save-As library record', () => {
    const loader = new UnitLoaderService();
    const canonicalLoaded = loader.mapToUnitState(atlasJson, true, {
      source: 'canonical',
      id: 'atlas-as7-d',
    });
    const canonicalStore = createUnitFromFullState(canonicalLoaded);

    // Canonical loaded state
    const canonicalState = canonicalStore.getState();
    expect(canonicalState.isModified).toBe(false);
    expect(canonicalState.sourceDefinition).toEqual({
      source: 'canonical',
      id: 'atlas-as7-d',
    });
    expect(canonicalState.librarySave).toBeUndefined();

    // Duplicate of canonical design is an unsaved working draft without canonical provenance
    const dupOfCanonical = duplicateUnit(canonicalState.id)!;
    const dupCanonicalState = dupOfCanonical.getState();
    expect(dupCanonicalState.id).not.toBe(canonicalState.id);
    expect(dupCanonicalState.name).toBe('Atlas AS7-D (Copy)');
    expect(dupCanonicalState.isModified).toBe(true);
    expect(dupCanonicalState.sourceDefinition).toBeUndefined();
    expect(dupCanonicalState.librarySave).toBeUndefined();
    expect(unitStateBV(dupCanonicalState)).toEqual(unitStateBV(canonicalState));

    // Simulate Save-As on the canonical store: same store ID, confirmed librarySave receipt, clean state
    canonicalStore.setState({
      chassis: 'Atlas',
      model: 'AS7-D-Custom',
      name: 'Atlas AS7-D-Custom',
    });
    recordUnitLibrarySave(
      canonicalStore,
      { id: 'lib-atlas-custom-1', version: 1 },
      canonicalStore.getState(),
    );
    const savedState = canonicalStore.getState();
    const savedStatus = getUnitSaveState(
      savedState,
      getUnitLibraryFingerprint(savedState),
      getUnitDraftFingerprint(savedState),
      'saved',
    );
    expect(savedStatus.modification).toBe('clean');
    expect(savedStatus.library.state).toBe('matched');
    expect(
      getSavedHistoryDisabledReason({
        id: savedState.id,
        unitType: UnitType.BATTLEMECH,
      }),
    ).toBeNull();

    // Duplicating that saved custom unit produces a separate unsaved draft with no library receipt
    const dupOfSaved = duplicateUnit(savedState.id)!;
    const dupSavedState = dupOfSaved.getState();
    expect(dupSavedState.id).not.toBe(savedState.id);
    expect(dupSavedState.name).toBe('Atlas AS7-D-Custom (Copy)');
    expect(dupSavedState.librarySave).toBeUndefined();
    expect(dupSavedState.sourceDefinition).toBeUndefined();
    expect(dupSavedState.isModified).toBe(true);

    const dupStatus = getUnitSaveState(
      dupSavedState,
      getUnitLibraryFingerprint(dupSavedState),
      getUnitDraftFingerprint(dupSavedState),
      'saved',
    );
    expect(dupStatus.modification).toBe('modified');
    expect(dupStatus.library.state).toBe('none');
    expect(
      getSavedHistoryDisabledReason({
        id: dupSavedState.id,
        unitType: UnitType.BATTLEMECH,
      }),
    ).toBe('Save this unit to the library before viewing history.');

    // Design construction fingerprint still matches the saved design (numerical fidelity without stale receipt)
    expect(getUnitLibraryFingerprint(dupSavedState)).toBe(
      getUnitLibraryFingerprint(savedState),
    );
  });

  it('preserves full Mech fidelity through useTabManagerStore.duplicateTab', () => {
    const loader = new UnitLoaderService();
    const loaded = loader.mapToUnitState(
      {
        ...atlasJson,
        originalBuildYear: 2750,
      },
      true,
      { source: 'canonical', id: 'atlas-as7-d' },
    );
    const source = createUnitFromFullState(loaded);
    const sourceState = source.getState();

    useTabManagerStore.getState().addTab({
      id: sourceState.id,
      name: sourceState.name,
      tonnage: sourceState.tonnage,
      techBase: sourceState.techBase,
      unitType: sourceState.unitType,
    });

    const dupTabId = useTabManagerStore.getState().duplicateTab(sourceState.id);
    expect(dupTabId).not.toBeNull();
    expect(dupTabId).not.toBe(sourceState.id);

    const dupStore = getUnitStore(dupTabId!);
    expect(dupStore).toBeDefined();
    const dupState = dupStore!.getState();
    expect(dupState.year).toBe(2755);
    expect(dupState.originalBuildYear).toBe(2750);
    expect(dupState.equipment).toHaveLength(sourceState.equipment.length);
    expect(dupState.armorAllocation).toEqual(sourceState.armorAllocation);
    expect(unitStateBV(dupState)).toEqual(unitStateBV(sourceState));
  });

  it('drops dangling linkedAmmoId instead of leaking a foreign instanceId', () => {
    const source = createAndRegisterUnit({
      name: 'Dangling Test',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    });
    source.setState({
      equipment: [
        {
          instanceId: 'weapon-src-1',
          equipmentId: 'ac-20',
          name: 'AC/20',
          category: EquipmentCategory.BALLISTIC_WEAPON,
          weight: 14,
          criticalSlots: 10,
          heat: 7,
          techBase: TechBase.INNER_SPHERE,
          location: MechLocation.RIGHT_TORSO,
          slots: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
          isRearMounted: false,
          linkedAmmoId: 'foreign-ammo-id-not-in-unit',
          isRemovable: true,
          isOmniPodMounted: false,
        },
      ],
    });

    const duplicate = duplicateUnit(source.getState().id)!;
    expect(duplicate.getState().equipment).toHaveLength(1);
    expect(duplicate.getState().equipment[0].instanceId).not.toBe(
      'weapon-src-1',
    );
    expect(duplicate.getState().equipment[0].linkedAmmoId).toBeUndefined();
  });
});
