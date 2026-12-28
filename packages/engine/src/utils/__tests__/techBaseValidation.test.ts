import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import {
  TechBaseComponent,
  TechBaseMode,
  createDefaultComponentTechBases,
} from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { createEmptySelectionMemory } from '@/unit-editor/unitState';
import {
  getSelectionWithMemory,
  getFullyValidatedSelections,
  type ComponentSelections,
} from '@/utils/techBaseValidation';
import { isComponentAllowedForTechMode } from '@/utils/techBaseValidation.compatibility';
import { COMPONENT_VALIDATORS } from '@/utils/techBaseValidation.types';

describe.each([
  { is: false, clan: false, mixed: false },
  { is: true, clan: false, mixed: true },
  { is: false, clan: true, mixed: true },
  { is: true, clan: true, mixed: true },
])('component membership $is/$clan', (membership) => {
  describe.each([TechBase.INNER_SPHERE, TechBase.CLAN])('%s side', (side) => {
    const support = (candidate: TechBase) =>
      candidate === TechBase.INNER_SPHERE ? membership.is : membership.clan;

    it.each([undefined, TechBaseMode.INNER_SPHERE, TechBaseMode.CLAN])(
      'checks only the supplied side in mode %s',
      (mode) => {
        const supportedOnSide = jest.fn(support);
        const expected = {
          [TechBase.INNER_SPHERE]: membership.is,
          [TechBase.CLAN]: membership.clan,
        };

        expect(isComponentAllowedForTechMode(mode, side, supportedOnSide)).toBe(
          expected[side],
        );
        expect(supportedOnSide).toHaveBeenCalledTimes(1);
        expect(supportedOnSide).toHaveBeenCalledWith(side);
      },
    );

    it('accepts either supported side in Mixed mode', () => {
      expect(
        isComponentAllowedForTechMode(TechBaseMode.MIXED, side, support),
      ).toBe(membership.mixed);
    });
  });
});

it('preserves the Mixed membership probe order and short circuit', () => {
  const supportedOnSide = jest.fn(() => true);
  expect(
    isComponentAllowedForTechMode(
      TechBaseMode.MIXED,
      TechBase.CLAN,
      supportedOnSide,
    ),
  ).toBe(true);
  expect(supportedOnSide.mock.calls).toEqual([[TechBase.INNER_SPHERE]]);
});

describe('techBaseValidation', () => {
  const createSelections = (
    overrides?: Partial<ComponentSelections>,
  ): ComponentSelections => ({
    engineType: EngineType.STANDARD,
    gyroType: GyroType.STANDARD,
    internalStructureType: InternalStructureType.STANDARD,
    cockpitType: CockpitType.STANDARD,
    heatSinkType: HeatSinkType.SINGLE,
    armorType: ArmorTypeEnum.STANDARD,
    ...overrides,
  });

  // Nothing is remembered, so only a selection the side cannot use moves.
  const updatesFor = (
    component: TechBaseComponent,
    techBase: TechBase,
    selections: ReturnType<typeof createSelections>,
  ) =>
    getSelectionWithMemory(
      component,
      techBase,
      selections,
      createEmptySelectionMemory(),
    );

  describe('getSelectionWithMemory() with nothing remembered', () => {
    it('should return empty updates when selections are valid', () => {
      const selections = createSelections();
      const updates = updatesFor(
        TechBaseComponent.ENGINE,
        TechBase.INNER_SPHERE,
        selections,
      );

      expect(Object.keys(updates).length).toBe(0);
    });

    it('should update engine type when invalid', () => {
      const selections = createSelections({
        engineType: EngineType.XL_CLAN, // Clan engine
      });
      const updates = updatesFor(
        TechBaseComponent.ENGINE,
        TechBase.INNER_SPHERE,
        selections,
      );

      // Should update to valid IS engine
      expect(updates.engineType).toBeDefined();
    });

    it('should return empty object for components without mapped selections', () => {
      const updates = updatesFor(
        TechBaseComponent.TARGETING,
        TechBase.CLAN,
        createSelections(),
      );

      expect(updates).toEqual({});
    });
  });

  it.each([
    [
      TechBaseComponent.GYRO,
      { gyroType: 'unknown' as GyroType },
      { gyroType: GyroType.STANDARD },
    ],
    [
      TechBaseComponent.CHASSIS,
      { internalStructureType: InternalStructureType.ENDO_STEEL_CLAN },
      { internalStructureType: InternalStructureType.STANDARD },
    ],
    [
      TechBaseComponent.HEATSINK,
      { heatSinkType: HeatSinkType.DOUBLE_CLAN },
      { heatSinkType: HeatSinkType.SINGLE },
    ],
    [
      TechBaseComponent.ARMOR,
      { armorType: ArmorTypeEnum.FERRO_FIBROUS_CLAN },
      { armorType: ArmorTypeEnum.STANDARD },
    ],
  ])(
    'replaces a %s selection the Inner Sphere cannot use',
    (component, selection, expected) => {
      expect(
        updatesFor(
          component,
          TechBase.INNER_SPHERE,
          createSelections(selection),
        ),
      ).toEqual(expected);
    },
  );

  it.each([
    TechBaseComponent.GYRO,
    TechBaseComponent.CHASSIS,
    TechBaseComponent.HEATSINK,
    TechBaseComponent.ARMOR,
  ])('leaves a legal %s selection alone', (component) => {
    expect(
      updatesFor(component, TechBase.INNER_SPHERE, createSelections()),
    ).toEqual({});
  });

  describe('component filtering helpers', () => {
    it('should filter engine types by tech base per TechManual availability', () => {
      const innerSphereEngines = COMPONENT_VALIDATORS.engine.getValidTypes(
        TechBase.INNER_SPHERE,
      );
      const clanEngines = COMPONENT_VALIDATORS.engine.getValidTypes(
        TechBase.CLAN,
      );

      expect(innerSphereEngines).toEqual([
        EngineType.STANDARD,
        EngineType.XL_IS,
        EngineType.LIGHT,
        EngineType.XXL,
        EngineType.COMPACT,
        EngineType.ICE,
        EngineType.FUEL_CELL,
        EngineType.FISSION,
      ]);

      expect(clanEngines).toEqual([
        EngineType.STANDARD,
        EngineType.XL_CLAN,
        EngineType.XXL_CLAN,
        EngineType.COMPACT,
      ]);
    });

    it('should enforce heat sink tech base restrictions', () => {
      expect(
        COMPONENT_VALIDATORS.heatSink.isValid(
          HeatSinkType.DOUBLE_CLAN,
          TechBase.CLAN,
        ),
      ).toBe(true);
      expect(
        COMPONENT_VALIDATORS.heatSink.isValid(
          HeatSinkType.DOUBLE_CLAN,
          TechBase.INNER_SPHERE,
        ),
      ).toBe(false);
    });
  });

  describe('getSelectionWithMemory()', () => {
    it('should restore per-tech-base memory when switching to Clan', () => {
      const memory = createEmptySelectionMemory();
      memory.engine[TechBase.CLAN] = EngineType.XL_CLAN;
      memory.armor[TechBase.CLAN] = ArmorTypeEnum.FERRO_FIBROUS_CLAN;

      const updates = getSelectionWithMemory(
        TechBaseComponent.ENGINE,
        TechBase.CLAN,
        createSelections({ engineType: EngineType.XL_IS }),
        memory,
      );

      expect(updates.engineType).toBe(EngineType.XL_CLAN);
    });

    it('should fall back to defaults when memory is invalid for the new tech base', () => {
      const memory = createEmptySelectionMemory();
      memory.structure[TechBase.CLAN] = InternalStructureType.ENDO_STEEL_IS;

      const updates = getSelectionWithMemory(
        TechBaseComponent.CHASSIS,
        TechBase.CLAN,
        createSelections({
          internalStructureType: InternalStructureType.ENDO_STEEL_IS,
        }),
        memory,
      );

      expect(updates.internalStructureType).toBe(
        InternalStructureType.STANDARD,
      );
    });
  });

  describe('getFullyValidatedSelections()', () => {
    it('should replace invalid selections with defaults when no memory is provided', () => {
      const componentTechBases = createDefaultComponentTechBases(TechBase.CLAN);

      const result = getFullyValidatedSelections(
        componentTechBases,
        createSelections({
          engineType: EngineType.XL_IS,
          internalStructureType: InternalStructureType.ENDO_STEEL_IS,
          heatSinkType: HeatSinkType.DOUBLE_IS,
          armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
        }),
      );

      expect(result.engineType).toBe(EngineType.STANDARD);
      expect(result.internalStructureType).toBe(InternalStructureType.STANDARD);
      expect(result.heatSinkType).toBe(HeatSinkType.SINGLE);
      expect(result.armorType).toBe(ArmorTypeEnum.STANDARD);
    });

    it('should restore selections from memory when available for the target tech base', () => {
      const componentTechBases = createDefaultComponentTechBases(TechBase.CLAN);
      const memory = createEmptySelectionMemory();
      memory.engine[TechBase.CLAN] = EngineType.XL_CLAN;
      memory.gyro[TechBase.CLAN] = GyroType.XL;
      memory.structure[TechBase.CLAN] = InternalStructureType.ENDO_STEEL_CLAN;
      memory.cockpit[TechBase.CLAN] = CockpitType.SMALL;
      memory.heatSink[TechBase.CLAN] = HeatSinkType.DOUBLE_CLAN;
      memory.armor[TechBase.CLAN] = ArmorTypeEnum.FERRO_FIBROUS_CLAN;

      const result = getFullyValidatedSelections(
        componentTechBases,
        createSelections(),
        memory,
        TechBase.CLAN,
      );

      expect(result.engineType).toBe(EngineType.XL_CLAN);
      expect(result.gyroType).toBe(GyroType.XL);
      expect(result.internalStructureType).toBe(
        InternalStructureType.ENDO_STEEL_CLAN,
      );
      expect(result.cockpitType).toBe(CockpitType.SMALL);
      expect(result.heatSinkType).toBe(HeatSinkType.DOUBLE_CLAN);
      expect(result.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_CLAN);
    });
  });
});

describe('explicit Mixed full selection validation', () => {
  const selections: ComponentSelections = {
    engineType: EngineType.XL_CLAN,
    gyroType: GyroType.XL,
    internalStructureType: InternalStructureType.ENDO_STEEL_IS,
    cockpitType: CockpitType.SMALL,
    heatSinkType: HeatSinkType.DOUBLE_CLAN,
    armorType: ArmorTypeEnum.FERRO_FIBROUS_CLAN,
  };
  it.each([
    [TechBase.CLAN, InternalStructureType.ENDO_STEEL_IS],
    [TechBase.INNER_SPHERE, InternalStructureType.ENDO_STEEL_CLAN],
  ])(
    'retains independently legal components on a %s chassis',
    (chassis, structure) => {
      const current = { ...selections, internalStructureType: structure };
      const bases = {
        ...createDefaultComponentTechBases(TechBase.INNER_SPHERE),
        chassis,
      };
      expect(
        getFullyValidatedSelections(
          bases,
          current,
          undefined,
          undefined,
          TechBaseMode.MIXED,
        ),
      ).toEqual(current);
    },
  );
  it('does not accept unknown component values in Mixed mode', () => {
    const invalid = {
      engineType: 'unknown' as EngineType,
      gyroType: 'unknown' as GyroType,
      internalStructureType: 'unknown' as InternalStructureType,
      cockpitType: 'unknown' as CockpitType,
      heatSinkType: 'unknown' as HeatSinkType,
      armorType: 'unknown' as ArmorTypeEnum,
    };
    const bases = createDefaultComponentTechBases(TechBase.CLAN);
    expect(
      getFullyValidatedSelections(
        bases,
        invalid,
        undefined,
        undefined,
        TechBaseMode.MIXED,
      ),
    ).toEqual(getFullyValidatedSelections(bases, invalid));
  });
  it('keeps remembered fixed-mode selections ahead of current values', () => {
    const bases = createDefaultComponentTechBases(TechBase.INNER_SPHERE);
    const memory = createEmptySelectionMemory();
    memory.engine[TechBase.INNER_SPHERE] = EngineType.LIGHT;
    const current = { ...selections, engineType: EngineType.XL_IS };
    const legacy = getFullyValidatedSelections(
      bases,
      current,
      memory,
      TechBase.INNER_SPHERE,
    );
    expect(legacy.engineType).toBe(EngineType.LIGHT);
    expect(
      getFullyValidatedSelections(
        bases,
        current,
        memory,
        TechBase.INNER_SPHERE,
        TechBaseMode.INNER_SPHERE,
      ),
    ).toEqual(legacy);
  });
});
