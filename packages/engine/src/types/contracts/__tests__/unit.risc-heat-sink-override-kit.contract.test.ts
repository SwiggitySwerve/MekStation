/**
 * unit.risc-heat-sink-override-kit.contract.test.ts
 *
 * Optional top-level BattleMech `riscHeatSinkOverrideKit` contract and recorded
 * combat snapshot transport (C3 contract slice, C4 snapshot inclusion 21 -> 22).
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 citations:
 * - MtfFile.java:152 (`HEAT_SINK_KIT = "heat sink kit:"`)
 * - MtfFile.java:277-282,313,1645-1648 (reads exact header into Mek boolean)
 * - Mek.java:233 (`RISC_HEAT_SINK_OVERRIDE_KIT = "RISC Heat Sink Override Kit"`)
 * - Mek.java:5326-5330 (MTF writer emits header only when installed)
 * - Mek.java:6619-6625 (`setRiscHeatSinkOverrideKit` / `hasRiscHeatSinkOverrideKit`)
 * - MekBVCalculator.java:476-478 (x1.01 BV modifier; owned separately by C1)
 * - HeatResolver.java:718-720,753+ (in-play shutdown/engine-crit rule; owned by C4)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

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
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import {
  serializeCustomAerospaceState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

// Type-level contract assertions (checked by tsc; no runtime effect):
export const contractKitTrue: IUnitContract['riscHeatSinkOverrideKit'] = true;
export const serializedKitTrue: ISerializedUnit['riscHeatSinkOverrideKit'] = true;
type MechCombatSnapshot = Extract<
  CustomCombatSnapshot,
  { unitType: 'BattleMech' }
>;
export const snapshotKitTrue: MechCombatSnapshot['riscHeatSinkOverrideKit'] = true;

const ATLAS_RECORDED_SHA256 =
  'cdae21a4bd666705bcce2957dcefd5a7f3a84a4519dab403c89da57e04201061';

const UNIT_SCHEMA = JSON.parse(
  fs.readFileSync(
    path.join(process.cwd(), 'public/data/equipment/_schema/unit-schema.json'),
    'utf-8',
  ),
) as {
  properties: Record<string, { type?: string; default?: unknown }>;
};

const ATLAS = JSON.parse(
  fs.readFileSync(
    path.join(
      process.cwd(),
      'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
    ),
    'utf-8',
  ),
) as Record<string, unknown>;

const BATTLEAXE_RISC = JSON.parse(
  fs.readFileSync(
    path.join(
      process.cwd(),
      'public/data/units/battlemechs/6-dark-age/standard/BattleAxe BKX-RISC.json',
    ),
    'utf-8',
  ),
) as Record<string, unknown>;

const replayRegistry = new ReplaySchemaRegistry({
  events: COMBAT_LIFECYCLE_BASELINE_SCHEMA_PACK,
});

describe('unit contract: riscHeatSinkOverrideKit', () => {
  it('declares riscHeatSinkOverrideKit as an optional boolean with no schema default', () => {
    const prop = UNIT_SCHEMA.properties.riscHeatSinkOverrideKit;
    expect(prop).toBeDefined();
    expect(prop.type).toBe('boolean');
    expect('default' in prop).toBe(false);
    expect(UnitContract.options[0].shape).toHaveProperty(
      'riscHeatSinkOverrideKit',
    );
  });

  it('preserves absence for legacy BattleMechs without fabricating false', () => {
    expect('riscHeatSinkOverrideKit' in ATLAS).toBe(false);
    expect(BATTLEAXE_RISC.riscHeatSinkOverrideKit).toBe(true);

    const parsedAtlas = UnitContract.parse(ATLAS);
    expect('riscHeatSinkOverrideKit' in parsedAtlas).toBe(false);
    expect(parsedAtlas.riscHeatSinkOverrideKit).toBeUndefined();

    const { riscHeatSinkOverrideKit: _kit, ...legacy } = BATTLEAXE_RISC;
    const parsedRisc = UnitContract.parse(legacy);
    expect('riscHeatSinkOverrideKit' in parsedRisc).toBe(false);
    expect(parsedRisc.riscHeatSinkOverrideKit).toBeUndefined();
  });

  it('accepts and retains riscHeatSinkOverrideKit: true on mech unit types', () => {
    for (const unitType of ['BattleMech', 'OmniMech', 'IndustrialMech']) {
      const result = UnitContract.safeParse({
        ...ATLAS,
        unitType,
        riscHeatSinkOverrideKit: true,
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.riscHeatSinkOverrideKit).toBe(true);
      }
    }

    const strictMech = UnitContract.options[0].strict().safeParse({
      ...ATLAS,
      riscHeatSinkOverrideKit: true,
    });
    expect(strictMech.success).toBe(true);
  });

  it('admits boolean false on UnitContract as no kit while rejecting non-boolean values', () => {
    const parsedFalse = UnitContract.safeParse({
      ...ATLAS,
      riscHeatSinkOverrideKit: false,
    });
    expect(parsedFalse.success).toBe(true);

    for (const invalid of [
      'true',
      'RISC Heat Sink Override Kit',
      1,
      0,
      null,
      {},
      [],
    ]) {
      expect(
        UnitContract.safeParse({
          ...ATLAS,
          riscHeatSinkOverrideKit: invalid,
        }).success,
      ).toBe(false);
    }
  });
});

describe('recorded combat snapshot: riscHeatSinkOverrideKit transport', () => {
  const savedAtlas = { ...ATLAS, id: 'custom-byte-atlas' };

  it('widens customCombatSnapshotSchema from 21 to 22 keys with riscHeatSinkOverrideKit', () => {
    const keys = Object.keys(customCombatSnapshotSchema.shape).sort();
    expect(keys).toHaveLength(22);
    expect(keys).toContain('riscHeatSinkOverrideKit');
  });

  it('preserves absence and exact legacy Atlas SHA-256 digest when the field is absent', () => {
    const projected = projectCustomCombatSnapshot(savedAtlas);
    expect(projected).not.toBeNull();
    if (!projected) return;

    expect('riscHeatSinkOverrideKit' in projected).toBe(false);
    const bytes = JSON.stringify(projected);
    const sha = crypto.createHash('sha256').update(bytes).digest('hex');
    expect(sha).toBe(ATLAS_RECORDED_SHA256);

    const direct = customCombatSnapshotSchema.strip().parse(savedAtlas);
    expect('riscHeatSinkOverrideKit' in direct).toBe(false);
    expect(JSON.stringify(direct)).toBe(bytes);
  });

  it('retains riscHeatSinkOverrideKit: true through projection, recorded schema, and GameCreated replay registry', () => {
    const baseline = projectCustomCombatSnapshot(savedAtlas);
    const withKit = projectCustomCombatSnapshot({
      ...savedAtlas,
      riscHeatSinkOverrideKit: true,
    });
    expect(baseline).not.toBeNull();
    expect(withKit).not.toBeNull();
    if (!baseline || !withKit) return;

    expect('riscHeatSinkOverrideKit' in withKit).toBe(true);
    expect(
      'riscHeatSinkOverrideKit' in withKit
        ? withKit.riscHeatSinkOverrideKit
        : undefined,
    ).toBe(true);
    expect(Object.keys(withKit)).toHaveLength(Object.keys(baseline).length + 1);
    expect(recordedCustomCombatSnapshotSchema.safeParse(withKit).success).toBe(
      true,
    );

    const payload = JSON.parse(
      JSON.stringify(VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS.game_created),
    ) as {
      units: Array<Record<string, unknown>>;
    };
    payload.units[0].unitRef = withKit.id;
    payload.units[0].customUnitDefinition = withKit;
    const upcasted = replayRegistry.upcast('game_created', 1, payload)
      .payload as {
      units: Array<{ customUnitDefinition?: Record<string, unknown> }>;
    };
    expect(
      upcasted.units[0].customUnitDefinition?.riscHeatSinkOverrideKit,
    ).toBe(true);
  });

  it('canonicalizes riscHeatSinkOverrideKit: false to absence on projection and refuses false on strict recorded snapshots', () => {
    const baseline = projectCustomCombatSnapshot(savedAtlas);
    const fromFalse = projectCustomCombatSnapshot({
      ...savedAtlas,
      riscHeatSinkOverrideKit: false,
    });
    expect(baseline).not.toBeNull();
    expect(fromFalse).not.toBeNull();
    if (!baseline || !fromFalse) return;

    expect('riscHeatSinkOverrideKit' in fromFalse).toBe(false);
    expect(JSON.stringify(fromFalse)).toBe(JSON.stringify(baseline));
    const sha = crypto
      .createHash('sha256')
      .update(JSON.stringify(fromFalse))
      .digest('hex');
    expect(sha).toBe(ATLAS_RECORDED_SHA256);

    expect(
      customCombatSnapshotSchema.safeParse({
        ...baseline,
        riscHeatSinkOverrideKit: false,
      }).success,
    ).toBe(false);
    expect(
      recordedCustomCombatSnapshotSchema.safeParse({
        ...baseline,
        riscHeatSinkOverrideKit: false,
      }).success,
    ).toBe(false);
  });

  it('rejects malformed riscHeatSinkOverrideKit values at both projection and recorded snapshot boundaries', () => {
    const baseline = projectCustomCombatSnapshot(savedAtlas);
    expect(baseline).not.toBeNull();
    if (!baseline) return;

    for (const invalid of ['true', 1, 0, null]) {
      expect(
        projectCustomCombatSnapshot({
          ...savedAtlas,
          riscHeatSinkOverrideKit: invalid,
        }),
      ).toBeNull();
      expect(
        customCombatSnapshotSchema.safeParse({
          ...baseline,
          riscHeatSinkOverrideKit: invalid,
        }).success,
      ).toBe(false);
    }
  });

  it.each([
    [
      'vehicle',
      () =>
        serializeCustomVehicleState(
          createDefaultVehicleState({
            id: 'custom-risc-neg-veh',
            name: 'Neg Veh',
            tonnage: 50,
            techBase: TechBase.INNER_SPHERE,
          }),
          {
            id: 'custom-risc-neg-veh',
            chassis: 'NegVeh',
            variant: 'V1',
            era: Era.DARK_AGE,
          },
        ),
    ],
    [
      'aerospace',
      () =>
        serializeCustomAerospaceState(
          createDefaultAerospaceState({
            id: 'custom-risc-neg-aero',
            name: 'Neg Aero',
            tonnage: 50,
            techBase: TechBase.INNER_SPHERE,
          }),
          {
            id: 'custom-risc-neg-aero',
            chassis: 'NegAero',
            variant: 'A1',
            era: Era.DARK_AGE,
          },
        ),
    ],
  ] as const)(
    'excludes riscHeatSinkOverrideKit from %s recorded snapshots and preserves bytes',
    (_family, buildSaved) => {
      const saved = JSON.parse(JSON.stringify(buildSaved())) as Record<
        string,
        unknown
      >;
      const bare = projectCustomCombatSnapshot(saved);
      const withKitTrue = projectCustomCombatSnapshot({
        ...saved,
        riscHeatSinkOverrideKit: true,
      });
      const withKitFalse = projectCustomCombatSnapshot({
        ...saved,
        riscHeatSinkOverrideKit: false,
      });
      expect(bare).not.toBeNull();
      expect(withKitTrue).not.toBeNull();
      expect(withKitFalse).not.toBeNull();
      if (!bare || !withKitTrue || !withKitFalse) return;

      expect('riscHeatSinkOverrideKit' in withKitTrue).toBe(false);
      expect(JSON.stringify(withKitTrue)).toBe(JSON.stringify(bare));
      expect(JSON.stringify(withKitFalse)).toBe(JSON.stringify(bare));

      expect(
        recordedCustomCombatSnapshotSchema.safeParse({
          ...bare,
          riscHeatSinkOverrideKit: true,
        }).success,
      ).toBe(false);
      expect(
        recordedCustomCombatSnapshotSchema.safeParse({
          ...bare,
          riscHeatSinkOverrideKit: false,
        }).success,
      ).toBe(false);
    },
  );
});
