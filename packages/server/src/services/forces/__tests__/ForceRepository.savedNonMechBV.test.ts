import { ForceRepository } from '@/services/forces/ForceRepository';
import {
  calculateSavedDesignStats,
  calculateStats,
  calculateUnitBV,
  calculateUnitStats,
} from '@/services/forces/ForceRepository.helpers';
import { resolveNodeCanonicalUnitStats } from '@/services/forces/ForceRepository.helpers.server';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  mapBattleArmorDefinitionToState,
  mapProtoMechDefinitionToState,
} from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { UnitRepository } from '@/services/units/UnitRepository';
import { UnitContract } from '@/types/contracts';
import { ForcePosition, ForceType, type IAssignment } from '@/types/force';
import { Era } from '@/types/temporal/Era';
import { formatUnitReference, type UnitFamily } from '@/types/unit/UnitIndex';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { calculateUnitBV as computeCanonicalBV } from '@/utils/construction/bvAdapter';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import {
  serializeCustomAerospaceState,
  serializeCustomSmallUnitState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

const catalog = getNodeCanonicalUnitService();

function loadCatalogUnit(ref: string) {
  const unit = catalog.getByIdSync(ref);
  if (!unit) throw new Error(`Missing catalog fixture: ${ref}`);
  return unit;
}

function assignment(unitId: string, slot: number): IAssignment {
  return {
    id: `slot-${slot}`,
    pilotId: null,
    unitId,
    position: ForcePosition.Member,
    slot,
  };
}

function insertRawCustomUnit(row: {
  readonly id: string;
  readonly chassis: string;
  readonly variant: string;
  readonly tonnage: number;
  readonly unitType: string;
  readonly data: unknown;
}): void {
  const db = getSQLiteService().getDatabase();
  const now = '2026-12-12T00:00:00.000Z';
  db.prepare(
    `INSERT INTO custom_units (
      id, chassis, variant, tonnage, tech_base, era, rules_level, unit_type,
      data, current_version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'INNER_SPHERE', 'LATE_SUCCESSION_WARS', 'STANDARD', ?, ?, 1, ?, ?)`,
  ).run(
    row.id,
    row.chassis,
    row.variant,
    row.tonnage,
    row.unitType,
    typeof row.data === 'string' ? row.data : JSON.stringify(row.data),
    now,
    now,
  );
}

describe('ForceRepository.helpers saved non-Mek BV, read-only families, and duplicate IDs', () => {
  let unitRepo: UnitRepository;

  beforeEach(() => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
    unitRepo = new UnitRepository();
  });

  afterEach(() => {
    resetSQLiteService();
  });

  it('computes live BV for saved BattleArmor, ProtoMech, and Infantry designs through bvAdapter', () => {
    const baSource = UnitContract.parse(
      loadCatalogUnit('battlearmor:achileus-light-battle-armor-wobsqd4'),
    );
    if (!isDefinitionForFamily('battlearmor', baSource))
      throw new Error('Expected BattleArmor fixture');
    const savedBA = serializeCustomSmallUnitState(
      mapBattleArmorDefinitionToState(baSource),
      {
        id: 'tab-ba',
        chassis: 'Saved Achileus',
        variant: 'WoB',
        era: Era.CLAN_INVASION,
      },
    );

    const protoSource = UnitContract.parse(
      loadCatalogUnit('protomechs:basilisk'),
    );
    if (!isDefinitionForFamily('protomechs', protoSource))
      throw new Error('Expected ProtoMech fixture');
    const savedProto = serializeCustomSmallUnitState(
      mapProtoMechDefinitionToState(protoSource),
      {
        id: 'tab-proto',
        chassis: 'Saved Basilisk',
        variant: 'Prime',
        era: Era.CLAN_INVASION,
      },
    );

    const infSource = UnitContract.parse(
      loadCatalogUnit('infantry:aa-jump-infantry-292nd-league-regulars'),
    );
    if (!isDefinitionForFamily('infantry', infSource))
      throw new Error('Expected Infantry fixture');
    const infConfig = mapInfantryDefinition(infSource);
    const savedInfantry = serializeCustomSmallUnitState(
      { ...createDefaultInfantryState(infConfig), ...infConfig },
      {
        id: 'tab-inf',
        chassis: 'Saved AA Jump',
        variant: '292nd',
        era: Era.CLAN_INVASION,
      },
    );

    const baCreated = unitRepo.create({
      chassis: 'Saved Achileus',
      variant: 'WoB',
      data: savedBA,
    });
    const protoCreated = unitRepo.create({
      chassis: 'Saved Basilisk',
      variant: 'Prime',
      data: savedProto,
    });
    const infCreated = unitRepo.create({
      chassis: 'Saved AA Jump',
      variant: '292nd',
      data: savedInfantry,
    });
    expect(
      baCreated.success && protoCreated.success && infCreated.success,
    ).toBe(true);

    const baRef = formatUnitReference(baCreated.data!.id, 'battlearmor');
    const protoRef = formatUnitReference(protoCreated.data!.id, 'protomechs');
    const infRef = formatUnitReference(infCreated.data!.id, 'infantry');

    expect(calculateUnitBV(baRef)).toBe(150);
    expect(calculateUnitBV(protoRef)).toBe(318);
    expect(calculateUnitBV(infRef)).toBe(98);

    const stats = calculateStats([
      assignment(baRef, 1),
      assignment(protoRef, 2),
      assignment(infRef, 3),
    ]);
    expect(stats).toMatchObject({
      complete: true,
      missingUnits: [],
      totalBV: 150 + 318 + 98,
      totalTonnage: 4 + 7 + 0,
      assignedUnits: 3,
    });
  });

  it('computes live BV for saved vehicles including jump jets, VTOL, Support Vehicle, and vehicleEditor metadata', () => {
    const tankState = mapToVehicleState(
      loadCatalogUnit('vehicles:ac-2-carrier'),
    );
    const jumpingTank = serializeCustomVehicleState(
      { ...tankState, jumpMP: 3 },
      {
        id: 'tab-jump-tank',
        chassis: 'Jumping AC2',
        variant: 'JJ3',
        era: Era.CLAN_INVASION,
      },
    );
    const jumpingCreated = unitRepo.create({
      chassis: 'Jumping AC2',
      variant: 'JJ3',
      data: jumpingTank,
    });
    expect(jumpingCreated.success).toBe(true);
    const jumpingRef = formatUnitReference(jumpingCreated.data!.id, 'vehicles');
    const expectedJumpBV = computeCanonicalBV(jumpingTank);
    expect(expectedJumpBV).toBeGreaterThan(403);
    expect(calculateUnitBV(jumpingRef)).toBe(expectedJumpBV);

    const uninstalledTurretSaved = {
      ...serializeCustomVehicleState(
        { ...tankState, turret: null },
        {
          id: 'tab-uninstalled-turret',
          chassis: 'No-Turret AC2',
          variant: 'V1',
          era: Era.CLAN_INVASION,
        },
      ),
    };
    const withRetainedTurretArmor = {
      ...uninstalledTurretSaved,
      armor: {
        ...uninstalledTurretSaved.armor,
        byLocation: {
          ...uninstalledTurretSaved.armor?.byLocation,
          TURRET: 40,
        },
      },
    };
    const { vehicleEditor: _stripped, ...withoutEditor } =
      withRetainedTurretArmor;
    expect(computeCanonicalBV(withRetainedTurretArmor)).not.toBe(
      computeCanonicalBV(withoutEditor),
    );
    const retainedCreated = unitRepo.create({
      chassis: 'No-Turret AC2',
      variant: 'V1',
      data: withRetainedTurretArmor,
    });
    expect(retainedCreated.success).toBe(true);
    expect(
      calculateUnitBV(
        formatUnitReference(retainedCreated.data!.id, 'vehicles'),
      ),
    ).toBe(computeCanonicalBV(withRetainedTurretArmor));

    const vtolSaved = serializeCustomVehicleState(
      mapToVehicleState(loadCatalogUnit('vehicles:aeron-strike-vtol')),
      {
        id: 'tab-vtol',
        chassis: 'Saved Aeron',
        variant: 'VTOL',
        era: Era.CLAN_INVASION,
      },
    );
    const vtolCreated = unitRepo.create({
      chassis: 'Saved Aeron',
      variant: 'VTOL',
      data: vtolSaved,
    });
    expect(vtolCreated.success).toBe(true);
    expect(
      calculateUnitBV(formatUnitReference(vtolCreated.data!.id, 'vehicles')),
    ).toBe(computeCanonicalBV(vtolSaved));

    const supportSaved = serializeCustomVehicleState(
      mapToVehicleState(loadCatalogUnit('vehicles:ac-2-carrier-primitive')),
      {
        id: 'tab-support',
        chassis: 'Saved Support AC2',
        variant: 'Prim',
        era: Era.STAR_LEAGUE,
      },
    );
    const supportCreated = unitRepo.create({
      chassis: 'Saved Support AC2',
      variant: 'Prim',
      data: supportSaved,
    });
    expect(supportCreated.success).toBe(true);
    expect(
      calculateUnitBV(formatUnitReference(supportCreated.data!.id, 'vehicles')),
    ).toBe(computeCanonicalBV(supportSaved));
  });

  it.each([
    ['AerospaceFighter', 'aerospace:tomahawk-c'],
    ['ConventionalFighter', 'aerospace:bluehawk-combat-support-fighter-msf-42'],
    ['FixedWingSupport', 'aerospace:boomerang-spotter-plane'],
    ['SmallCraft', 'aerospace:astrolux-staryacht-lc-100'],
  ] as const)(
    'computes live BV for saved %s aerospace design (%s) even with non-custom- id',
    (label, ref) => {
      const source = UnitContract.parse(loadCatalogUnit(ref));
      if (!isDefinitionForFamily('aerospace', source))
        throw new Error(`Expected aerospace fixture for ${ref}`);
      const saved = serializeCustomAerospaceState(
        mapAerospaceDefinitionToState(source),
        {
          id: `saved-${label.toLowerCase()}`,
          chassis: `Saved ${label}`,
          variant: 'V1',
          era: Era.CLAN_INVASION,
        },
      );
      const id = `legacy-${label.toLowerCase()}`;
      insertRawCustomUnit({
        id,
        chassis: `Saved ${label}`,
        variant: 'V1',
        tonnage: saved.tonnage ?? 0,
        unitType: saved.unitType,
        data: saved,
      });

      const stats = calculateUnitStats(`aerospace:${id}`);
      expect(stats).toEqual({
        bv: computeCanonicalBV(saved),
        tonnage: saved.tonnage,
      });
    },
  );

  it.each([
    ['DropShip', 'capital:achilles-2582', 8681],
    ['JumpShip', 'capital:chimeisho-jumpship-3056', null],
    ['WarShip', 'capital:aegis-heavy-cruiser-2372', null],
    ['Space Station', 'capital:alliance-space-station-2713', null],
  ] as const)(
    'computes live BV for supported read-only %s (%s) in saved design and custom_units paths',
    (_label, ref, pinnedBV) => {
      const source = loadCatalogUnit(ref);
      const expectedBV = computeCanonicalBV(source);
      if (pinnedBV !== null) {
        expect(expectedBV).toBe(pinnedBV);
      }

      const savedId = `saved-cap-${source.id}`;
      insertRawCustomUnit({
        id: savedId,
        chassis: source.chassis,
        variant: source.variant ?? String(source.model ?? ''),
        tonnage: source.tonnage,
        unitType: source.unitType,
        data: { ...source, id: savedId },
      });

      const qualifiedRef = formatUnitReference(savedId, 'capital');
      expect(calculateUnitStats(qualifiedRef)).toEqual({
        bv: expectedBV,
        tonnage: source.tonnage,
      });
      expect(
        calculateSavedDesignStats(qualifiedRef, source, source.tonnage),
      ).toEqual({
        bv: expectedBV,
        tonnage: source.tonnage,
      });
    },
  );

  it('keeps duplicate IDs across families isolated when custom_units collides with canonical tomahawk-c', () => {
    const canonicalMech = UnitContract.parse(loadCatalogUnit('tomahawk-c'));
    if (!isDefinitionForFamily('battlemechs', canonicalMech))
      throw new Error('Expected BattleMech fixture');
    const canonicalAero = loadCatalogUnit('aerospace:tomahawk-c');
    const canonicalMechBV = computeCanonicalBV(canonicalMech);
    const canonicalAeroBV = computeCanonicalBV(canonicalAero);
    expect(canonicalMechBV).not.toBe(canonicalAeroBV);

    // Case 1: custom BattleMech uses bare id 'tomahawk-c' with modified armor (different BV).
    const customMech = {
      ...canonicalMech,
      armor: {
        ...canonicalMech.armor,
        allocation: {
          ...canonicalMech.armor.allocation,
          HEAD: 0,
        },
      },
    };
    const customMechBV = computeCanonicalBV(customMech);
    expect(customMechBV).not.toBe(canonicalMechBV);

    insertRawCustomUnit({
      id: 'tomahawk-c',
      chassis: 'Tomahawk Custom',
      variant: 'C',
      tonnage: canonicalMech.tonnage,
      unitType: canonicalMech.unitType,
      data: customMech,
    });

    const repo = new ForceRepository({
      canonicalUnitStatsResolver: resolveNodeCanonicalUnitStats,
    });
    const created = repo.createForce({
      name: 'Collision Mixed',
      forceType: ForceType.Lance,
    });
    const slots = repo.getForceById(created.id!)!.assignments;
    repo.updateAssignment(slots[0].id, { unitId: 'tomahawk-c' });
    repo.updateAssignment(slots[1].id, { unitId: 'aerospace:tomahawk-c' });

    const hydrated = repo.getForceById(created.id!)!;
    expect(hydrated.stats).toMatchObject({
      complete: true,
      missingUnits: [],
      totalBV: customMechBV + canonicalAeroBV,
      totalTonnage: canonicalMech.tonnage + canonicalAero.tonnage,
    });

    // Case 2: replace custom row with a custom Aerospace 'tomahawk-c' (modified armor -> different BV).
    const db = getSQLiteService().getDatabase();
    db.prepare('DELETE FROM custom_units WHERE id = ?').run('tomahawk-c');
    const aeroDef = UnitContract.parse(canonicalAero);
    if (!isDefinitionForFamily('aerospace', aeroDef))
      throw new Error('Expected aerospace tomahawk-c');
    const aeroState = mapAerospaceDefinitionToState(aeroDef);
    const customAero = serializeCustomAerospaceState(
      {
        ...aeroState,
        armorAllocation: {
          ...aeroState.armorAllocation,
          Nose: Math.max(0, aeroState.armorAllocation.Nose - 10),
        },
      },
      {
        id: 'tomahawk-c',
        chassis: 'Tomahawk Aero Custom',
        variant: 'C',
        era: Era.CLAN_INVASION,
      },
    );
    const customAeroBV = computeCanonicalBV(customAero);
    expect(customAeroBV).not.toBe(canonicalAeroBV);

    insertRawCustomUnit({
      id: 'tomahawk-c',
      chassis: 'Tomahawk Aero Custom',
      variant: 'C',
      tonnage: canonicalAero.tonnage,
      unitType: customAero.unitType,
      data: customAero,
    });

    const hydratedAfterSwap = repo.getForceById(created.id!)!;
    expect(hydratedAfterSwap.stats).toMatchObject({
      complete: true,
      missingUnits: [],
      totalBV: canonicalMechBV + customAeroBV,
      totalTonnage: canonicalMech.tonnage + canonicalAero.tonnage,
    });
  });

  it('rejects cross-family custom lookups instead of returning another family BV', () => {
    const tank = serializeCustomVehicleState(
      mapToVehicleState(loadCatalogUnit('vehicles:ac-2-carrier')),
      {
        id: 'tab-cross',
        chassis: 'Cross Family Tank',
        variant: 'V1',
        era: Era.CLAN_INVASION,
      },
    );
    const created = unitRepo.create({
      chassis: 'Cross Family Tank',
      variant: 'V1',
      data: tank,
    });
    expect(created.success).toBe(true);
    const id = created.data!.id;

    // Requesting this saved vehicle under aerospace or bare battlemechs must NOT match the vehicle row.
    expect(calculateUnitStats(`aerospace:${id}`)).toEqual({
      missingUnit: { family: 'aerospace', id },
    });
    expect(calculateUnitStats(id)).toEqual({
      missingUnit: { family: 'battlemechs', id },
    });
    expect(() =>
      calculateSavedDesignStats(`aerospace:${id}`, tank, tank.tonnage ?? 60),
    ).toThrow(/family mismatch/i);

    // Conflicting internal family vs unitType metadata fails closed.
    const conflicting = { ...tank, family: 'aerospace' as UnitFamily };
    expect(() =>
      calculateSavedDesignStats(`aerospace:${id}`, conflicting, 60),
    ).toThrow(/conflicts/i);
  });

  it('never falls back to committed bv when local non-Mek calculation fails or differs', () => {
    const validTank = serializeCustomVehicleState(
      mapToVehicleState(loadCatalogUnit('vehicles:ac-2-carrier')),
      {
        id: 'tab-stale-bv',
        chassis: 'Stale BV Tank',
        variant: 'V1',
        era: Era.CLAN_INVASION,
      },
    );
    const liveBV = computeCanonicalBV(validTank);
    const staleId = 'custom-stale-bv';
    insertRawCustomUnit({
      id: staleId,
      chassis: 'Stale BV Tank',
      variant: 'V1',
      tonnage: 60,
      unitType: validTank.unitType,
      data: { ...validTank, bv: 999_999 },
    });
    expect(calculateUnitBV(`vehicles:${staleId}`)).toBe(liveBV);

    const brokenId = 'custom-broken-tank';
    const { armor: _missingArmor, ...brokenTank } = validTank;
    insertRawCustomUnit({
      id: brokenId,
      chassis: 'Broken Tank',
      variant: 'V1',
      tonnage: 60,
      unitType: validTank.unitType,
      data: { ...brokenTank, bv: 1234 },
    });
    expect(() => calculateUnitBV(`vehicles:${brokenId}`)).toThrow(
      /Cannot calculate BV for saved unit vehicles:custom-broken-tank/,
    );
  });

  it('accepts saved non-Mek payloads that omit embedded id by binding reference.id', () => {
    const validTank = serializeCustomVehicleState(
      mapToVehicleState(loadCatalogUnit('vehicles:ac-2-carrier')),
      {
        id: 'tab-no-id',
        chassis: 'Omitted ID Tank',
        variant: 'V1',
        era: Era.CLAN_INVASION,
      },
    );
    const { id: _omitted, ...withoutId } = validTank;
    const savedId = 'custom-no-embedded-id';
    insertRawCustomUnit({
      id: savedId,
      chassis: 'Omitted ID Tank',
      variant: 'V1',
      tonnage: 60,
      unitType: validTank.unitType,
      data: withoutId,
    });
    expect(calculateUnitBV(`vehicles:${savedId}`)).toBe(
      computeCanonicalBV(validTank),
    );
  });
});
