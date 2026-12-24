/**
 * unit.armor-paid-tonnage.contract.test.ts
 *
 * Optional `armor.paidTonnage` (finite nonnegative tons, no default) contract
 * and recorded combat snapshot projection boundary for portable uniform
 * BattleMech, fighter, and Small Craft saves.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 citations:
 * - Entity.java:17131-17137 (`setArmorTonnage` / `getLabArmorTonnage`)
 * - TestEntity.java:584-586 (`getWeightArmor` returns `getLabArmorTonnage`)
 * - TestEntity.java:600-616 (`getWeightAllocatedArmor` independent installed weight)
 * - TestEntity.java:1017-1021 (uniform BattleMech charges `getWeightArmor`; patchwork charges `getWeightAllocatedArmor`)
 * - TestAero.java:1105-1109 (uniform fighter charges `getWeightArmor`; patchwork charges `getWeightAllocatedArmor`)
 * - TestSmallCraft.java:844 (Small Craft charges `getWeightArmor`)
 * - TestSupportVehicle.java:773-774,1563-1565 (Fixed-Wing Support / Support Vehicle charges `getArmorWeight`, not `getLabArmorTonnage`)
 * - BLKFile.java:1371-1373, BLKSmallCraftFile.java:200-204 (Small Craft `<armorWeight>` persistence)
 * - MtfFile.java:622, BLKAeroSpaceFighterFile.java:212, BLKConvFighterFile.java:174, BLKFixedWingSupportFile.java:168
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';
import type { ISerializedArmor } from '@/types/unit/UnitSerialization';

import { VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS } from '@/lib/events/replay/__fixtures__/CombatLifecycleBaselineSchemaPack.fixture';
import { COMBAT_LIFECYCLE_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatLifecycleBaselineSchemaPack';
import { ReplaySchemaRegistry } from '@/lib/events/replay/ReplaySchemaRegistry';
import { type IUnitContract, UnitContract } from '@/types/contracts';
import {
  type CustomCombatSnapshot,
  customCombatSnapshotSchema,
  projectCustomCombatSnapshot,
  recordedCustomCombatSnapshotSchema,
} from '@/types/contracts/CustomCombatSnapshot';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import {
  serializeCustomAerospaceState,
  serializeCustomUnitState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

// Type-level contract assertions (checked by tsc; no runtime effect):
type ContractArmor = NonNullable<IUnitContract['armor']>;
export const contractPaidTonnage: ContractArmor['paidTonnage'] = 19;
export const serializedArmorPaidTonnage: ISerializedArmor['paidTonnage'] = 19;
export const rawArmorPaidTonnage: NonNullable<
  IRawSerializedUnit['armor']
>['paidTonnage'] = 19;
type MechCombatSnapshot = Extract<
  CustomCombatSnapshot,
  { unitType: 'BattleMech' }
>;
type AeroCombatSnapshot = Extract<
  CustomCombatSnapshot,
  { family: 'aerospace' }
>;
export const snapshotRiscStillPreserved: MechCombatSnapshot['riscHeatSinkOverrideKit'] = true;
// @ts-expect-error paidTonnage is never part of strict recorded BattleMech combat snapshots
export const forbiddenMechSnapshotPaidTonnage: MechCombatSnapshot['armor']['paidTonnage'] = 19;
// @ts-expect-error paidTonnage is never part of strict recorded Aerospace combat snapshots
export const forbiddenAeroSnapshotPaidTonnage: AeroCombatSnapshot['armor']['paidTonnage'] = 15.5;

const ATLAS_RECORDED_SHA256 =
  '21e3958939280f60889a7d0793b50c50b6c9e31a2bed61db3838a48c59dd6a34';

function readJson(relPath: string): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(path.join(process.cwd(), relPath), 'utf-8'),
  ) as Record<string, unknown>;
}

const UNIT_SCHEMA = readJson(
  'public/data/equipment/_schema/unit-schema.json',
) as {
  properties: {
    armor: {
      properties: Record<
        string,
        { type?: string; minimum?: number; default?: unknown }
      >;
    };
  };
};

const ATLAS = readJson(
  'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
);
const ZEUS_PATCHWORK = readJson(
  'public/data/units/battlemechs/4-clan-invasion/standard/Zeus-X ZEU-X.json',
);
const AHAB = readJson('public/data/units/aerospace/Ahab AHB-443.json');
const ASTROLUX = readJson(
  "public/data/units/aerospace/'Astrolux' Staryacht LC-100.json",
);
const BOOMERANG_FWS = readJson(
  'public/data/units/aerospace/Boomerang Spotter Plane.json',
);
const AC2_CARRIER = readJson('public/data/units/vehicles/AC-2 Carrier.json');
const OUTRIDER_SV = readJson('public/data/units/vehicles/Outrider.json');
const ACHILLES_DROPSHIP = readJson(
  'public/data/units/capital/Achilles (2582).json',
);
const ACHILEUS_BA = readJson(
  'public/data/units/battlearmor/Achileus Light Battle Armor (WoB)(Sqd4).json',
);
const INFANTRY = readJson(
  'public/data/units/infantry/aa-jump-infantry-292nd-league-regulars.json',
);
const BASILISK_PROTO = readJson('public/data/units/protomechs/Basilisk 2.json');
const NANOOK_PATCHWORK = (
  readJson('scripts/__tests__/fixtures/aerospace_source_qualifiers.json') as {
    fixtures: Array<{ source: string; unit: Record<string, unknown> }>;
  }
).fixtures.find((f) => f.source.includes('Nanook'))!.unit;

const replayRegistry = new ReplaySchemaRegistry({
  events: COMBAT_LIFECYCLE_BASELINE_SCHEMA_PACK,
});

function withArmorField(
  unit: Record<string, unknown>,
  extra: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...unit,
    armor: {
      ...(unit.armor as Record<string, unknown>),
      ...extra,
    },
  };
}

function sha256(value: unknown): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(value))
    .digest('hex');
}

describe('unit contract: armor.paidTonnage', () => {
  it('declares armor.paidTonnage as an optional nonnegative number with no default', () => {
    const prop = UNIT_SCHEMA.properties.armor.properties.paidTonnage;
    expect(prop).toBeDefined();
    expect(prop.type).toBe('number');
    expect(prop.minimum).toBe(0);
    expect('default' in prop).toBe(false);
  });

  it('preserves exact absence and serialized bytes on legacy fixtures across all families', () => {
    for (const fixture of [
      ATLAS,
      ZEUS_PATCHWORK,
      AHAB,
      ASTROLUX,
      BOOMERANG_FWS,
      AC2_CARRIER,
      OUTRIDER_SV,
      ACHILLES_DROPSHIP,
      ACHILEUS_BA,
      BASILISK_PROTO,
    ]) {
      const parsed = UnitContract.parse(fixture);
      expect(parsed.armor).toBeDefined();
      expect('paidTonnage' in (parsed.armor as Record<string, unknown>)).toBe(
        false,
      );
      expect(parsed).toEqual(fixture);
    }
  });

  it('accepts and retains finite nonnegative armor.paidTonnage (including 0) on uniform BattleMech, fighter, and Small Craft saves', () => {
    const validTargets: Array<[string, Record<string, unknown>]> = [
      ['BattleMech', ATLAS],
      ['OmniMech', { ...ATLAS, unitType: 'OmniMech' }],
      ['IndustrialMech', { ...ATLAS, unitType: 'IndustrialMech' }],
      ['Aerospace', AHAB],
      ['Conventional Fighter', { ...AHAB, unitType: 'Conventional Fighter' }],
      ['ConventionalFighter', { ...AHAB, unitType: 'ConventionalFighter' }],
      ['Small Craft', ASTROLUX],
      ['SmallCraft', { ...ASTROLUX, unitType: 'SmallCraft' }],
    ];

    for (const [_label, unit] of validTargets) {
      for (const paidTonnage of [0, 0.5, 15.5, 19]) {
        const result = UnitContract.safeParse(
          withArmorField(unit, { paidTonnage }),
        );
        expect(result.success).toBe(true);
        if (result.success) {
          expect(
            (result.data.armor as Record<string, unknown>).paidTonnage,
          ).toBe(paidTonnage);
        }
      }
    }
  });

  it.each([
    -0.001,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    '15.5',
    '0',
    null,
    true,
    false,
    {},
    [],
  ])(
    'rejects invalid armor.paidTonnage value %p on BattleMech, fighter, and Small Craft',
    (paidTonnage) => {
      for (const unit of [ATLAS, AHAB, ASTROLUX]) {
        expect(
          UnitContract.safeParse(withArmorField(unit, { paidTonnage })).success,
        ).toBe(false);
      }
    },
  );

  it('rejects armor.paidTonnage on patchwork BattleMechs and patchwork fighters with a named message', () => {
    for (const patchworkUnit of [ZEUS_PATCHWORK, NANOOK_PATCHWORK]) {
      for (const paidTonnage of [0, 15]) {
        const result = UnitContract.safeParse(
          withArmorField(patchworkUnit, { paidTonnage }),
        );
        expect(result.success).toBe(false);
        if (!result.success) {
          const messages = result.error.issues.map((i) => i.message);
          expect(messages.some((m) => /patchwork/i.test(m))).toBe(true);
        }
      }
    }

    // Also reject non-PATCHWORK type carrying patchwork maps alongside paidTonnage
    expect(
      UnitContract.safeParse(
        withArmorField(ATLAS, { typeByLocation: { HEAD: 0 }, paidTonnage: 10 }),
      ).success,
    ).toBe(false);
    expect(
      UnitContract.safeParse(
        withArmorField(AHAB, { typeByArc: { NOSE: 0 }, paidTonnage: 10 }),
      ).success,
    ).toBe(false);
  });

  it('rejects armor.paidTonnage on other families and support BAR armor', () => {
    const forbiddenCases: Array<[string, Record<string, unknown>]> = [
      ['Vehicle', withArmorField(AC2_CARRIER, { paidTonnage: 3 })],
      [
        'VTOL',
        withArmorField(
          { ...AC2_CARRIER, unitType: 'VTOL' },
          { paidTonnage: 3 },
        ),
      ],
      ['Support Vehicle', withArmorField(OUTRIDER_SV, { paidTonnage: 2 })],
      [
        'SupportVehicle',
        withArmorField(
          { ...OUTRIDER_SV, unitType: 'SupportVehicle' },
          { paidTonnage: 2 },
        ),
      ],
      [
        'Fixed-Wing Support BAR',
        withArmorField(BOOMERANG_FWS, { paidTonnage: 0.5 }),
      ],
      ['DropShip', withArmorField(ACHILLES_DROPSHIP, { paidTonnage: 20 })],
      [
        'JumpShip',
        withArmorField(
          { ...ACHILLES_DROPSHIP, unitType: 'JumpShip' },
          { paidTonnage: 20 },
        ),
      ],
      [
        'WarShip',
        withArmorField(
          { ...ACHILLES_DROPSHIP, unitType: 'WarShip' },
          { paidTonnage: 20 },
        ),
      ],
      [
        'Space Station',
        withArmorField(
          { ...ACHILLES_DROPSHIP, unitType: 'Space Station' },
          { paidTonnage: 20 },
        ),
      ],
      ['BattleArmor', withArmorField(ACHILEUS_BA, { paidTonnage: 1 })],
      [
        'Battle Armor',
        withArmorField(
          { ...ACHILEUS_BA, unitType: 'Battle Armor' },
          { paidTonnage: 1 },
        ),
      ],
      [
        'BATTLEARMOR',
        withArmorField(
          { ...ACHILEUS_BA, unitType: 'BATTLEARMOR' },
          { paidTonnage: 1 },
        ),
      ],
      [
        'Infantry',
        {
          ...INFANTRY,
          armor: { type: 'STANDARD', byArc: { NOSE: 0 }, paidTonnage: 1 },
        },
      ],
      ['ProtoMech', withArmorField(BASILISK_PROTO, { paidTonnage: 1 })],
    ];

    for (const [_label, unit] of forbiddenCases) {
      expect(UnitContract.safeParse(unit).success).toBe(false);
    }
  });
});

describe('recorded combat snapshot: armor.paidTonnage projection and strict exclusion', () => {
  const savedAtlas = { ...ATLAS, id: 'custom-byte-atlas' };

  const buildSavedFighter = () =>
    JSON.parse(
      JSON.stringify(
        serializeCustomAerospaceState(
          createDefaultAerospaceState({
            id: 'custom-paid-fighter',
            name: 'Paid Fighter',
            tonnage: 50,
            techBase: TechBase.INNER_SPHERE,
          }),
          {
            id: 'custom-paid-fighter',
            chassis: 'PaidFighter',
            variant: 'F1',
            era: Era.DARK_AGE,
          },
        ),
      ),
    ) as Record<string, unknown>;

  const buildSavedSmallCraft = () => {
    const base = createDefaultAerospaceState({
      id: 'custom-paid-sc',
      name: 'Paid SC',
      tonnage: 100,
      techBase: TechBase.INNER_SPHERE,
    });
    return JSON.parse(
      JSON.stringify(
        serializeCustomAerospaceState(
          {
            ...base,
            unitType: UnitType.SMALL_CRAFT,
            aerospaceSubType: AerospaceSubType.SMALL_CRAFT,
          },
          {
            id: 'custom-paid-sc',
            chassis: 'PaidSC',
            variant: 'SC1',
            era: Era.DARK_AGE,
          },
        ),
      ),
    ) as Record<string, unknown>;
  };

  const buildSavedVehicle = () =>
    JSON.parse(
      JSON.stringify(
        serializeCustomVehicleState(
          createDefaultVehicleState({
            id: 'custom-paid-veh',
            name: 'Paid Veh',
            tonnage: 50,
            techBase: TechBase.INNER_SPHERE,
          }),
          {
            id: 'custom-paid-veh',
            chassis: 'PaidVeh',
            variant: 'V1',
            era: Era.DARK_AGE,
          },
        ),
      ),
    ) as Record<string, unknown>;

  it('preserves the exact 22 BattleMech root keys, RISC field, and prior nested armor shape', () => {
    const rootKeys = Object.keys(customCombatSnapshotSchema.shape).sort();
    expect(rootKeys).toHaveLength(22);
    expect(rootKeys).toContain('riscHeatSinkOverrideKit');
    expect(
      Object.keys(customCombatSnapshotSchema.shape.armor.shape).sort(),
    ).toEqual(['allocation', 'type']);
  });

  it('does not add armor.paidTonnage to existing serialized custom saves across families', () => {
    const savedMech = serializeCustomUnitState(
      createDefaultUnitState({
        id: 'custom-legacy-mech',
        name: 'Legacy Mech',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
      {
        id: 'custom-legacy-mech',
        chassis: 'LegacyMech',
        variant: 'L1',
        era: Era.CLAN_INVASION,
      },
    );
    const savedFighter = buildSavedFighter();
    const savedSmallCraft = buildSavedSmallCraft();
    const savedVehicle = buildSavedVehicle();

    for (const saved of [
      savedMech,
      savedFighter,
      savedSmallCraft,
      savedVehicle,
    ]) {
      expect(saved.armor).toBeDefined();
      expect(saved.armor).not.toHaveProperty('paidTonnage');
      expect(UnitContract.parse(saved).armor).not.toHaveProperty('paidTonnage');
    }
  });

  it('projects library BattleMech armor.paidTonnage away with byte-identical legacy SHA-256 and preserves RISC kit', () => {
    const bare = projectCustomCombatSnapshot(savedAtlas);
    expect(bare).not.toBeNull();
    if (!bare) return;
    expect(sha256(bare)).toBe(ATLAS_RECORDED_SHA256);

    for (const paidTonnage of [0, 15.5, 19, undefined]) {
      const projected = projectCustomCombatSnapshot(
        withArmorField(savedAtlas, { paidTonnage }),
      );
      expect(projected).not.toBeNull();
      if (!projected) return;
      expect(projected).not.toHaveProperty('armor.paidTonnage');
      expect(JSON.stringify(projected)).toBe(JSON.stringify(bare));
      expect(sha256(projected)).toBe(ATLAS_RECORDED_SHA256);
    }

    const bareRisc = projectCustomCombatSnapshot({
      ...savedAtlas,
      riscHeatSinkOverrideKit: true,
    });
    const paidWithRisc = projectCustomCombatSnapshot({
      ...withArmorField(savedAtlas, { paidTonnage: 19 }),
      riscHeatSinkOverrideKit: true,
    });
    expect(bareRisc).not.toBeNull();
    expect(paidWithRisc).not.toBeNull();
    if (!bareRisc || !paidWithRisc) return;
    expect(paidWithRisc).not.toHaveProperty('armor.paidTonnage');
    expect(
      'riscHeatSinkOverrideKit' in paidWithRisc
        ? paidWithRisc.riscHeatSinkOverrideKit
        : undefined,
    ).toBe(true);
    expect(JSON.stringify(paidWithRisc)).toBe(JSON.stringify(bareRisc));

    const payload = JSON.parse(
      JSON.stringify(VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS.game_created),
    ) as { units: Array<Record<string, unknown>> };
    payload.units[0].unitRef = paidWithRisc.id;
    payload.units[0].customUnitDefinition = paidWithRisc;
    const upcasted = replayRegistry.upcast('game_created', 1, payload)
      .payload as {
      units: Array<{
        customUnitDefinition?: {
          riscHeatSinkOverrideKit?: unknown;
          armor?: Record<string, unknown>;
        };
      }>;
    };
    expect(
      upcasted.units[0].customUnitDefinition?.riscHeatSinkOverrideKit,
    ).toBe(true);
    expect(
      'paidTonnage' in (upcasted.units[0].customUnitDefinition?.armor ?? {}),
    ).toBe(false);
  });

  it('projects library Fighter and Small Craft armor.paidTonnage away with byte-identical snapshots', () => {
    for (const saved of [buildSavedFighter(), buildSavedSmallCraft()]) {
      const bare = projectCustomCombatSnapshot(saved);
      expect(bare).not.toBeNull();
      if (!bare) return;

      for (const paidTonnage of [0, 7.5, 15.5, undefined]) {
        const projected = projectCustomCombatSnapshot(
          withArmorField(saved, { paidTonnage }),
        );
        expect(projected).not.toBeNull();
        if (!projected) return;
        expect(projected).not.toHaveProperty('armor.paidTonnage');
        expect(JSON.stringify(projected)).toBe(JSON.stringify(bare));
      }

      const payload = JSON.parse(
        JSON.stringify(VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS.game_created),
      ) as { units: Array<Record<string, unknown>> };
      payload.units[0].unitRef = `aerospace:${bare.id}`;
      payload.units[0].customUnitDefinition = bare;
      expect(() =>
        replayRegistry.upcast('game_created', 1, payload),
      ).not.toThrow();
    }
  });

  it('rejects malformed or out-of-scope armor.paidTonnage at library projection', () => {
    const fighter = buildSavedFighter();
    const smallCraft = buildSavedSmallCraft();
    const vehicle = buildSavedVehicle();

    for (const invalid of [
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      '19',
      null,
      true,
    ]) {
      expect(
        projectCustomCombatSnapshot(
          withArmorField(savedAtlas, { paidTonnage: invalid }),
        ),
      ).toBeNull();
      expect(
        projectCustomCombatSnapshot(
          withArmorField(fighter, { paidTonnage: invalid }),
        ),
      ).toBeNull();
      expect(
        projectCustomCombatSnapshot(
          withArmorField(smallCraft, { paidTonnage: invalid }),
        ),
      ).toBeNull();
    }

    // Patchwork fighter carrying paidTonnage must be refused
    expect(
      projectCustomCombatSnapshot(
        withArmorField(fighter, {
          type: 'PATCHWORK',
          typeByArc: { NOSE: 0, LEFT_WING: 0, RIGHT_WING: 0, AFT: 0 },
          paidTonnage: 4,
        }),
      ),
    ).toBeNull();

    // Fixed-Wing Support (both BAR and non-BAR STANDARD) carrying paidTonnage must be refused
    expect(
      projectCustomCombatSnapshot({
        ...withArmorField(fighter, {
          type: 'BAR',
          barRating: 5,
          paidTonnage: 2,
        }),
        subType: 'FixedWingSupport',
      }),
    ).toBeNull();
    expect(
      projectCustomCombatSnapshot({
        ...withArmorField(fighter, { paidTonnage: 2 }),
        subType: 'FixedWingSupport',
      }),
    ).toBeNull();

    // Vehicle carrying paidTonnage must be refused; bare vehicle still projects cleanly
    expect(projectCustomCombatSnapshot(vehicle)).not.toBeNull();
    expect(
      projectCustomCombatSnapshot(withArmorField(vehicle, { paidTonnage: 5 })),
    ).toBeNull();
  });

  it('forbids armor.paidTonnage in strict recorded snapshots and GameCreated replay across all families', () => {
    const recordedMech = projectCustomCombatSnapshot(savedAtlas)!;
    const recordedFighter = projectCustomCombatSnapshot(buildSavedFighter())!;
    const recordedSmallCraft = projectCustomCombatSnapshot(
      buildSavedSmallCraft(),
    )!;
    const recordedVehicle = projectCustomCombatSnapshot(buildSavedVehicle())!;

    for (const paidTonnage of [15.5, 0, undefined]) {
      expect(
        customCombatSnapshotSchema.safeParse(
          withArmorField(recordedMech as Record<string, unknown>, {
            paidTonnage,
          }),
        ).success,
      ).toBe(false);

      for (const recorded of [
        recordedMech,
        recordedFighter,
        recordedSmallCraft,
        recordedVehicle,
      ]) {
        expect(
          recordedCustomCombatSnapshotSchema.safeParse(
            withArmorField(recorded as Record<string, unknown>, {
              paidTonnage,
            }),
          ).success,
        ).toBe(false);
      }
    }

    for (const [unitRef, recorded] of [
      [recordedMech.id, recordedMech],
      [`aerospace:${recordedFighter.id}`, recordedFighter],
    ] as const) {
      const payload = JSON.parse(
        JSON.stringify(VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS.game_created),
      ) as { units: Array<Record<string, unknown>> };
      payload.units[0].unitRef = unitRef;
      payload.units[0].customUnitDefinition = withArmorField(
        recorded as Record<string, unknown>,
        { paidTonnage: 10 },
      );
      expect(() => replayRegistry.upcast('game_created', 1, payload)).toThrow();
    }
  });
});
