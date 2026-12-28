import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { UnitState } from '@/unit-editor/unitState';

import { buildBattleMechPreviewProjection } from '@/components/customizer/preview/recordSheetPreview.logic';
import { restoreLibraryVersionToDraft } from '@/components/customizer/tabs/restoreLibraryVersionToDraft';
import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { adoptRosterUnitReference } from '@/lib/campaign/authority/campaignAdoptedUnitReference';
import {
  buildEditableMechProjectionInput,
  buildEditableMechBVInput,
  keptSourceCells,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { customCombatVersionReader } from '@/services/units/customCombatVersionReader';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  byPosition,
  draftBeforeFrameSlots,
  sourceOnly,
} from '@/services/units/unitLoaderService/__tests__/criticalSlotSave.test-support';
import { getCriticalSlotsForLocation } from '@/services/units/unitLoaderService/criticalSlotGrid';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { getVersionRepository } from '@/services/units/VersionRepository';
import { getUnitEditHistory } from '@/stores/unit/unitEditHistory';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { MechLocation } from '@/types/construction';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { getLocationsForConfig } from '@/types/construction/MechConfigurationSystem';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { getUnitLibraryFingerprint } from '@/unit-editor/unitEditSnapshot';
import { UNIT_TEMPLATES } from '@/unit-editor/unitTemplates';
import { getEditorMechWeightBreakdown } from '@/utils/construction/editorMechWeight';
import { calculateWalkMP } from '@/utils/construction/engineCalculations';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { JumpJetType } from '@/utils/construction/movementCalculations';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';
import { JUMP_JET_EQUIPMENT_IDS } from '@/utils/equipment/equipmentConstants';
import {
  getMechConstructionSelections,
  getMechValidationTonnage,
  projectMechValidation,
} from '@/utils/validation/mechValidationProjection';

import crewCells from '../../../../../e2e/fixtures/mech-crew-save-losses.json';
import {
  save as saveTab,
  writes,
  editor,
  openCanonical,
  reopen,
} from './unitLibraryIdentity.test-support';

function equipment(id: string) {
  const item = getEquipmentLookupService().getById(id);
  if (!item) throw new Error(`${id} missing from the catalog`);
  return item;
}

type Placement = {
  equipmentId: string;
  location?: string;
  slots?: readonly number[];
};
const sorted = (rows: readonly Placement[]) =>
  [...rows].sort((a, b) =>
    JSON.stringify(a).localeCompare(JSON.stringify(b), 'en'),
  );

/** Installed equipment by identity and placement; instance ids are per-session. */
function placements(state: UnitState) {
  return sorted(
    state.equipment.map((mount) => ({
      equipmentId: mount.equipmentId,
      location: mount.location,
      slots: mount.slots,
    })),
  );
}

async function save(tabId: string) {
  const outcome = await saveTab(tabId, 'WBR-1');
  if (outcome.kind !== 'saved') throw new Error(JSON.stringify(outcome));
  return outcome;
}

/** A new 50-ton design with two copies of one weapon in the left arm and one in the right torso. */
function createDesign() {
  const tabId = useTabManagerStore
    .getState()
    .createTab(UNIT_TEMPLATES.find((t) => t.tonnage === 50)!);
  const state = editor(tabId).getState();
  for (const location of [
    MechLocation.LEFT_ARM,
    MechLocation.LEFT_ARM,
    MechLocation.RIGHT_TORSO,
  ]) {
    const added = state.addEquipmentAtLocation(
      equipment('medium-laser'),
      location,
    );
    if (!added.success) throw new Error(added.error);
  }
  return tabId;
}

const ARM_PAIR = [
  { equipmentId: 'medium-laser', location: MechLocation.LEFT_ARM, slots: [4] },
  { equipmentId: 'medium-laser', location: MechLocation.LEFT_ARM, slots: [5] },
  {
    equipmentId: 'medium-laser',
    location: MechLocation.RIGHT_TORSO,
    slots: [0],
  },
];

it.each(['locust-lct-1l', 'commando-com-2d'])(
  'assigns the saved %s revision with the exact reopened installations',
  async (id) => {
    const tab = await openCanonical(id);
    const original = placements(editor(tab.id).getState());
    expect(original.length).toBeGreaterThan(0);
    await save(tab.id);
    const [entry] = await customUnitApiService.list();
    const state = editor(await reopen(entry.id)).getState();
    expect(placements(state)).toEqual(original);
    expect(state.armorAllocation).toEqual(
      editor(tab.id).getState().armorAllocation,
    );
    expect(state.bvContext?.types.era).toEqual(
      editor(tab.id).getState().bvContext?.types.era,
    );
    const result = adoptRosterUnitReference({
      projection: {
        unitId: 'copy-1',
        unitName: state.name,
        chassisVariant: state.model,
        unitSource: 'custom',
        unitRef: entry.id,
        sourceVersion: 1,
        readiness: 'Ready',
      },
      adoptedAt: '3025-01-01T00:00:00Z',
      resolveCustomUnit: getUnitRepository().getById,
      resolveCustomUnitVersion: getVersionRepository().getVersion,
    });
    if (result.kind !== 'adopted') throw new Error(result.reason);
    const assigned = result.reference.customization;
    expect(assigned?.criticalSlots).toEqual(
      state.bvContext?.source.criticalSlots,
    );
    expect(assigned?.equipment).toEqual(state.bvContext?.source.equipment);
  },
);

it.each([
  ['hachiwara-hca-6p', 'PPC Capacitor'],
  ['quasimodo-qsm-3d', 'Blue Shield Particle Field Damper'],
  ['daedalus-dad-4a', 'Supercharger'],
  ['ryoken-iii-xp-b', 'Supercharger (OMNIPOD)'],
])(
  'keeps read-only positions on %s through a role edit and resave',
  async (id, token) => {
    const tab = await openCanonical(id);
    const state = editor(tab.id).getState();
    const source = state.bvContext!.source.criticalSlots;
    const cells = (value: typeof source) =>
      Object.values(MechLocation).flatMap((location) =>
        (getCriticalSlotsForLocation(value, location) ?? []).flatMap(
          (entry, slot) =>
            entry === token || entry === 'Triple Strength Myomer'
              ? [`${location}:${slot}:${entry}`]
              : [],
        ),
      );
    const expected = cells(source);
    expect(expected.some((cell) => cell.endsWith(token))).toBe(true);
    state.setRole('Scout');
    await save(tab.id);
    const [entry] = await customUnitApiService.list();
    const one = await reopen(entry.id);
    expect(
      cells(editor(one).getState().bvContext!.source.criticalSlots),
    ).toEqual(expected);
    await save(one);
    expect(
      cells(
        editor(await reopen(entry.id)).getState().bvContext!.source
          .criticalSlots,
      ),
    ).toEqual(expected);
  },
);

function bvInput(state: UnitState) {
  return buildEditableMechBVInput(
    projectEditableMech(
      buildEditableMechProjectionInput(state),
      calculateWalkMP(state.engineRating, state.tonnage, state.cockpitType),
    ),
  );
}

it.each(['dasher-ii-4', 'caesar-ces-5d', 'quickdraw-qkd-8x'])(
  'keeps the BV inputs of %s equivalent through an unedited library save',
  async (id) => {
    const tab = await openCanonical(id);
    const before = bvInput(editor(tab.id).getState());
    await save(tab.id);
    const [entry] = await customUnitApiService.list();
    const after = bvInput(editor(await reopen(entry.id)).getState());
    const bv = (input: typeof before) => calculateUnitBV(input, input.id).bv;
    if (id === 'quickdraw-qkd-8x') {
      expect(
        getCriticalSlotsForLocation(
          after.criticalSlots,
          MechLocation.HEAD,
        )?.slice(2, 5),
      ).toEqual(['PPC (T)', 'PPC (T)', 'PPC (T)']);
    }
    expect(bv(after)).toBe(bv(before));
  },
);

it.each(Object.keys(crewCells.units) as (keyof typeof crewCells.units)[])(
  'retains all previously lost crew-design positions on %s',
  async (id) => {
    const tab = await openCanonical(id);
    const store = editor(tab.id);
    const expected = crewCells.units[id].entries;
    expect(store.getState().unrecoveredCriticalSlots).toEqual([]);
    expect(
      byPosition(sourceOnly(draftBeforeFrameSlots(store.getState()))),
    ).toEqual(byPosition(expected as IUnrecoveredCriticalSlot[]));
    await save(tab.id);
    const [entry] = await customUnitApiService.list();
    const saved = editor(await reopen(entry.id)).getState().bvContext!.source;
    for (const cell of expected)
      expect(saved.criticalSlots?.[cell.location]?.[cell.slot]).toBe(cell.text);
  },
);

it('refuses a frame change until its incompatible source markers are replaced', async () => {
  const tab = await openCanonical('triskelion-trk-4v');
  const store = editor(tab.id);
  store.setState(draftBeforeFrameSlots(store.getState()));
  store.getState().setTonnage(105);
  await expect(saveTab(tab.id, 'TRK-4V')).resolves.toMatchObject({
    kind: 'refused',
    reason: expect.stringContaining('layout'),
  });
  expect(writes).toEqual([]);
  store.getState().setInternalStructureType(InternalStructureType.STANDARD);
  store.getState().setArmorType(ArmorTypeEnum.STANDARD);
  await save(tab.id);
  const [entry] = await customUnitApiService.list();
  const saved = editor(await reopen(entry.id)).getState();
  expect(saved.tonnage).toBe(105);
  expect(saved.bvContext?.sourceOnlySlots ?? []).toEqual([]);
});

it('removes superseded structure markers without dropping other cells', async () => {
  const tab = await openCanonical('hachiwara-hca-6p');
  const state = editor(tab.id).getState();
  expect(
    Object.values(state.bvContext!.source.criticalSlots!).flat(),
  ).toContain('IS Endo Steel');
  state.setInternalStructureType(InternalStructureType.STANDARD);
  await save(tab.id);
  const [entry] = await customUnitApiService.list();
  const saved = editor(await reopen(entry.id)).getState();
  const tokens = Object.values(saved.bvContext!.source.criticalSlots!).flat();
  expect(tokens).not.toContain('IS Endo Steel');
  expect(tokens).toContain('PPC Capacitor');
});

it('refuses an edit that overlaps a read-only position', async () => {
  const tab = await openCanonical('hachiwara-hca-6p');
  const store = editor(tab.id);
  const state = store.getState();
  const item = state.equipment.find(
    (mount) => mount.isRemovable && mount.criticalSlots === 1,
  )!;
  state.updateEquipmentLocation(item.instanceId, MechLocation.LEFT_ARM, [5]);
  expect(store.getState().equipment).toEqual(state.equipment);
  // A stored draft can still hold such an overlap, so saving checks it too.
  store.setState({
    equipment: state.equipment.map((mount) =>
      mount.instanceId === item.instanceId
        ? { ...mount, location: MechLocation.LEFT_ARM, slots: [5] }
        : mount,
    ),
  });
  await expect(saveTab(tab.id, 'HCA-6P')).resolves.toMatchObject({
    kind: 'refused',
    reason: expect.stringContaining('PPC Capacitor at Left Arm, slot 6'),
  });
  expect(writes).toEqual([]);
});

type Store = ReturnType<typeof editor>;

const jetsOf = ({ equipment }: UnitState) =>
  equipment.filter((m) => JUMP_JET_EQUIPMENT_IDS.includes(m.equipmentId));
const lockedCells = (state: UnitState) =>
  keptSourceCells(state)
    .map(({ location, slot, text }) => `${location} ${slot} ${text}`)
    .toSorted();
const lockedJets = (state: UnitState) =>
  lockedCells(state).filter((cell) => /jump ?jet/i.test(cell));
const grid = ({ bvContext, configuration }: UnitState) =>
  getLocationsForConfig(configuration).map((location) => [
    location,
    getCriticalSlotsForLocation(bvContext!.source.criticalSlots, location),
  ]);
const jetCellCount = (state: UnitState) =>
  grid(state)
    .flatMap(([, cells]) => cells as (string | null)[])
    // A reopened design writes a jet's cell back by its catalog id.
    .filter((token) => token && /jump[ -]?jet/i.test(token)).length;

/** Weight and Battle Value as the customizer computes them. */
function figures(state: UnitState) {
  const selections = getMechConstructionSelections(state);
  const { weights } = getEditorMechWeightBreakdown(
    getMechValidationTonnage(state.tonnage),
    selections,
    selections.armorTonnage,
    selections.configuration,
  );
  return {
    weight: projectMechValidation(state, {
      totalStructuralWeight: weights.totalStructuralWeight,
      equipmentRegistryReady: true,
      equipmentCatalog: getEquipmentLookupService().getDesignEquipment(),
    }).allocatedWeight!,
    bv: buildBattleMechPreviewProjection(state).battleValue!,
  };
}

/** Puts every unplaced jet into the given free places, in order. */
function placeJets(
  store: Store,
  places: readonly (readonly [MechLocation, number])[],
) {
  const unplaced = jetsOf(store.getState()).filter((jet) => !jet.location);
  expect(unplaced.length).toBeLessThanOrEqual(places.length);
  unplaced.forEach((jet, i) => {
    const [location, slot] = places[i];
    store.getState().updateEquipmentLocation(jet.instanceId, location, [slot]);
  });
  expect(jetsOf(store.getState()).filter((jet) => !jet.location)).toEqual([]);
}

/** Saves, reopens from the library, and checks that nothing changed on the way. */
async function savedCopy(store: Store, tabId: string) {
  await save(tabId);
  const [entry] = await customUnitApiService.list();
  const edited = store.getState();
  const saved = editor(await reopen(entry.id)).getState();
  expect(saved.jumpMP).toBe(edited.jumpMP);
  expect(placements(saved)).toEqual(placements(edited));
  expect(figures(saved)).toEqual(figures(edited));
  return saved;
}

it.each([
  { id: 'tarantula-zph-1', jump: 8, lower: 5 },
  { id: 'shadow-hawk-shd-2h', jump: 3, lower: 1 },
])(
  'frees the original jets of $id when its jump MP changes',
  async ({ id, jump, lower }) => {
    const tab = await openCanonical(id);
    const store = editor(tab.id);
    const stock = store.getState();
    const places = keptSourceCells(stock).map(
      ({ location, slot }) => [location, slot] as const,
    );
    const original = figures(stock);
    expect(stock.jumpMP).toBe(jump);
    expect(places).toHaveLength(jump);

    const unchanged = await savedCopy(store, tab.id);
    expect(lockedCells(unchanged)).toEqual(lockedCells(stock));

    store.getState().setJumpMP(lower);
    expect(lockedJets(store.getState())).toEqual([]);
    expect(jetsOf(store.getState())).toHaveLength(lower);
    const down = await savedCopy(store, tab.id);
    expect(jetCellCount(down)).toBe(lower);
    // Each light jet weighs half a ton.
    expect(figures(down).weight).toBe(original.weight - (jump - lower) / 2);

    store.getState().setJumpMP(jump);
    const free = places.filter(
      ([location, slot]) =>
        !jetsOf(store.getState()).some(
          (jet) => jet.location === location && jet.slots?.includes(slot),
        ),
    );
    placeJets(store, free);
    const back = await savedCopy(store, tab.id);
    // A freed jet is saved by its catalog name, as on any new design.
    expect(
      JSON.parse(JSON.stringify(grid(back)).replaceAll(' (Light)', '')),
    ).toEqual(grid(unchanged));
    expect(figures(back)).toEqual(original);

    store.getState().setJumpMP(0);
    const grounded = await savedCopy(store, tab.id);
    expect(jetsOf(grounded)).toEqual([]);
    expect(jetCellCount(grounded)).toBe(0);
    expect(figures(grounded).weight).toBe(original.weight - jump / 2);
    expect(figures(grounded).bv).toBeLessThan(original.bv);
  },
);

it('lets a freed jet move, and a new one be added', async () => {
  const tab = await openCanonical('shadow-hawk-shd-2h');
  const store = editor(tab.id);
  const original = figures(store.getState());
  store.getState().setJumpMP(4);
  const moved = jetsOf(store.getState()).find(
    (jet) => jet.location === MechLocation.CENTER_TORSO,
  )!;
  store.getState().clearEquipmentLocation(moved.instanceId);
  placeJets(store, [
    [MechLocation.LEFT_LEG, 4],
    [MechLocation.RIGHT_LEG, 4],
  ]);
  const saved = await savedCopy(store, tab.id);
  expect(jetCellCount(saved)).toBe(4);
  expect(figures(saved).weight).toBe(original.weight + 0.5);
});

it('keeps other original equipment locked while the jets are free', async () => {
  const tab = await openCanonical('daedalus-dad-4a');
  const store = editor(tab.id);
  const stock = store.getState();
  const others = lockedCells(stock).filter(
    (cell) => !lockedJets(stock).includes(cell),
  );
  expect(others.length).toBeGreaterThan(0);
  store.getState().setJumpMP(5);
  expect(lockedCells(store.getState())).toEqual(others);
  const [jet] = jetsOf(store.getState());
  const [locked] = keptSourceCells(store.getState());
  store
    .getState()
    .updateEquipmentLocation(jet.instanceId, locked.location, [locked.slot]);
  expect(jetsOf(store.getState())[0]).toEqual(jet);
  const saved = await savedCopy(store, tab.id);
  expect(lockedCells(saved)).toEqual(expect.arrayContaining(others));
});

it('keeps freed improved jets improved', async () => {
  const tab = await openCanonical('zeus-x-zeu-x3');
  const store = editor(tab.id);
  const original = figures(store.getState());
  expect(store.getState().jumpMP).toBe(8);
  // Above the walk MP of 5, which only improved jets allow.
  store.getState().setJumpMP(7);
  const state = store.getState();
  expect(state.jumpMP).toBe(7);
  expect(state.jumpJetType).toBe(JumpJetType.IMPROVED);
  expect(jetsOf(state)).toHaveLength(7);
  expect(jetsOf(state).map((jet) => jet.slots?.length)).toEqual(
    Array(7).fill(2),
  );
  const saved = await savedCopy(store, tab.id);
  expect(jetCellCount(saved)).toBe(14);
  expect(figures(saved).weight).toBeLessThan(original.weight);
});

it('frees the jets when a lower walk MP removes some', async () => {
  const tab = await openCanonical('tarantula-zph-1');
  const store = editor(tab.id);
  // Walk 6, so at most 6 jets.
  store.getState().setEngineRating(150);
  expect(store.getState().jumpMP).toBe(6);
  expect(lockedJets(store.getState())).toEqual([]);
  expect(jetsOf(store.getState())).toHaveLength(6);
  expect(jetCellCount(await savedCopy(store, tab.id))).toBe(6);
});

it('leaves a freed jet unplaced where a new engine took its slot', async () => {
  const tab = await openCanonical('shadow-hawk-shd-2h');
  const store = editor(tab.id);
  store.getState().setEngineType(EngineType.XL_IS);
  store.getState().setJumpMP(2);
  const state = store.getState();
  expect(jetsOf(state)).toHaveLength(2);
  expect(
    getEquipmentSlotIssues(
      state.equipment,
      state.configuration,
      state.engineType,
      state.engineRating,
      state.gyroType,
      state.armActuators,
      state.cockpitType,
      state.tonnage,
    ).filter((issue) => !issue.message.endsWith('needs a location.')),
  ).toEqual([]);
});

const history = (store: Store) => getUnitEditHistory(store).getState();
const jetState = (state: UnitState) => ({
  jumpMP: state.jumpMP,
  jumpJetType: state.jumpJetType,
  locked: lockedCells(state),
  jets: jetsOf(state).map(({ location, slots }) => ({ location, slots })),
  figures: figures(state),
});
const versionBytes = async (libraryId: string, version: number) =>
  JSON.stringify(
    (await customUnitApiService.getVersion(libraryId, version))!.data,
  );

it.each<[string, ((store: Store) => void)[]]>([
  ['jump MP down', [(store) => store.getState().setJumpMP(1)]],
  ['jump MP up', [(store) => store.getState().setJumpMP(4)]],
  ['jump MP to 0', [(store) => store.getState().setJumpMP(0)]],
  ['a lower walk MP', [(store) => store.getState().setEngineRating(110)]],
  [
    'an engine change and then the jump MP',
    [
      (store) => store.getState().setEngineType(EngineType.COMPACT),
      (store) => store.getState().setJumpMP(2),
    ],
  ],
])('undoes and redoes %s with the original jets', async (_, edits) => {
  const tab = await openCanonical('shadow-hawk-shd-2h');
  const store = editor(tab.id);
  await save(tab.id);
  const [{ id }] = await customUnitApiService.list();
  const untouched = jetState(store.getState());
  edits.forEach((edit) => edit(store));
  const edited = jetState(store.getState());
  expect(edited.locked).not.toEqual(untouched.locked);

  edits.forEach(() => history(store).undo());
  expect(jetState(store.getState())).toEqual(untouched);
  expect(store.getState().isModified).toBe(false);
  await save(tab.id);
  expect(await versionBytes(id, 2)).toBe(await versionBytes(id, 1));

  edits.forEach(() => history(store).redo());
  expect(jetState(store.getState())).toEqual(edited);
  await savedCopy(store, tab.id);

  edits.forEach(() => history(store).undo());
  expect(jetState(store.getState())).toEqual(untouched);
});

it('keeps the jets when a version that holds them locked is restored', async () => {
  const tab = await openCanonical('shadow-hawk-shd-2h');
  const store = editor(tab.id);
  await save(tab.id);
  const [{ id }] = await customUnitApiService.list();
  const stock = figures(store.getState());
  store.getState().setJumpMP(1);
  await save(tab.id);

  await restoreLibraryVersionToDraft({
    store,
    draftId: tab.id,
    libraryId: id,
    version: 1,
  });
  expect(store.getState().jumpMP).toBe(3);
  const restored = await savedCopy(store, tab.id);
  expect(jetCellCount(restored)).toBe(3);
  expect(figures(restored)).toEqual(stock);

  history(store).undo();
  expect(store.getState().jumpMP).toBe(1);
  expect(jetCellCount(await savedCopy(store, tab.id))).toBe(1);
});

it('drops the locked jets when a version with freed ones is restored', async () => {
  const tab = await openCanonical('shadow-hawk-shd-2h');
  const store = editor(tab.id);
  store.getState().setJumpMP(1);
  await save(tab.id);
  const [{ id }] = await customUnitApiService.list();
  history(store).undo();
  await save(tab.id);

  await restoreLibraryVersionToDraft({
    store,
    draftId: tab.id,
    libraryId: id,
    version: 1,
  });
  expect(store.getState().jumpMP).toBe(1);
  expect(lockedJets(store.getState())).toEqual([]);
  expect(jetsOf(store.getState())).toHaveLength(1);
  expect(jetCellCount(await savedCopy(store, tab.id))).toBe(1);
});

it.each(['coyotl-a', 'hankyu-t'])(
  'keeps the freed pod jets of %s through Reset Chassis, as it keeps locked ones',
  async (unit) => {
    const tab = await openCanonical(unit);
    const store = editor(tab.id);
    const jump = store.getState().jumpMP;
    store.getState().setJumpMP(jump - 1);
    expect(jetsOf(store.getState()).some((j) => j.isOmniPodMounted)).toBe(true);
    const mounted = store.getState().equipment.length;

    store.getState().resetChassis();
    expect(store.getState().jumpMP).toBe(jump - 1);
    expect(jetsOf(store.getState())).toHaveLength(jump - 1);
    expect(store.getState().equipment.length).toBeLessThan(mounted);
    expect(jetCellCount(await savedCopy(store, tab.id))).toBe(jump - 1);
  },
);

it('refuses a second installation over a read-only enhancement', async () => {
  const tab = await openCanonical('daedalus-dad-4a');
  editor(tab.id).getState().setEnhancement(MovementEnhancementType.TSM);
  await expect(saveTab(tab.id, 'DAD-4A')).resolves.toMatchObject({
    kind: 'refused',
    reason: expect.stringContaining('enhancement'),
  });
  expect(writes).toEqual([]);
  expect(getUnitStore(tab.id)).toBeDefined();
});

describe('a player-created design', () => {
  it('keeps distinct copies of one weapon at their placements through save and a fresh reopen', async () => {
    const tabId = createDesign();
    const created = editor(tabId).getState();
    expect(placements(created)).toEqual(ARM_PAIR);

    const first = await save(tabId);
    expect(first.version).toBe(1);
    const [entry] = await customUnitApiService.list();
    const libraryId = entry.id;
    expect(libraryId).not.toBe(tabId);

    const reopenedId = await reopen(libraryId);
    expect(reopenedId).not.toBe(tabId);
    const reopened = editor(reopenedId).getState();
    expect(placements(reopened)).toEqual(ARM_PAIR);
    expect(new Set(reopened.equipment.map((m) => m.instanceId)).size).toBe(3);
    expect(reopened.librarySave).toMatchObject({ id: libraryId, version: 1 });
    // The receipt is the library identity; the unit is never its own original.
    expect(reopened.sourceDefinition).toBeUndefined();
    expect(reopened.isModified).toBe(false);
  });

  it('writes the same design on first save and unedited resave', async () => {
    const tabId = createDesign();
    await save(tabId);
    const [{ id: libraryId }] = await customUnitApiService.list();
    // Compare the actual library documents. Receipts also support older
    // drafts whose fingerprints omit implicit fixed cells.
    async function storedDesign() {
      const record = await customUnitApiService.getById(libraryId);
      if (!record) throw new Error('Saved design missing');
      const {
        currentVersion,
        createdAt,
        updatedAt,
        sourceDefinition,
        ...design
      } = record;
      return design;
    }
    const first = await storedDesign();
    await save(await reopen(libraryId));
    expect(await storedDesign()).toEqual(first);
    expect(first.criticalSlots).toMatchObject({
      [MechLocation.HEAD]: expect.arrayContaining(['Cockpit']),
      [MechLocation.CENTER_TORSO]: expect.arrayContaining(['Gyro']),
      [MechLocation.LEFT_LEG]: expect.arrayContaining(['Hip']),
      [MechLocation.RIGHT_LEG]: expect.arrayContaining(['Hip']),
    });
  });

  it('keeps a link to the selected copy through a move and two saves', async () => {
    const tabId = useTabManagerStore
      .getState()
      .createTab(UNIT_TEMPLATES.find((t) => t.tonnage === 50)!);
    const store = editor(tabId);
    for (const id of ['ac-5', 'ac-5-ammo', 'ac-5-ammo']) {
      const added = store
        .getState()
        .addEquipmentAtLocation(equipment(id), MechLocation.RIGHT_TORSO);
      if (!added.success) throw new Error(added.error);
    }
    const [weapon, first, second] = store.getState().equipment;
    expect(first.equipmentId).toBe(second.equipmentId);
    store.getState().linkAmmo(weapon.instanceId, second.instanceId);
    await save(tabId);
    const [{ id }] = await customUnitApiService.list();
    const reopenedId = await reopen(id);
    const reopened = editor(reopenedId).getState();
    const linked = reopened.equipment.find(
      (item) => item.instanceId === reopened.equipment[0].linkedAmmoId,
    );
    expect(linked?.slots).toEqual(second.slots);
    if (!linked) throw new Error('Missing link after reopen');
    reopened.updateEquipmentLocation(
      linked.instanceId,
      MechLocation.LEFT_TORSO,
      [0],
    );
    await save(reopenedId);
    const lastId = await reopen(id);
    const last = editor(lastId);
    const final = last.getState().equipment;
    expect(
      final.find((item) => item.instanceId === final[0].linkedAmmoId),
    ).toMatchObject({ location: MechLocation.LEFT_TORSO, slots: [0] });
    last.getState().removeEquipment(final[0].linkedAmmoId!);
    expect(last.getState().equipment[0].linkedAmmoId).toBeUndefined();
    await save(lastId);
    const remaining = editor(await reopen(id)).getState().equipment;
    expect(remaining).toHaveLength(2);
    expect(remaining[0].linkedAmmoId).toBeUndefined();
    expect(remaining[1].slots).toEqual(first.slots);
  });

  // Two fixed AC/5s: one linked to fixed ammo, one to pod ammo. Removing the
  // pod ammo and installing a new copy where it was must not retarget the
  // second weapon to that new copy on reopen, nor drop the first link.
  it.each(['clearAllEquipment', 'resetChassis'] as const)(
    'never retargets a fixed weapon to a re-added copy after %s removes its pod ammo',
    async (removal) => {
      const tabId = useTabManagerStore
        .getState()
        .createTab(UNIT_TEMPLATES.find((t) => t.tonnage === 50)!);
      for (const id of ['ac-5', 'ac-5', 'ac-5-ammo', 'ac-5-ammo']) {
        const added = editor(tabId)
          .getState()
          .addEquipmentAtLocation(equipment(id), MechLocation.RIGHT_TORSO);
        if (!added.success) throw new Error(added.error);
      }
      const [w1, w2, kept, pod] = editor(tabId).getState().equipment;
      editor(tabId).getState().linkAmmo(w1.instanceId, kept.instanceId);
      editor(tabId).getState().linkAmmo(w2.instanceId, pod.instanceId);
      await save(tabId);
      const [{ id }] = await customUnitApiService.list();

      const store = editor(await reopen(id));
      const linksBySlot = () => {
        const mounts = store.getState().equipment;
        return mounts
          .filter((item) => item.equipmentId === 'ac-5')
          .map((item) =>
            item.linkedAmmoId === undefined
              ? undefined
              : (mounts.find((m) => m.instanceId === item.linkedAmmoId)
                  ?.slots ?? `dangling ${item.linkedAmmoId}`),
          );
      };
      expect(linksBySlot()).toEqual([kept.slots, pod.slots]);
      const podAmmo = store
        .getState()
        .equipment.find((item) => item.slots?.[0] === pod.slots?.[0])!;
      store.getState().setIsOmni(true);
      store.getState().setEquipmentPodMounted(podAmmo.instanceId, true);
      store.getState()[removal]();
      expect(store.getState().equipment).toHaveLength(3);
      if (removal === 'clearAllEquipment')
        expect(linksBySlot()).toEqual([kept.slots, undefined]);

      const readded = store
        .getState()
        .addEquipmentAtLocation(
          equipment('ac-5-ammo'),
          MechLocation.RIGHT_TORSO,
        );
      if (!readded.success) throw new Error(readded.error);
      await save(store.getState().id);
      expect(
        (await customUnitApiService.getById(id))?.equipment?.filter(
          (item) =>
            item &&
            typeof item === 'object' &&
            'linkedAmmo' in item &&
            item.linkedAmmo !== undefined,
        ),
      ).toHaveLength(1);
      const final = editor(await reopen(id)).getState().equipment;
      expect(final).toHaveLength(4);
      const ac5 = final.filter((item) => item.equipmentId === 'ac-5');
      expect(
        final.find((m) => m.instanceId === ac5[0].linkedAmmoId)?.slots,
      ).toEqual(kept.slots);
      expect(ac5[1].linkedAmmoId).toBeUndefined();
    },
  );

  it('moves only the one copy an explicit edit moves', async () => {
    await save(createDesign());
    const [{ id: libraryId }] = await customUnitApiService.list();
    const tabId = await reopen(libraryId);
    const state = editor(tabId).getState();
    const second = state.equipment.find(
      (m) => m.location === MechLocation.LEFT_ARM && m.slots?.[0] === 5,
    )!;
    state.updateEquipmentLocation(
      second.instanceId,
      MechLocation.RIGHT_ARM,
      [4],
    );
    const edited = editor(tabId).getState();
    const expected = sorted([
      ARM_PAIR[0],
      ARM_PAIR[2],
      {
        equipmentId: 'medium-laser',
        location: MechLocation.RIGHT_ARM,
        slots: [4],
      },
    ]);
    expect(placements(edited)).toEqual(expected);

    expect((await save(tabId)).version).toBe(2);
    expect(await customUnitApiService.list()).toHaveLength(1);
    const assigned = await customUnitApiService.getVersion(libraryId, 1);
    expect(assigned?.data.id).toBe(libraryId);
    expect(assigned?.data.equipment).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          location: MechLocation.LEFT_ARM,
          slots: [5],
        }),
      ]),
    );

    const reopened = editor(await reopen(libraryId)).getState();
    expect(placements(reopened)).toEqual(expected);
    expect(getUnitLibraryFingerprint(reopened)).toBe(
      getUnitLibraryFingerprint(editor(tabId).getState()),
    );
    expect(reopened.librarySave).toMatchObject({ id: libraryId, version: 2 });
  });

  it('adapts the library revision through the real version route after a later save', async () => {
    await save(createDesign());
    const [{ id }] = await customUnitApiService.list();
    const state = editor(await reopen(id)).getState();
    const torso = state.equipment.find(
      (m) => m.location === MechLocation.RIGHT_TORSO,
    )!;
    state.removeEquipment(torso.instanceId);
    await save(state.id);

    for (const [revision, count] of [
      [1, 3],
      [2, 2],
    ] as const) {
      const adapted = await adaptUnit(
        id,
        {},
        customCombatVersionReader(revision),
      );
      expect(adapted?.customUnitDefinition?.id).toBe(id);
      expect(adapted?.customUnitDefinition?.equipment).toHaveLength(count);
    }
    await expect(
      adaptUnit(id, {}, customCombatVersionReader(3)),
    ).rejects.toThrow(/version 3/);
    for (const malformed of ['1x', '1.5', '9007199254740993']) {
      const response = await fetch(
        `/api/units/custom/${id}/versions/${malformed}`,
      );
      expect(response.status).toBe(400);
    }
    expect(writes).toEqual(['POST', 'PUT']);
  });

  it('keeps a removed copy removed and the library identity through reopen and an unedited resave', async () => {
    const createdId = createDesign();
    await save(createdId);
    const [{ id: libraryId }] = await customUnitApiService.list();
    const tabId = await reopen(libraryId);
    const torso = editor(tabId)
      .getState()
      .equipment.find((m) => m.location === MechLocation.RIGHT_TORSO)!;
    editor(tabId).getState().removeEquipment(torso.instanceId);
    const remaining = ARM_PAIR.slice(0, 2);
    expect(placements(editor(tabId).getState())).toEqual(remaining);
    expect((await save(tabId)).version).toBe(2);

    const againId = await reopen(libraryId);
    const again = editor(againId).getState();
    expect(placements(again)).toEqual(remaining);
    expect((await save(againId)).version).toBe(3);

    const units = await customUnitApiService.list();
    expect(units.map((unit) => unit.id)).toEqual([libraryId]);
    const stored = await customUnitApiService.getById(libraryId);
    expect(stored).toMatchObject({ id: libraryId, currentVersion: 3 });
    const final = editor(await reopen(libraryId)).getState();
    expect(placements(final)).toEqual(remaining);
    expect(final.librarySave).toMatchObject({ id: libraryId, version: 3 });
    expect(final.sourceDefinition).toBeUndefined();
    expect(stored?.sourceDefinition).toBeUndefined();
    for (const editorId of [createdId, tabId, againId, final.id])
      expect(JSON.stringify(stored)).not.toContain(editorId);
  });
});
