import { readFileSync } from 'fs';
import * as path from 'path';

import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract } from '@/types/contracts';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { USABLE_UNIT_FAMILIES, type UnitFamily } from '@/types/unit/UnitIndex';

import { calculateBattleValueForUnit } from '../battleValueCalculations';
import { calculateUnitBV } from '../bvAdapter';
import {
  contractUnitToBVUnit,
  contractVehicleToBVUnit,
  type IContractBVAerospace,
  type IContractBVSource,
  type IContractBVVehicle,
} from '../contractBVUnitAdapter';

function loadContract(family: UnitFamily, id: string) {
  const base = path.join(process.cwd(), 'public/data/units', family);
  const index: { units: { id: string; path: string }[] } = JSON.parse(
    readFileSync(path.join(base, 'index.json'), 'utf8'),
  );
  const entry = index.units.find((unit) => unit.id === id);
  if (!entry) throw new Error(`Missing fixture ${family}:${id}`);
  return UnitContract.parse(
    JSON.parse(readFileSync(path.join(base, entry.path), 'utf8')),
  );
}

function toContractBVSource(
  contract: ReturnType<typeof loadContract>,
  unitType: string,
): IContractBVSource {
  if (contract.tonnage === undefined || !contract.movement || !contract.armor) {
    throw new Error(`Missing construction facts for ${contract.id}`);
  }
  return {
    ...contract,
    unitType,
    tonnage: contract.tonnage,
    movement: contract.movement as IContractBVSource['movement'],
    armor: contract.armor,
  };
}

describe('UnitContract compact vs spaced unitType spellings across all 7 families', () => {
  // Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
  // BVCalculator.java:103-139 selects the per-entity BV calculator;
  // SupportTank.java:63,79 / BVCalculator.java:430-434 (Support Vehicle BAR/armor);
  // AeroBVCalculator.java:118-134 (ASF 1.2 vs ConvFighter 1.1 vs SmallCraft/FWS 1.0).

  it('exercises every accepted UnitContract spelling in UNIT_DEFINITION_FAMILIES', () => {
    const registrySpellings = USABLE_UNIT_FAMILIES.flatMap((family) =>
      UNIT_DEFINITION_FAMILIES[family].unitTypes.map(
        (unitType) => `${family}:${unitType}`,
      ),
    );
    const covered: readonly string[] = [
      'battlemechs:BattleMech',
      'battlemechs:OmniMech',
      'battlemechs:IndustrialMech',
      'vehicles:Vehicle',
      'vehicles:VTOL',
      'vehicles:Support Vehicle',
      'vehicles:SupportVehicle',
      'aerospace:Aerospace',
      'aerospace:Conventional Fighter',
      'aerospace:Small Craft',
      'aerospace:ConventionalFighter',
      'aerospace:SmallCraft',
      'capital:DropShip',
      'capital:JumpShip',
      'capital:WarShip',
      'capital:Space Station',
      'battlearmor:Battle Armor',
      'battlearmor:BattleArmor',
      'battlearmor:BATTLEARMOR',
      'infantry:Infantry',
      'protomechs:ProtoMech',
    ];
    expect(registrySpellings).toEqual(covered);
  });

  // BLK files write "LRT 20" for the launcher of either side
  // (ISLRT20.java:56,71 and CLLRT20.java:55,69 at 48fcb2f64).
  it.each([
    ['INNER_SPHERE', 'lrt-20-registry'],
    ['CLAN', 'lrtorpedo20'],
  ])('reads LRT 20 on a vehicle of %s as its own launcher', (techBase, id) => {
    const submarine = loadContract('vehicles', 'neptune-submarine-lrt');
    const adapted = contractVehicleToBVUnit({
      ...toContractBVSource(submarine, UnitType.VEHICLE),
      techBase,
      equipment: [{ id: 'LRT 20', location: 'FRONT' }],
    });
    expect(adapted.equipment[0]?.equipmentId).toBe(id);
  });

  it('gives the names of the published file the Battle Value of the catalog', () => {
    const submarine = loadContract('vehicles', 'neptune-submarine-lrt');
    const named: unknown = JSON.parse(
      JSON.stringify(submarine)
        .replaceAll('"id":"lrt-20"', '"id":"LRT 20"')
        .replaceAll('"id":"srt-6"', '"id":"SRT 6"'),
    );
    expect(named).not.toEqual(submarine);
    expect(calculateUnitBV(submarine)).toBe(1104);
    expect(calculateUnitBV(UnitContract.parse(named))).toBe(1104);
  });

  describe('vehicles: compact SupportVehicle vs spaced Support Vehicle', () => {
    it('matches Support Vehicle BV and rules for a BAR-6 support vehicle contract', () => {
      const spaced = loadContract('vehicles', 'ac-2-carrier-primitive');
      const compact = UnitContract.parse({
        ...spaced,
        unitType: 'SupportVehicle',
      });
      const before = JSON.stringify(compact);

      const spacedBV = calculateUnitBV(spaced);
      const compactBV = calculateUnitBV(compact);
      expect(spacedBV).toBeGreaterThan(0);
      expect(compactBV).toBe(spacedBV);
      expect(JSON.stringify(compact)).toBe(before);

      // Treating the same chassis as a combat Vehicle ignores BAR/support rules.
      const asCombatVehicle = calculateUnitBV({
        ...spaced,
        unitType: UnitType.VEHICLE,
      });
      expect(compactBV).not.toBe(asCombatVehicle);

      // Both contractUnitToBVUnit and direct contractVehicleToBVUnit normalize to canonical UnitType.
      const viaRouter = contractUnitToBVUnit(
        toContractBVSource(spaced, 'SupportVehicle'),
      ) as IContractBVVehicle;
      const viaDirect = contractVehicleToBVUnit(
        toContractBVSource(spaced, 'SupportVehicle'),
      );
      const spacedAdapted = contractUnitToBVUnit(
        toContractBVSource(spaced, UnitType.SUPPORT_VEHICLE),
      ) as IContractBVVehicle;

      expect(viaRouter.unitType).toBe(UnitType.SUPPORT_VEHICLE);
      expect(viaDirect.unitType).toBe(UnitType.SUPPORT_VEHICLE);
      expect(viaRouter.turret).toBeUndefined();
      expect(viaRouter.barRating).toBe(6);
      expect(viaRouter).toEqual(spacedAdapted);
      expect(viaDirect).toEqual(spacedAdapted);
      expect(calculateBattleValueForUnit(viaRouter)?.breakdown).toEqual(
        calculateBattleValueForUnit(spacedAdapted)?.breakdown,
      );
    });

    it('matches pinned BV 75 for a support vehicle without BAR under SupportVehicle', () => {
      const spaced = loadContract('vehicles', 'air-car');
      const compact = UnitContract.parse({
        ...spaced,
        unitType: 'SupportVehicle',
      });
      expect(calculateUnitBV(spaced)).toBe(75);
      expect(calculateUnitBV(compact)).toBe(75);
    });

    it.each([
      ['ac-2-carrier', UnitType.VEHICLE, 403],
      ['aeron-strike-vtol', UnitType.VTOL, null],
    ] as const)(
      'keeps %s (%s) routing through calculateUnitBV',
      (id, expectedType, pinnedBV) => {
        const contract = loadContract('vehicles', id);
        expect(contract.unitType).toBe(expectedType);
        const bv = calculateUnitBV(contract);
        if (pinnedBV !== null) {
          expect(bv).toBe(pinnedBV);
        } else {
          expect(bv).toBeGreaterThan(0);
        }
      },
    );
  });

  describe('aerospace: compact ConventionalFighter and SmallCraft vs spaced equivalents', () => {
    it('matches Conventional Fighter BV and canonical UnitType for ConventionalFighter', () => {
      const spaced = loadContract(
        'aerospace',
        'bluehawk-combat-support-fighter-msf-42',
      );
      const compact = UnitContract.parse({
        ...spaced,
        unitType: 'ConventionalFighter',
      });
      const before = JSON.stringify(compact);

      const spacedBV = calculateUnitBV(spaced);
      const compactBV = calculateUnitBV(compact);
      expect(spacedBV).toBeGreaterThan(0);
      expect(compactBV).toBe(spacedBV);
      expect(JSON.stringify(compact)).toBe(before);

      // Conventional Fighter (1.1 type modifier) must not silently fall back to ASF (1.2).
      const asASF = calculateUnitBV({
        ...spaced,
        unitType: UnitType.AEROSPACE,
      });
      expect(compactBV).not.toBe(asASF);

      const adapted = contractUnitToBVUnit(
        toContractBVSource(spaced, 'ConventionalFighter'),
      ) as IContractBVAerospace;
      const spacedAdapted = contractUnitToBVUnit(
        toContractBVSource(spaced, UnitType.CONVENTIONAL_FIGHTER),
      ) as IContractBVAerospace;
      expect(adapted.unitType).toBe(UnitType.CONVENTIONAL_FIGHTER);
      expect(adapted).toEqual(spacedAdapted);
      expect(calculateBattleValueForUnit(adapted)?.breakdown).toEqual(
        calculateBattleValueForUnit(spacedAdapted)?.breakdown,
      );
    });

    it('preserves FixedWingSupport BAR and support flag under ConventionalFighter', () => {
      const spaced = loadContract('aerospace', 'caravan-heavy-transport');
      const compact = UnitContract.parse({
        ...spaced,
        unitType: 'ConventionalFighter',
      });

      const spacedBV = calculateUnitBV(spaced);
      const compactBV = calculateUnitBV(compact);
      expect(spacedBV).toBeGreaterThan(0);
      expect(compactBV).toBe(spacedBV);

      const adapted = contractUnitToBVUnit(
        toContractBVSource(spaced, 'ConventionalFighter'),
      ) as IContractBVAerospace;
      expect(adapted.unitType).toBe(UnitType.CONVENTIONAL_FIGHTER);
      expect(adapted.isSupportVehicle).toBe(true);
      expect(adapted.barRating).toBe(6);
    });

    it('matches pinned Small Craft BV 296 and canonical UnitType for SmallCraft', () => {
      const spaced = loadContract('aerospace', 'astrolux-staryacht-lc-100');
      const compact = UnitContract.parse({
        ...spaced,
        unitType: 'SmallCraft',
      });
      const before = JSON.stringify(compact);

      expect(calculateUnitBV(spaced)).toBe(296);
      expect(calculateUnitBV(compact)).toBe(296);
      expect(JSON.stringify(compact)).toBe(before);

      // Small Craft (1.0 type modifier) must not silently fall back to ASF (1.2).
      const asASF = calculateUnitBV({
        ...spaced,
        unitType: UnitType.AEROSPACE,
      });
      expect(asASF).not.toBe(296);

      const adapted = contractUnitToBVUnit(
        toContractBVSource(spaced, 'SmallCraft'),
      ) as IContractBVAerospace;
      const spacedAdapted = contractUnitToBVUnit(
        toContractBVSource(spaced, UnitType.SMALL_CRAFT),
      ) as IContractBVAerospace;
      expect(adapted.unitType).toBe(UnitType.SMALL_CRAFT);
      expect(adapted).toEqual(spacedAdapted);
    });

    it('keeps Aerospace Fighter routing through calculateUnitBV', () => {
      const contract = loadContract('aerospace', 'ahab-ahb-443');
      expect(contract.unitType).toBe(UnitType.AEROSPACE);
      expect(calculateUnitBV(contract)).toBeGreaterThan(0);
    });
  });

  describe('remaining families: capital, battlearmor, infantry, protomechs, battlemechs', () => {
    it.each([
      ['achilles-2582', UnitType.DROPSHIP],
      ['chimeisho-jumpship-3056', UnitType.JUMPSHIP],
      ['aegis-heavy-cruiser-2372', UnitType.WARSHIP],
      ['alliance-space-station-2713', UnitType.SPACE_STATION],
    ] as const)(
      'computes positive BV for capital contract %s (%s)',
      (id, expectedType) => {
        const contract = loadContract('capital', id);
        expect(contract.unitType).toBe(expectedType);
        expect(calculateUnitBV(contract)).toBeGreaterThan(0);
        const adapted = contractUnitToBVUnit(
          toContractBVSource(contract, expectedType),
        );
        expect(adapted.unitType).toBe(expectedType);
      },
    );

    it.each(['Battle Armor', 'BattleArmor', 'BATTLEARMOR'] as const)(
      'computes pinned BattleArmor BV 150 for accepted contract spelling %s',
      (spelling) => {
        const base = loadContract(
          'battlearmor',
          'achileus-light-battle-armor-wobsqd4',
        );
        const contract = UnitContract.parse({ ...base, unitType: spelling });
        expect(calculateUnitBV(contract)).toBe(150);
      },
    );

    it('still rejects the unindexed flat legacy BATTLEARMOR file', () => {
      const legacy: unknown = JSON.parse(
        readFileSync(
          path.join(
            process.cwd(),
            'public/data/units/battlearmor/clan-sylph-sqd5.json',
          ),
          'utf8',
        ),
      );
      expect(() => calculateUnitBV(legacy)).toThrow(
        /Unsupported BV unitType.*BATTLEARMOR/,
      );
    });

    it('computes positive BV for infantry and protomech contracts', () => {
      const infantry = loadContract(
        'infantry',
        'aa-jump-infantry-292nd-league-regulars',
      );
      expect(infantry.unitType).toBe(UnitType.INFANTRY);
      expect(calculateUnitBV(infantry)).toBeGreaterThan(0);

      const proto = loadContract('protomechs', 'basilisk');
      expect(proto.unitType).toBe(UnitType.PROTOMECH);
      expect(calculateUnitBV(proto)).toBeGreaterThan(0);
    });

    it.each([
      UnitType.BATTLEMECH,
      UnitType.OMNIMECH,
      UnitType.INDUSTRIALMECH,
    ] as const)(
      'computes positive BV for mech family spelling %s',
      (unitType) => {
        const mech = loadContract('battlemechs', 'gestalt-d2x-g');
        expect(calculateUnitBV({ ...mech, unitType })).toBeGreaterThan(0);
      },
    );
  });

  describe('error preservation and invalid-shape rejection', () => {
    it.each([
      'SpaceStation',
      'supportvehicle',
      'Support  Vehicle',
      'conventionalfighter',
      'smallcraft',
      'Tank',
      'ConvFighter',
      'FutureUnitType',
    ])(
      'rejects unaccepted spelling %s in both calculateUnitBV and contractUnitToBVUnit',
      (badType) => {
        const vehicle = loadContract('vehicles', 'ac-2-carrier-primitive');
        expect(() =>
          calculateUnitBV({ ...vehicle, unitType: badType }),
        ).toThrow(`Unsupported BV unitType: ${badType}`);
        expect(() =>
          contractUnitToBVUnit(toContractBVSource(vehicle, badType)),
        ).toThrow(`Unsupported unitType: ${badType}`);
      },
    );

    it.each([
      UnitType.BATTLEMECH,
      UnitType.OMNIMECH,
      UnitType.INDUSTRIALMECH,
      UnitType.BATTLE_ARMOR,
      'BattleArmor',
      'BATTLEARMOR',
      UnitType.INFANTRY,
      UnitType.PROTOMECH,
    ])(
      'rejects non-vehicle/aerospace/capital spelling %s in contractUnitToBVUnit',
      (nonAdaptedType) => {
        const vehicle = loadContract('vehicles', 'ac-2-carrier-primitive');
        expect(() =>
          contractUnitToBVUnit(toContractBVSource(vehicle, nonAdaptedType)),
        ).toThrow(`Unsupported unitType: ${nonAdaptedType}`);
      },
    );

    it.each([
      UnitType.AEROSPACE,
      'ConventionalFighter',
      'SmallCraft',
      UnitType.DROPSHIP,
      'Tank',
      'supportvehicle',
    ])(
      'rejects non-vehicle unitType %s in direct contractVehicleToBVUnit',
      (nonVehicleType) => {
        const vehicle = loadContract('vehicles', 'ac-2-carrier-primitive');
        expect(() =>
          contractVehicleToBVUnit(toContractBVSource(vehicle, nonVehicleType)),
        ).toThrow(`Unsupported unitType: ${nonVehicleType}`);
      },
    );

    it('preserves required-fact and validation errors on compact spellings', () => {
      const sv = loadContract('vehicles', 'ac-2-carrier-primitive');
      expect(() =>
        calculateUnitBV({
          ...sv,
          unitType: 'SupportVehicle',
          movement: undefined,
        }),
      ).toThrow();
      expect(() =>
        calculateUnitBV({
          ...sv,
          unitType: 'SupportVehicle',
          motionType: 'Walker',
        }),
      ).toThrow(/motionType/);
      expect(() =>
        contractUnitToBVUnit({
          ...toContractBVSource(sv, 'SupportVehicle'),
          armor: { type: 'BAR', barRating: 6, byLocation: { UNKNOWN: 10 } },
        }),
      ).toThrow('Unknown armor location');

      const cf = loadContract(
        'aerospace',
        'bluehawk-combat-support-fighter-msf-42',
      );
      expect(() =>
        contractUnitToBVUnit({
          ...toContractBVSource(cf, 'ConventionalFighter'),
          structuralIntegrity: undefined,
        }),
      ).toThrow('structuralIntegrity');
      expect(() =>
        contractUnitToBVUnit({
          ...toContractBVSource(cf, 'ConventionalFighter'),
          equipment: [{ id: 'medium-laser', location: 'BODY' }],
        }),
      ).toThrow('Unknown aerospace arc');

      const sc = loadContract('aerospace', 'astrolux-staryacht-lc-100');
      expect(() =>
        contractUnitToBVUnit({
          ...toContractBVSource(sc, 'SmallCraft'),
          armor: { type: 'AEROSPACE' },
        }),
      ).toThrow('armor.byArc');
    });
  });
});
