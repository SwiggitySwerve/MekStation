/** An engine change refits the heat sinks and the jump jets that depend on it. */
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
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { JumpJetType } from '@/utils/construction/movementCalculations';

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
