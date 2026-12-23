import { render } from '@testing-library/react';
import React from 'react';

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { AerospaceStatusBar } from '@/components/customizer/aerospace/AerospaceStatusBar';
import { createAerospaceHandler } from '@/services/units/handlers/AerospaceUnitHandler';
import { createConventionalFighterHandler } from '@/services/units/handlers/ConventionalFighterUnitHandler';
import { createDropShipHandler } from '@/services/units/handlers/DropShipUnitHandler';
import { FixedWingSupportUnitHandler } from '@/services/units/handlers/FixedWingSupportUnitHandler';
import { createJumpShipHandler } from '@/services/units/handlers/JumpShipUnitHandler';
import { createSmallCraftHandler } from '@/services/units/handlers/SmallCraftUnitHandler';
import { createSpaceStationHandler } from '@/services/units/handlers/SpaceStationUnitHandler';
import { createWarShipHandler } from '@/services/units/handlers/WarShipUnitHandler';
import { mapRawIndexEntry } from '@/services/units/unitIndexMapper';
import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import {
  AerospaceStoreContext,
  createAerospaceStore,
} from '@/stores/useAerospaceStore';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { Era } from '@/types/temporal/Era';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

function makeBlk(overrides: Partial<IBlkDocument>): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'Aero',
    mappedUnitType: UnitType.AEROSPACE,
    name: 'Test',
    model: 'MK-1',
    year: 3050,
    type: 'IS Level 2',
    tonnage: 50,
    safeThrust: 5,
    fuel: 400,
    structuralIntegrity: 5,
    heatsinks: 10,
    sinkType: 0,
    engineType: 0,
    armorType: 0,
    armor: [20, 15, 15, 10],
    equipmentByLocation: {},
    rawTags: {},
    ...overrides,
  };
}

describe('aerospace weight class parity (pinned MegaMek 48fcb2f64 EntityWeightClass)', () => {
  const fighterEdges: readonly (readonly [number, WeightClass])[] = [
    [5, WeightClass.LIGHT],
    [45, WeightClass.LIGHT],
    [46, WeightClass.MEDIUM],
    [50, WeightClass.MEDIUM],
    [70, WeightClass.MEDIUM],
    [71, WeightClass.HEAVY],
    [90, WeightClass.HEAVY],
    [100, WeightClass.HEAVY],
  ];

  it.each(fighterEdges)(
    'createDefaultAerospaceState derives %s t fighter as %s',
    (tonnage, expected) => {
      const state = createDefaultAerospaceState({
        name: `Test Fighter ${tonnage}`,
        tonnage,
        techBase: TechBase.INNER_SPHERE,
      });
      expect(state.weightClass).toBe(expected);
    },
  );

  it.each(fighterEdges)(
    'store setTonnage(%s) derives fighter weightClass %s',
    (tonnage, expected) => {
      const store = createAerospaceStore(
        createDefaultAerospaceState({
          name: 'Test Fighter',
          tonnage: 20,
          techBase: TechBase.INNER_SPHERE,
        }),
      );
      store.getState().setTonnage(tonnage);
      expect(store.getState().weightClass).toBe(expected);
    },
  );

  it('derives FixedWingSupport and SmallCraft classes in store and on subType switch', () => {
    const fwsSmall = createDefaultAerospaceState({
      name: 'Boomerang',
      tonnage: 4.999,
      techBase: TechBase.INNER_SPHERE,
      isConventional: true,
      isFixedWingSupport: true,
    });
    expect(fwsSmall.weightClass).toBe(WeightClass.SMALL_SUPPORT);

    const fwsStore = createAerospaceStore(fwsSmall);
    fwsStore.getState().setTonnage(5);
    expect(fwsStore.getState().weightClass).toBe(WeightClass.MEDIUM_SUPPORT);
    fwsStore.getState().setTonnage(100);
    expect(fwsStore.getState().weightClass).toBe(WeightClass.MEDIUM_SUPPORT);
    fwsStore.getState().setTonnage(100.5);
    expect(fwsStore.getState().weightClass).toBe(WeightClass.LARGE_SUPPORT);

    const sc = createDefaultAerospaceState({
      name: 'Escape Pod',
      tonnage: 5,
      techBase: TechBase.INNER_SPHERE,
      isSmallCraft: true,
    });
    expect(sc.weightClass).toBe(WeightClass.SMALL_CRAFT);

    const fighterStore = createAerospaceStore(
      createDefaultAerospaceState({
        name: 'Switch Test',
        tonnage: 100,
        techBase: TechBase.INNER_SPHERE,
      }),
    );
    expect(fighterStore.getState().weightClass).toBe(WeightClass.HEAVY);
    fighterStore.getState().setAerospaceSubType(AerospaceSubType.SMALL_CRAFT);
    expect(fighterStore.getState().weightClass).toBe(WeightClass.SMALL_CRAFT);
  });

  it('status bar renders derived pinned weight class in full and compact modes', () => {
    const store = createAerospaceStore(
      createDefaultAerospaceState({
        name: 'Chippewa CHP-W5',
        tonnage: 90,
        techBase: TechBase.INNER_SPHERE,
      }),
    );
    const full = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceStatusBar />
      </AerospaceStoreContext.Provider>,
    );
    expect(full.container.textContent).toContain('Heavy');
    expect(full.container.textContent).not.toContain('Assault');
    full.unmount();

    const compact = render(
      <AerospaceStoreContext.Provider value={store}>
        <AerospaceStatusBar compact />
      </AerospaceStoreContext.Provider>,
    );
    expect(compact.container.textContent).toContain('Heavy');
    expect(compact.container.textContent).not.toContain('Assault');
    compact.unmount();

    const scStore = createAerospaceStore(
      createDefaultAerospaceState({
        name: 'Aquarius Escort',
        tonnage: 200,
        techBase: TechBase.INNER_SPHERE,
        isSmallCraft: true,
      }),
    );
    const scView = render(
      <AerospaceStoreContext.Provider value={scStore}>
        <AerospaceStatusBar />
      </AerospaceStoreContext.Provider>,
    );
    expect(scView.container.textContent).toContain('Small Craft');
    scView.unmount();

    const fwsStore = createAerospaceStore(
      createDefaultAerospaceState({
        name: 'Caravan',
        tonnage: 200,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      }),
    );
    const fwsView = render(
      <AerospaceStoreContext.Provider value={fwsStore}>
        <AerospaceStatusBar />
      </AerospaceStoreContext.Provider>,
    );
    expect(fwsView.container.textContent).toContain('Large Support Vehicle');
    fwsView.unmount();
  });

  it('reopened aerospace save ignores stale aerospaceEditor.weightClass and writes derived class on save', () => {
    const base = createDefaultAerospaceState({
      name: 'Chippewa CHP-W5',
      tonnage: 90,
      techBase: TechBase.INNER_SPHERE,
    });
    const definition = {
      schemaVersion: '1.0.0',
      id: 'chippewa-chp-w5',
      chassis: 'Chippewa',
      model: 'CHP-W5',
      unitType: 'Aerospace',
      subType: 'AerospaceFighter',
      techBase: 'INNER_SPHERE',
      rulesLevel: 'STANDARD',
      era: 'STAR_LEAGUE',
      year: 2584,
      tonnage: 90,
      motionType: 'AERODYNE',
      movement: { safeThrust: 5, maxThrust: 8 },
      fuel: 400,
      structuralIntegrity: 9,
      engine: { type: 'FUSION' },
      heatSinks: { type: 'SINGLE', count: 25 },
      cockpit: 'STANDARD',
      armor: {
        type: 'STANDARD',
        byArc: { NOSE: 43, LEFT_WING: 24, RIGHT_WING: 24, AFT: 29 },
      },
      equipment: [],
      aerospaceEditor: {
        name: 'Chippewa CHP-W5',
        weightClass: WeightClass.ASSAULT,
        isFixedWingSupport: false,
        engineType: base.engineType,
        aerospaceEngineType: base.aerospaceEngineType,
        engineRating: 450,
        fuelTons: 5,
        structuralIntegrity: 9,
        heatSinkPool: 25,
        armorTonnage: 7.5,
        hasReinforcedCockpit: false,
        hasEjectionSeat: true,
        crew: null,
        bays: [],
        mounts: [],
      },
    } as unknown as AerospaceDefinition;

    const reopened = mapAerospaceDefinitionToState(definition);
    expect(reopened.weightClass).toBe(WeightClass.HEAVY);

    const saved = serializeCustomAerospaceState(reopened, {
      id: 'chippewa-chp-w5',
      chassis: 'Chippewa',
      variant: 'CHP-W5',
      era: Era.STAR_LEAGUE,
    });
    expect(saved.aerospaceEditor.weightClass).toBe(WeightClass.HEAVY);
  });

  it('all aerospace and capital BLK handlers derive weightClass from the single owner', () => {
    const aeroHandler = createAerospaceHandler();
    expect(
      aeroHandler.parse(makeBlk({ tonnage: 45 })).data?.unit.weightClass,
    ).toBe(WeightClass.LIGHT);
    expect(
      aeroHandler.parse(makeBlk({ tonnage: 70 })).data?.unit.weightClass,
    ).toBe(WeightClass.MEDIUM);
    expect(
      aeroHandler.parse(makeBlk({ tonnage: 100 })).data?.unit.weightClass,
    ).toBe(WeightClass.HEAVY);

    const cfHandler = createConventionalFighterHandler();
    expect(
      cfHandler.parse(
        makeBlk({
          unitType: 'ConvFighter',
          mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
          tonnage: 50,
        }),
      ).data?.unit.weightClass,
    ).toBe(WeightClass.MEDIUM);

    const fwsHandler = new FixedWingSupportUnitHandler();
    expect(
      fwsHandler.parse(
        makeBlk({
          unitType: 'FixedWingSupport',
          mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
          tonnage: 4.999,
        }),
      ).data?.unit.weightClass,
    ).toBe(WeightClass.SMALL_SUPPORT);
    expect(
      fwsHandler.parse(
        makeBlk({
          unitType: 'FixedWingSupport',
          mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
          tonnage: 100,
        }),
      ).data?.unit.weightClass,
    ).toBe(WeightClass.MEDIUM_SUPPORT);
    expect(
      fwsHandler.parse(
        makeBlk({
          unitType: 'FixedWingSupport',
          mappedUnitType: UnitType.CONVENTIONAL_FIGHTER,
          tonnage: 130,
        }),
      ).data?.unit.weightClass,
    ).toBe(WeightClass.LARGE_SUPPORT);

    const scHandler = createSmallCraftHandler();
    expect(
      scHandler.parse(
        makeBlk({
          unitType: 'SmallCraft',
          mappedUnitType: UnitType.SMALL_CRAFT,
          tonnage: 150,
        }),
      ).data?.unit.weightClass,
    ).toBe(WeightClass.SMALL_CRAFT);

    const dsHandler = createDropShipHandler();
    expect(
      dsHandler.parse(
        makeBlk({
          unitType: 'Dropship',
          mappedUnitType: UnitType.DROPSHIP,
          tonnage: 2499,
        }),
      ).data?.unit.weightClass,
    ).toBe(WeightClass.SMALL_DROPSHIP);
    expect(
      dsHandler.parse(
        makeBlk({
          unitType: 'Dropship',
          mappedUnitType: UnitType.DROPSHIP,
          tonnage: 3600,
        }),
      ).data?.unit.weightClass,
    ).toBe(WeightClass.MEDIUM_DROPSHIP);
    expect(
      dsHandler.parse(
        makeBlk({
          unitType: 'Dropship',
          mappedUnitType: UnitType.DROPSHIP,
          tonnage: 10000,
        }),
      ).data?.unit.weightClass,
    ).toBe(WeightClass.LARGE_DROPSHIP);

    const jsHandler = createJumpShipHandler();
    expect(
      jsHandler.parse(
        makeBlk({
          unitType: 'Jumpship',
          mappedUnitType: UnitType.JUMPSHIP,
          tonnage: 150000,
          safeThrust: 0,
          armor: [10, 10, 10, 10, 10, 10],
          crew: 20,
          rawTags: { jumpship_type: '0', kf_core: '0' },
        }),
      ).data?.unit.weightClass,
    ).toBe(WeightClass.SMALL_CAPITAL);
    const wsHandler = createWarShipHandler();
    expect(
      wsHandler.parse(
        makeBlk({
          unitType: 'Warship',
          mappedUnitType: UnitType.WARSHIP,
          tonnage: 800000,
          safeThrust: 2,
          armor: [10, 10, 10, 10, 10, 10],
          crew: 100,
          rawTags: { kf_core: '1' },
        }),
      ).data?.unit.weightClass,
    ).toBe(WeightClass.LARGE_CAPITAL);
    const ssHandler = createSpaceStationHandler();
    expect(
      ssHandler.parse(
        makeBlk({
          unitType: 'SpaceStation',
          mappedUnitType: UnitType.SPACE_STATION,
          tonnage: 100000,
          safeThrust: 0,
          armor: [10, 10, 10, 10, 10, 10],
          crew: 50,
          rawTags: { kf_core: '3' },
        }),
      ).data?.unit.weightClass,
    ).toBe(WeightClass.SMALL_CAPITAL);
  });

  it('unitIndexMapper routes aerospace and capital entries through pinned bands instead of mech bands', () => {
    expect(
      mapRawIndexEntry(
        {
          id: 'sabre-45',
          chassis: 'Sabre',
          model: '45',
          tonnage: 45,
          techBase: 'INNER_SPHERE',
          unitType: 'Aerospace',
          path: 'Sabre.json',
        },
        'aerospace',
      ).weightClass,
    ).toBe(WeightClass.LIGHT);

    expect(
      mapRawIndexEntry(
        {
          id: 'chippewa-chp-w5',
          chassis: 'Chippewa',
          model: 'CHP-W5',
          tonnage: 90,
          techBase: 'INNER_SPHERE',
          unitType: 'Aerospace',
          path: 'Chippewa CHP-W5.json',
        },
        'aerospace',
      ).weightClass,
    ).toBe(WeightClass.HEAVY);

    expect(
      mapRawIndexEntry(
        {
          id: 'escape-pod',
          chassis: 'Escape Pod',
          model: '',
          tonnage: 5,
          techBase: 'INNER_SPHERE',
          unitType: 'Small Craft',
          path: 'Escape Pod.json',
        },
        'aerospace',
      ).weightClass,
    ).toBe(WeightClass.SMALL_CRAFT);

    expect(
      mapRawIndexEntry(
        {
          id: 'achilles-2582',
          chassis: 'Achilles',
          model: '(2582)',
          tonnage: 4500,
          techBase: 'INNER_SPHERE',
          unitType: 'DropShip',
          path: 'Achilles (2582).json',
        },
        'capital',
      ).weightClass,
    ).toBe(WeightClass.MEDIUM_DROPSHIP);
  });
});
