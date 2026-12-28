/** An engine change refits the heat sinks and the jump jets that depend on it. */
import fs from 'node:fs';

import { buildPreviewUnitConfig } from '@/components/customizer/tabs/PreviewTab.builders';
import { initializeEquipment } from '@/services/printing/__tests__/catalogRecordSheets.helpers';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { getUnitEditHistory } from '@/stores/unit/unitEditHistory';
import { createUnitStore } from '@/stores/unit/useUnitStore';
import { CockpitType } from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import {
  TechBaseComponent,
  TechBaseMode,
} from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { getEditorMechWeight } from '@/utils/construction/editorMechWeight';
import { calculateEngineRating } from '@/utils/construction/engineCalculations';
import { JumpJetType } from '@/utils/construction/movementCalculations';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

const newStore = () =>
  createUnitStore(
    createDefaultUnitState({
      name: 'Refit',
      tonnage: 50,
      walkMP: 5,
      techBase: TechBase.INNER_SPHERE,
    }),
  );
type Store = ReturnType<typeof newStore>;

const mounted = (store: Store, name: RegExp): number =>
  store.getState().equipment.filter((item) => name.test(item.name)).length;

describe('when the tech base of the engine alone changes', () => {
  const switchEngine = (store: Store, side: TechBase) =>
    store.getState().setComponentTechBase(TechBaseComponent.ENGINE, side);

  it('mounts the heat sinks the engine of that side does not hold', () => {
    const store = newStore();
    store.getState().setTechBaseMode(TechBaseMode.MIXED);
    store.getState().setEngineType(EngineType.ICE);
    switchEngine(store, TechBase.CLAN);
    store.getState().setEngineType(EngineType.STANDARD);
    expect(mounted(store, /heat sink/i)).toBe(0);

    switchEngine(store, TechBase.INNER_SPHERE);

    expect(store.getState().engineType).toBe(EngineType.ICE);
    expect(mounted(store, /heat sink/i)).toBe(10);
  });

  it('unmounts what the engine of that side displaces', () => {
    const store = newStore();
    store.getState().setTechBaseMode(TechBaseMode.MIXED);
    store.getState().setEngineType(EngineType.XL_IS);
    switchEngine(store, TechBase.CLAN);
    store.getState().setEngineType(EngineType.XL_CLAN);
    store.getState().setJumpMP(1);
    const [jet] = store.getState().equipment;
    // Slot 3 of a side torso is free beside a Clan XL engine, not an IS one.
    store
      .getState()
      .updateEquipmentLocation(jet!.instanceId, MechLocation.LEFT_TORSO, [2]);

    switchEngine(store, TechBase.INNER_SPHERE);

    expect(store.getState().engineType).toBe(EngineType.XL_IS);
    expect(store.getState().equipment[0]!.location).toBeUndefined();
  });
});

// MegaMek TestMek.java:140-154: walk MP, or run MP with improved jump jets.
describe.each([
  [JumpJetType.STANDARD, 5, 3],
  [JumpJetType.IMPROVED, 8, 5],
  [JumpJetType.PROTOTYPE_IMPROVED, 8, 5],
])('%s jump jets', (type, before, after) => {
  it('lose the jump MP a smaller engine does not allow', () => {
    const store = newStore();
    store.getState().setJumpJetType(type);
    store.getState().setJumpMP(before);
    expect(store.getState().jumpMP).toBe(before);

    store.getState().setEngineRating(150);

    expect(store.getState().jumpMP).toBe(after);
    expect(mounted(store, /jump jet/i)).toBe(after);
  });
});

it.each([JumpJetType.STANDARD, JumpJetType.PROTOTYPE_IMPROVED])(
  'mounted %s jump jets weigh what the new tonnage asks',
  (type) => {
    const store = newStore();
    store.getState().setTonnage(50);
    store.getState().setJumpJetType(type);
    store.getState().setJumpMP(3);
    const jets = () =>
      store
        .getState()
        .equipment.filter(({ name }) => /jump jet/i.test(name))
        .map(({ weight }) => weight);
    expect(jets()).toEqual([0.5, 0.5, 0.5]);

    store.getState().setTonnage(90);

    expect(jets()).toEqual([2, 2, 2]);
  },
);

it('keeps the jump MP and the placed jets when the engine still allows them', () => {
  const store = newStore();
  store.getState().setJumpMP(3);
  const jets = store
    .getState()
    .equipment.filter(({ name }) => /jump jet/i.test(name));

  store.getState().setEngineRating(300);

  expect(store.getState().jumpMP).toBe(3);
  expect(store.getState().equipment).toEqual(expect.arrayContaining(jets));
});

it('lowers the jump MP when a primitive cockpit lowers the walk', () => {
  const store = newStore();
  store.getState().setJumpMP(5);

  store.getState().setCockpitType(CockpitType.PRIMITIVE);

  expect(store.getState().jumpMP).toBe(4);
  expect(mounted(store, /jump jet/i)).toBe(4);
});

// A stock design names its jets only by its critical slots.
describe('the jump of a stock design', () => {
  const GRIFFIN = '5-civil-war/advanced/Griffin GRF-4R';
  const stockStore = (file: string): Store =>
    createUnitStore(
      unitLoaderService.mapToUnitState(
        parseUnit(
          JSON.parse(
            fs.readFileSync(
              `public/data/units/battlemechs/${file}.json`,
              'utf8',
            ),
          ),
        ),
        true,
      ),
    );
  const jumpOf = (store: Store) => {
    const state = store.getState();
    const { weights } = getEditorMechWeight(
      state.tonnage,
      state,
      state.armorTonnage,
      state.configuration,
    );
    return [state.jumpMP, weights.jumpJetWeight];
  };
  const setWalk = (store: Store, walk: number) => {
    const { tonnage, setEngineRating } = store.getState();
    setEngineRating(calculateEngineRating(tonnage, walk));
  };

  beforeAll(initializeEquipment);

  describe.each([
    ['improved jets', GRIFFIN, 9, 9],
    [
      'prototype improved jets',
      '3-succession-wars/standard/Super-Griffin GRF-2N-X',
      6,
      6,
    ],
  ])('with %s', (_jets, file, jumpMP, tons) => {
    it.each([
      [
        'engine rating',
        (s: Store) => s.getState().setEngineRating(s.getState().engineRating),
      ],
      [
        'cockpit',
        (s: Store) => s.getState().setCockpitType(s.getState().cockpitType),
      ],
      ['tonnage', (s: Store) => s.getState().setTonnage(s.getState().tonnage)],
    ])('stays when the same %s is set again', (_value, change) => {
      const store = stockStore(file);
      change(store);
      expect(jumpOf(store)).toEqual([jumpMP, tons]);
    });
  });

  it('drops prototype improved jets to the run MP and keeps their type', () => {
    const store = stockStore(
      '3-succession-wars/standard/Super-Griffin GRF-2N-X',
    );
    setWalk(store, 3);
    // Run 5: one critical slot and, as standard jets, one ton each.
    expect(jumpOf(store)).toEqual([5, 5]);
    const jets = store
      .getState()
      .equipment.filter(({ name }) => /jump jet/i.test(name));
    expect(
      jets.map(({ equipmentId, weight, criticalSlots }) => [
        equipmentId,
        weight,
        criticalSlots,
      ]),
    ).toEqual(Array(5).fill(['prototype-improved-jump-jet', 1, 1]));
    expect(store.getState().jumpJetType).toBe(JumpJetType.PROTOTYPE_IMPROVED);
  });

  it('stays with a faster engine', () => {
    const store = stockStore(GRIFFIN);
    setWalk(store, 7);
    expect(jumpOf(store)).toEqual([9, 9]);
  });

  it('drops to the run MP of a slower engine and stays improved', () => {
    const store = stockStore(GRIFFIN);
    setWalk(store, 5);
    expect(jumpOf(store)).toEqual([8, 8]);
    expect(store.getState().jumpJetType).toBe(JumpJetType.IMPROVED);
  });

  it('counts the jets, not the bonus of a partial wing', () => {
    const store = stockStore('6-dark-age/experimental/Jade Hawk JHK-03');
    setWalk(store, 3);
    expect(jumpOf(store)).toEqual([3, 3]);
  });

  // These two files state a jump MP with the wing's in it (Mek.java:2079-2086
  // counts the jets, :1854-1862 adds the wing; MekCostCalculator.java:113
  // prices the stated number).
  it.each([
    ["6-dark-age/experimental/Jackalope JLP-KW 'Wolpertinger'", 7, 5, 5],
    ['6-dark-age/experimental/Jade Hawk JHK-03', 4, 3, 3],
  ])('takes one jet off %s on a lower jump', (file, stated, jets, tons) => {
    const store = stockStore(file);
    const perJet = tons / jets;
    const written = (from: Store) =>
      serializeCustomUnitState(from.getState(), {
        id: 'custom-wing',
        chassis: from.getState().chassis,
        variant: 'Saved',
        era: Era.DARK_AGE,
      });
    const reopen = (from: Store) =>
      createUnitStore(
        unitLoaderService.mapToUnitState(parseUnit(written(from)), false),
      );
    expect(jumpOf(store)).toEqual([jets, tons]);
    expect(written(store).movement.jump).toBe(stated);
    expect(jumpOf(reopen(store))).toEqual([jets, tons]);
    // The sheet prints the jump with the wing's in it, as MegaMekLab does.
    const sheet = buildPreviewUnitConfig(store.getState(), 1, 2, undefined);
    expect(sheet.movement.jumpMP).toBe(stated);

    const history = getUnitEditHistory(store).getState();
    store.getState().setJumpMP(jets - 1);
    expect(jumpOf(store)).toEqual([jets - 1, tons - perJet]);
    expect(mounted(store, /jump jet/i)).toBe(jets - 1);
    expect(written(store).movement.jump).toBe(jets - 1);
    expect(jumpOf(reopen(store))).toEqual([jets - 1, tons - perJet]);

    history.undo();
    expect(jumpOf(store)).toEqual([jets, tons]);
    expect(written(store).movement.jump).toBe(stated);
  });
});

describe('MASC of a mixed design', () => {
  const clanMasc = () => {
    const store = newStore();
    store.getState().setTechBaseMode(TechBaseMode.MIXED);
    store
      .getState()
      .setComponentTechBase(TechBaseComponent.MOVEMENT, TechBase.CLAN);
    store.getState().setEnhancement(MovementEnhancementType.MASC);
    return store;
  };
  const mascId = (store: Store) =>
    store.getState().equipment.find(({ name }) => /masc/i.test(name))
      ?.equipmentId;

  it('is built for the side the movement gear is set to', () => {
    expect(mascId(clanMasc())).toBe('clan-masc');
  });

  it.each([
    ['engine type', (s: Store) => s.getState().setEngineType(EngineType.LIGHT)],
    ['engine rating', (s: Store) => s.getState().setEngineRating(200)],
    ['tonnage', (s: Store) => s.getState().setTonnage(60)],
    [
      'engine tech base',
      (s: Store) => {
        s.getState().setEngineType(EngineType.LIGHT);
        s.getState().setComponentTechBase(
          TechBaseComponent.ENGINE,
          TechBase.CLAN,
        );
      },
    ],
  ])('keeps its side through a change of %s', (_change, change) => {
    const store = clanMasc();
    change(store);
    expect(mascId(store)).toBe('clan-masc');
  });
});
