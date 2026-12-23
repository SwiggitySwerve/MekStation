/**
 * Conventional Infantry carrying/transport weight adapter & end-to-end parity tests.
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `ConvInfantry.java:2153-2155` (`getWeight() -> TestInfantry.getWeight(this)`)
 *   - `TestInfantry.java:550-553,565-674` (motive multipliers, beast mounts,
 *     specializations, Anti-Mek gear, field weapons + ammo, `Ceil.HALF_TON`,
 *     no armor-kit mass)
 *   - `BLKInfantryFile.java:78-111,229-260`
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `PrintInfantry.java:128` (`String.format("%.1f tons", infantry.getWeight())`)
 */

import fs from 'node:fs';
import path from 'node:path';

import { buildInfantryUnitObject } from '@/components/customizer/infantry/buildInfantryUnitObject';
import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { extractInfantryData } from '@/services/printing/recordsheet/dataExtractors.infantry';
import {
  bindInfantry,
  formatInfantrySheetTransportWeight,
  TRANSPORT_WEIGHT_UNAVAILABLE_TEXT,
} from '@/services/printing/svgRecordSheetRenderer/infantry/bindings';
import { INFANTRY_TEMPLATE_IDS } from '@/services/printing/svgRecordSheetRenderer/templateElementIds';
import {
  DEFAULT_CUSTOM_UNIT_METADATA,
  projectCustomUnitMetadata,
} from '@/services/units/customUnitMetadata';
import { createInfantryHandler } from '@/services/units/handlers/InfantryUnitHandler';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { getEraForYear } from '@/types/temporal/Era';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  calculateInfantryTransportWeight,
  computeInfantryStateBV,
  computeInfantryStateCarryingWeight,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromState,
  computeInfantryCarryingWeightFromUnit,
  type InfantryCarryingWeightUnitInput,
} from '@/utils/construction/infantry/carryingWeight';
import {
  buildFieldGun,
  FIELD_GUN_CATALOG,
} from '@/utils/construction/infantry/fieldGuns';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { computeInfantrySourceConstruction } from '@/utils/construction/infantry/sourceWeight';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer.smallUnits';

const INFANTRY_DIR = path.join(process.cwd(), 'public/data/units/infantry');
const INFANTRY_INDEX = JSON.parse(
  fs.readFileSync(path.join(INFANTRY_DIR, 'index.json'), 'utf8'),
) as { units: ReadonlyArray<{ id: string; path: string }> };

function loadCatalogInfantry(id: string): IUnitContract {
  const entry = INFANTRY_INDEX.units.find((u) => u.id === id);
  if (!entry) throw new Error(`Missing catalog infantry fixture: ${id}`);
  const raw = JSON.parse(
    fs.readFileSync(path.join(INFANTRY_DIR, entry.path), 'utf8'),
  );
  return UnitContract.parse(raw);
}

function openCatalogState(id: string): {
  contract: IUnitContract;
  state: InfantryState;
} {
  const contract = loadCatalogInfantry(id);
  const mapped = mapInfantryDefinition(contract);
  const store = createInfantryStore({
    ...createDefaultInfantryState(mapped),
    ...mapped,
  });
  return { contract, state: store.getState() };
}

function requiredFieldGun(id: string) {
  const entry = FIELD_GUN_CATALOG.find((g) => g.id === id);
  if (!entry) throw new Error(`Missing field gun catalog entry: ${id}`);
  return buildFieldGun(entry);
}

describe('computeInfantryCarryingWeightFromState — pinned TestInfantry parity', () => {
  it('computes all non-beast motives via TestInfantry.getWeight multipliers and Ceil.HALF_TON', () => {
    const cases: ReadonlyArray<{
      label: string;
      patch: Partial<InfantryState>;
      expectedExact: number;
      expectedDesign: number;
    }> = [
      {
        label: 'Foot (28 × 0.085 = 2.38 -> 2.5 t)',
        patch: {
          infantryMotive: InfantryMotive.FOOT,
          motionType: SquadMotionType.FOOT,
          platoonComposition: { squads: 4, troopersPerSquad: 7 },
          squadSize: 7,
          numberOfSquads: 4,
        },
        expectedExact: 2.38,
        expectedDesign: 2.5,
      },
      {
        label: 'Jump (21 × 0.165 = 3.465 -> 3.5 t)',
        patch: {
          infantryMotive: InfantryMotive.JUMP,
          motionType: SquadMotionType.JUMP,
          platoonComposition: { squads: 3, troopersPerSquad: 7 },
          squadSize: 7,
          numberOfSquads: 3,
        },
        expectedExact: 3.465,
        expectedDesign: 3.5,
      },
      {
        label: 'Motorized (28 × 0.195 = 5.46 -> 5.5 t)',
        patch: {
          infantryMotive: InfantryMotive.MOTORIZED,
          motionType: SquadMotionType.MOTORIZED,
          platoonComposition: { squads: 4, troopersPerSquad: 7 },
          squadSize: 7,
          numberOfSquads: 4,
        },
        expectedExact: 5.46,
        expectedDesign: 5.5,
      },
      {
        label: 'Mechanized Wheeled (20 × 1.0 = 20 -> 20 t)',
        patch: {
          infantryMotive: InfantryMotive.MECHANIZED_WHEELED,
          motionType: SquadMotionType.WHEELED,
          platoonComposition: { squads: 4, troopersPerSquad: 5 },
          squadSize: 5,
          numberOfSquads: 4,
        },
        expectedExact: 20,
        expectedDesign: 20,
      },
      {
        label: 'Mechanized Tracked (18 × 1.0 = 18 -> 18 t)',
        patch: {
          infantryMotive: InfantryMotive.MECHANIZED_TRACKED,
          motionType: SquadMotionType.TRACKED,
          platoonComposition: { squads: 3, troopersPerSquad: 6 },
          squadSize: 6,
          numberOfSquads: 3,
        },
        expectedExact: 18,
        expectedDesign: 18,
      },
      {
        label: 'Mechanized Hover (15 × 1.0 = 15 -> 15 t)',
        patch: {
          infantryMotive: InfantryMotive.MECHANIZED_HOVER,
          motionType: SquadMotionType.HOVER,
          platoonComposition: { squads: 3, troopersPerSquad: 5 },
          squadSize: 5,
          numberOfSquads: 3,
        },
        expectedExact: 15,
        expectedDesign: 15,
      },
      {
        label: 'Mechanized VTOL (16 × 1.9 = 30.4 -> 30.5 t)',
        patch: {
          infantryMotive: InfantryMotive.MECHANIZED_VTOL,
          motionType: SquadMotionType.VTOL,
          platoonComposition: { squads: 4, troopersPerSquad: 4 },
          squadSize: 4,
          numberOfSquads: 4,
        },
        expectedExact: 30.4,
        expectedDesign: 30.5,
      },
      {
        label: 'Foot SCUBA / UMU (12 × 0.135 = 1.62 -> 2.0 t)',
        patch: {
          infantryMotive: InfantryMotive.FOOT,
          motionType: SquadMotionType.UMU,
          umuMP: 1,
          platoonComposition: { squads: 2, troopersPerSquad: 6 },
          squadSize: 6,
          numberOfSquads: 2,
        },
        expectedExact: 1.62,
        expectedDesign: 2,
      },
      {
        label: 'Motorized SCUBA / UMU > 1 (12 × 0.295 = 3.54 -> 4.0 t)',
        patch: {
          infantryMotive: InfantryMotive.FOOT,
          motionType: SquadMotionType.UMU,
          umuMP: 2,
          platoonComposition: { squads: 2, troopersPerSquad: 6 },
          squadSize: 6,
          numberOfSquads: 2,
        },
        expectedExact: 3.54,
        expectedDesign: 4,
      },
    ];

    for (const c of cases) {
      const state: InfantryState = {
        ...createDefaultInfantryState(),
        ...c.patch,
      };
      const result = computeInfantryCarryingWeightFromState(state);
      expect({ label: c.label, available: result.available }).toEqual({
        label: c.label,
        available: true,
      });
      if (!result.available) continue;
      expect(result.weightExact).toBeCloseTo(c.expectedExact, 6);
      expect(result.weightDesign).toBe(c.expectedDesign);
      expect(calculateInfantryTransportWeight(state)).toBe(c.expectedDesign);
    }
  });

  it('adds zero weight for armor kits while preserving armor-kit BV effect', () => {
    const bare = createDefaultInfantryState({
      platoonComposition: { squads: 4, troopersPerSquad: 7 },
    });
    const flak: InfantryState = { ...bare, armorKit: InfantryArmorKit.FLAK };
    const clan: InfantryState = { ...bare, armorKit: InfantryArmorKit.CLAN };
    const env: InfantryState = {
      ...bare,
      armorKit: InfantryArmorKit.ENVIRONMENTAL,
    };

    // TestInfantry.java:580-666 — 28 × 0.085 = 2.38 -> 2.5 t regardless of kit.
    expect(calculateInfantryTransportWeight(bare)).toBe(2.5);
    expect(calculateInfantryTransportWeight(flak)).toBe(2.5);
    expect(calculateInfantryTransportWeight(clan)).toBe(2.5);
    expect(calculateInfantryTransportWeight(env)).toBe(2.5);

    // BV still reflects kit protection: the Clan kit's divisor is 2, Flak's is 1
    // (MiscType.java, 48fcb2f64), so Flak adds nothing.
    expect(computeInfantryStateBV(flak).final).toBe(
      computeInfantryStateBV(bare).final,
    );
    expect(computeInfantryStateBV(clan).final).toBeGreaterThan(
      computeInfantryStateBV(bare).final,
    );
  });

  it('computes beast mounts (1-per-creature, multi-per-creature, custom) and updates live on edit', () => {
    const base = createDefaultInfantryState();
    const branth: InfantryState = {
      ...base,
      motionType: SquadMotionType.BEAST,
      beastMount: 'Beast:Branth',
      platoonComposition: { squads: 1, troopersPerSquad: 7 },
      squadSize: 7,
      numberOfSquads: 1,
    };
    const branthRes = computeInfantryCarryingWeightFromState(branth);
    expect(branthRes.available).toBe(true);
    if (branthRes.available) {
      expect(branthRes.weightExact).toBeCloseTo((0.72 + 0.2) * 7, 6);
      expect(branthRes.weightDesign).toBe(6.5);
    }

    const hipposaur: InfantryState = {
      ...base,
      motionType: SquadMotionType.BEAST,
      beastMount: 'Beast:Hipposaur',
      platoonComposition: { squads: 4, troopersPerSquad: 2 },
      squadSize: 2,
      numberOfSquads: 4,
    };
    const hippoRes = computeInfantryCarryingWeightFromState(hipposaur);
    expect(hippoRes.available).toBe(true);
    if (hippoRes.available) {
      expect(hippoRes.weightExact).toBeCloseTo((35.5 + 0.2 * 2) * 4, 6);
      expect(hippoRes.weightDesign).toBe(144);
    }

    // Live store switch away from Hipposaur library unit drops stale beast mount.
    const opened = openCatalogState(
      'beast-infantry-hipposaur-auto-rifle-auto-cannon',
    );
    const store = createInfantryStore(opened.state);
    expect(calculateInfantryTransportWeight(store.getState())).toBe(144);
    store.getState().setInfantryMotive(InfantryMotive.JUMP);
    // PLATOON_DEFAULTS[JUMP]: 5 squads × 5 troopers = 25 × 0.165 = 4.125 -> 4.5 t
    expect(calculateInfantryTransportWeight(store.getState())).toBe(4.5);
  });

  it('reports the native ceiling without billing another half ton for a binary64 tail', () => {
    // TestInfantry.java:550-553,601-658 (MegaMek 48fcb2f64).
    const state = {
      ...createDefaultInfantryState({
        platoonComposition: { squads: 2, troopersPerSquad: 5 },
      }),
      specialization: InfantrySpecialization.PARATROOPER,
      hasAntiMechTraining: true,
    };
    const result = computeInfantryStateCarryingWeight(state);
    expect(result).toMatchObject({
      available: true,
      weightExact: 1.5000000000000002,
      weightRounded: 1.5,
      weightDesign: 2,
      carryingTons: 1.5,
    });
    expect(calculateInfantryTransportWeight(state)).toBe(1.5);
    expect(
      calculateInfantryTransportWeight({
        ...state,
        platoonComposition: { squads: 1, troopersPerSquad: 11 },
      }),
    ).toBe(2);
  });

  it('includes specializations (Engineers, Paratroops, Paramedics), Anti-Mek gear, and field guns', () => {
    const base = createDefaultInfantryState({
      platoonComposition: { squads: 4, troopersPerSquad: 7 },
    });
    // Engineers (+0.1): 28 × 0.185 = 5.18 -> 5.5 t
    expect(
      calculateInfantryTransportWeight({
        ...base,
        specialization: InfantrySpecialization.ENGINEER,
      }),
    ).toBe(5.5);

    // Paratrooper (+0.05): 28 × 0.135 = 3.78 -> 4.0 t
    expect(
      calculateInfantryTransportWeight({
        ...base,
        specialization: InfantrySpecialization.PARATROOPER,
      }),
    ).toBe(4);

    // Anti-Mek training (+0.015): 28 × 0.10 = 2.8 -> 3.0 t
    expect(
      calculateInfantryTransportWeight({
        ...base,
        hasAntiMechTraining: true,
      }),
    ).toBe(3);

    // Motorized + AC/5 field gun (28 × 0.195 + 8 = 13.46 -> 13.5 t)
    const motorizedWithAc5: InfantryState = {
      ...base,
      infantryMotive: InfantryMotive.MOTORIZED,
      motionType: SquadMotionType.MOTORIZED,
      fieldGuns: [requiredFieldGun('ac5')],
    };
    const fgRes = computeInfantryCarryingWeightFromState(motorizedWithAc5);
    expect(fgRes.available).toBe(true);
    if (fgRes.available) {
      expect(fgRes.weightExact).toBeCloseTo(28 * 0.195 + 8, 6);
      expect(fgRes.weightDesign).toBe(13.5);
    }

    // All 13 approved editor field guns resolve cleanly without fallback.
    for (const entry of FIELD_GUN_CATALOG) {
      const res = computeInfantryCarryingWeightFromState({
        ...base,
        fieldGuns: [buildFieldGun(entry)],
      });
      expect(res.available).toBe(true);
      if (res.available) {
        expect(res.weightExact).toBeCloseTo(28 * 0.085 + entry.tonnage, 6);
      }
    }
  });

  it('handles incomplete or invalid editor state honestly without fabricating fallback mass', () => {
    const base = createDefaultInfantryState();

    const nanSquad = computeInfantryCarryingWeightFromState({
      ...base,
      platoonComposition: { squads: 4, troopersPerSquad: Number.NaN },
      squadSize: Number.NaN,
    });
    expect(nanSquad.available).toBe(false);
    expect(
      Number.isNaN(
        calculateInfantryTransportWeight({
          ...base,
          platoonComposition: { squads: 4, troopersPerSquad: Number.NaN },
          squadSize: Number.NaN,
        }),
      ),
    ).toBe(true);

    const zeroSquads = computeInfantryCarryingWeightFromState({
      ...base,
      platoonComposition: { squads: 0, troopersPerSquad: 7 },
      numberOfSquads: 0,
    });
    expect(zeroSquads.available).toBe(false);

    const missingBeast = computeInfantryCarryingWeightFromState({
      ...base,
      motionType: SquadMotionType.BEAST,
      beastMount: undefined,
    });
    expect(missingBeast.available).toBe(false);

    const invalidBeast = computeInfantryCarryingWeightFromState({
      ...base,
      motionType: SquadMotionType.BEAST,
      beastMount: 'Beast:Unicorn',
    });
    expect(invalidBeast.available).toBe(false);

    const unresolvedGun = computeInfantryCarryingWeightFromState({
      ...base,
      fieldGuns: [
        {
          weaponId: 'bogus-cannon',
          equipmentId: 'bogus-cannon',
          name: 'BogusFieldCannon',
          crewCount: 2,
          crew: 2,
          ammoRounds: 0,
        },
      ],
    });
    expect(unresolvedGun.available).toBe(false);
    if (!unresolvedGun.available) {
      expect(unresolvedGun.unresolved).toContain('BogusFieldCannon');
    }
  });
});

describe('computeInfantryCarryingWeightFromContract — reusable contract adapter', () => {
  it('computes carrying weight for canonical contracts and fails closed on missing/ambiguous data', () => {
    const hipposaur = loadCatalogInfantry(
      'beast-infantry-hipposaur-auto-rifle-auto-cannon',
    );
    const hippoRes = computeInfantryCarryingWeightFromContract(hipposaur);
    expect(hippoRes.available).toBe(true);
    if (hippoRes.available) {
      expect(hippoRes.weightExact).toBeCloseTo(143.6, 6);
      expect(hippoRes.weightDesign).toBe(144);
    }

    // Synthetic Microlite contract (1.4 t/trooper, TestInfantry.java:611)
    const microlite = computeInfantryCarryingWeightFromContract({
      unitType: 'Infantry',
      techBase: 'INNER_SPHERE',
      motionType: 'VTOL',
      motiveType: 'Microlite',
      platoon: { squadSize: 5, squadCount: 2 },
    });
    expect(microlite.available).toBe(true);
    if (microlite.available) {
      expect(microlite.weightExact).toBeCloseTo(14, 6);
      expect(microlite.weightDesign).toBe(14);
    }

    // Missing platoon -> unavailable
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'Infantry',
        motiveType: 'Leg',
      }).available,
    ).toBe(false);

    // Missing motion/motive -> unavailable
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'Infantry',
        platoon: { squadSize: 7, squadCount: 4 },
      }).available,
    ).toBe(false);

    // Beast without beastMount -> unavailable
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'Infantry',
        motionType: 'BEAST',
        platoon: { squadSize: 7, squadCount: 1 },
      }).available,
    ).toBe(false);

    // Ambiguous bare MECHANIZED -> unavailable
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'Infantry',
        motionType: 'MECHANIZED',
        platoon: { squadSize: 7, squadCount: 3 },
      }).available,
    ).toBe(false);

    // An embedded editor payload cannot override the contract family.
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'BattleMech',
        smallUnitEditor: createDefaultInfantryState({}),
      }).available,
    ).toBe(false);

    // Non-Infantry contract -> unavailable
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'BattleMech',
        motiveType: 'Leg',
        platoon: { squadSize: 7, squadCount: 4 },
      }).available,
    ).toBe(false);
  });
});

describe('computeInfantryCarryingWeightFromUnit — handler adapter', () => {
  it('computes carrying weight on non-native IInfantry and rejects ambiguous/incomplete units', () => {
    const unit: InfantryCarryingWeightUnitInput = {
      unitType: UnitType.INFANTRY,
      techBase: TechBase.INNER_SPHERE,
      squadSize: 7,
      numberOfSquads: 4,
      motionType: SquadMotionType.MOTORIZED,
      movement: { groundMP: 3, jumpMP: 0, umuMP: 0 },
      specialization: InfantrySpecialization.NONE,
      fieldGuns: [],
      hasAntiMechTraining: false,
    };

    const res = computeInfantryCarryingWeightFromUnit(unit);
    expect(res.available).toBe(true);
    if (res.available) {
      expect(res.weightExact).toBeCloseTo(28 * 0.195, 6);
      expect(res.weightDesign).toBe(5.5);
    }

    // Ambiguous bare MECHANIZED without concrete hull mode fails closed.
    const ambiguous = computeInfantryCarryingWeightFromUnit({
      ...unit,
      motionType: SquadMotionType.MECHANIZED,
    });
    expect(ambiguous.available).toBe(false);
  });
});

describe('20-design representative probe — contract, editor, sheet, save/reopen, BLK export/reparse parity', () => {
  // Exact 20 representative designs from probe-personnel-reopen-neon.json plus
  // Anti-Mek Gear and Mixed-Tech Clan field-gun controls.
  const PROBE_CASES: ReadonlyArray<{
    readonly tag: string;
    readonly unitId: string;
    readonly expectedDesign: number;
    readonly expectedSheetText: string;
  }> = [
    {
      tag: 'FOOT-standard',
      unitId: 'clan-heavy-foot-infantry-ebon-keshik-point',
      expectedDesign: 0.5,
      expectedSheetText: '0.5 tons',
    },
    {
      tag: 'JUMP-standard',
      unitId: 'jump-support-infantry-starcorps-jump-assault-infantry',
      expectedDesign: 3.5,
      expectedSheetText: '3.5 tons',
    },
    {
      tag: 'MOTORIZED-fieldgun',
      unitId: 'field-gun-infantry-motorized-batteries',
      expectedDesign: 42,
      expectedSheetText: '42.0 tons',
    },
    {
      tag: 'MECH-WHEELED',
      unitId: 'clan-anti-infantry-clan-jade-falcon-police',
      expectedDesign: 20,
      expectedSheetText: '20.0 tons',
    },
    {
      tag: 'MECH-TRACKED',
      unitId:
        'bridge-builder-engineers-take-the-time-iii-chi;-forty-eighth-division',
      expectedDesign: 13.5,
      expectedSheetText: '13.5 tons',
    },
    {
      tag: 'MECH-HOVER',
      unitId: 'surveillance-specialist-com-guards-battlefield-data-miners',
      expectedDesign: 11,
      expectedSheetText: '11.0 tons',
    },
    {
      tag: 'VTOL-Microcopter',
      unitId: 'vtol-infantry-hachiman-taro-enterprise-extraction-force',
      expectedDesign: 30.5,
      expectedSheetText: '30.5 tons',
    },
    {
      tag: 'SCUBA-Motorized',
      unitId: 'frogmen-blue-water-marine-response-teams-frogmen',
      expectedDesign: 4,
      expectedSheetText: '4.0 tons',
    },
    {
      tag: 'SUBMARINE',
      unitId: 'submersible-mechanized-infantry-kraken-unleashed-the-mermen',
      expectedDesign: 18,
      expectedSheetText: '18.0 tons',
    },
    {
      tag: 'BEAST-Branth',
      unitId: 'beast-infantry-aerial',
      expectedDesign: 6.5,
      expectedSheetText: '6.5 tons',
    },
    {
      tag: 'BEAST-Hipposaur',
      unitId: 'beast-infantry-hipposaur-auto-rifle-auto-cannon',
      expectedDesign: 144,
      expectedSheetText: '144.0 tons',
    },
    {
      tag: 'BEAST-Elephant',
      unitId: 'beast-infantry-elephant-auto-rifle-mg',
      expectedDesign: 32,
      expectedSheetText: '32.0 tons',
    },
    {
      tag: 'SPEC-engineers',
      unitId:
        'firefighter-twenty-fourth-hellfire-firefighting-battalion;-84th-avalon-li;-17th-avalon-hussars',
      expectedDesign: 4.5,
      expectedSheetText: '4.5 tons',
    },
    {
      tag: 'SPEC-paramedics',
      unitId: 'foot-squad-medic',
      expectedDesign: 1,
      expectedSheetText: '1.0 tons',
    },
    {
      tag: 'SPEC-paratroops',
      unitId: 'specops-paratrooper-mi6-extraction-team',
      expectedDesign: 3,
      expectedSheetText: '3.0 tons',
    },
    {
      tag: 'AUGMENTED-prosthetics',
      unitId: 'assault-commando-ebon-magistrate-shock-troops',
      expectedDesign: 1,
      expectedSheetText: '1.0 tons',
    },
    {
      tag: 'EXACT-VS-ROUNDED-DIFF',
      unitId: 'clan-space-marine-clan-snow-raven-space-marines',
      expectedDesign: 2,
      expectedSheetText: '2.0 tons',
    },
    {
      tag: 'MOTORIZED-bare',
      unitId: 'motorized-infantry-dark-caste-bandits',
      expectedDesign: 5,
      expectedSheetText: '5.0 tons',
    },
    {
      tag: 'MOTORIZED-XCT',
      unitId: 'motorized-xct-infantry-explorer-corps-hostile-environment',
      expectedDesign: 4,
      expectedSheetText: '4.0 tons',
    },
    {
      tag: 'SPACE-MARINE',
      unitId: 'space-marine-com-guards-warship-fleet-marine',
      expectedDesign: 2.5,
      expectedSheetText: '2.5 tons',
    },
    {
      tag: 'ANTIMEK-GEAR',
      unitId: 'anti-mech-jump-infantry-third-ueda-infantry',
      expectedDesign: 4,
      expectedSheetText: '4.0 tons',
    },
    {
      tag: 'MIXED-CLAN-FIELDGUN',
      unitId: 'clan-field-gun-point-tracked-ac10-advanced',
      expectedDesign: 33,
      expectedSheetText: '33.0 tons',
    },
  ];

  const exporter = getBlkExportService();
  const parser = new BlkParserService();
  const handler = createInfantryHandler();

  it.each(PROBE_CASES)(
    '$tag ($unitId): contract, editor, sheet, saved, and exported/reparsed BLK all match $expectedSheetText',
    ({ unitId, expectedDesign, expectedSheetText }) => {
      const { contract, state } = openCatalogState(unitId);

      // 1. Canonical contract carrying weight
      const fromContract = computeInfantryCarryingWeightFromContract(contract);
      expect(fromContract.available).toBe(true);
      if (!fromContract.available) return;
      expect(fromContract.weightDesign).toBe(expectedDesign);

      // 2. Editor state carrying weight + legacy calculateInfantryTransportWeight facade
      const fromState = computeInfantryStateCarryingWeight(state);
      expect(fromState.available).toBe(true);
      if (!fromState.available) return;
      expect(fromState.weightDesign).toBe(expectedDesign);
      expect(fromState.weightExact).toBeCloseTo(fromContract.weightExact, 6);
      expect(calculateInfantryTransportWeight(state)).toBe(expectedDesign);

      // 3. Record sheet builder -> extractor -> bindings
      const sheetInput = buildInfantryUnitObject({ ...state, source: state });
      expect(sheetInput.tonnage).toBe(expectedDesign);
      const sheetData = extractInfantryData(sheetInput);
      const bound = bindInfantry(sheetData);
      expect(bound.texts[INFANTRY_TEMPLATE_IDS.transportWt]).toBe(
        expectedSheetText,
      );

      // 4. Save format & legitimate 0t library metadata preserved, BV preserved
      const saved = serializeCustomSmallUnitState(state, {
        id: `custom-${unitId}`,
        chassis: state.chassis,
        variant: state.model || 'Custom',
        era: getEraForYear(state.year),
      });
      const meta = projectCustomUnitMetadata(
        saved,
        DEFAULT_CUSTOM_UNIT_METADATA,
      );
      expect(meta.success).toBe(true);
      if (meta.success) {
        expect(meta.data.tonnage).toBe(0);
      }
      expect(calculateUnitBV(saved)).toBe(state.bvBreakdown?.final);

      // Saved contract carrying weight matches too.
      const fromSaved = computeInfantryCarryingWeightFromContract(saved);
      expect(fromSaved.available).toBe(true);
      if (fromSaved.available) {
        expect(fromSaved.weightDesign).toBe(expectedDesign);
      }

      // 5. BLK export -> reparse -> TestInfantry source weight + handler calculateWeight
      const exported = exporter.export(state);
      expect(exported.success).toBe(true);
      if (!exported.success || !exported.content) return;
      const parsed = parser.parse(exported.content);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;
      const reparsed = computeInfantrySourceConstruction(parsed.data.document);
      expect(reparsed.available).toBe(true);
      if (reparsed.available) {
        expect(reparsed.weightExact).toBeCloseTo(fromContract.weightExact, 6);
        expect(reparsed.weightDesign).toBe(expectedDesign);
      }
      const handled = handler.parse(parsed.data.document);
      expect(handled.success).toBe(true);
      if (handled.success) {
        expect(handler.calculateWeight(handled.data.unit)).toBe(expectedDesign);
      }
    },
  );
});

describe('formatInfantrySheetTransportWeight & partial buildInfantryUnitObject', () => {
  it('formats finite positive weights to "%.1f tons" and non-finite/non-positive to unavailable', () => {
    expect(formatInfantrySheetTransportWeight(3)).toBe('3.0 tons');
    expect(formatInfantrySheetTransportWeight(6.5)).toBe('6.5 tons');
    expect(formatInfantrySheetTransportWeight(144)).toBe('144.0 tons');
    expect(formatInfantrySheetTransportWeight(Number.NaN)).toBe(
      TRANSPORT_WEIGHT_UNAVAILABLE_TEXT,
    );
    expect(formatInfantrySheetTransportWeight(0)).toBe(
      TRANSPORT_WEIGHT_UNAVAILABLE_TEXT,
    );
    expect(formatInfantrySheetTransportWeight(-2)).toBe(
      TRANSPORT_WEIGHT_UNAVAILABLE_TEXT,
    );
  });

  it('leaves transport tonnage unavailable when buildInfantryUnitObject receives partial input without source', () => {
    const s = createDefaultInfantryState();
    const unitObject = buildInfantryUnitObject({
      id: s.id,
      name: s.name,
      chassis: s.chassis,
      model: s.model,
      techBase: s.techBase,
      rulesLevel: s.rulesLevel,
      year: s.year,
      platoonComposition: s.platoonComposition,
      infantryMotive: s.infantryMotive,
      armorKit: s.armorKit,
      primaryWeapon: s.primaryWeapon,
      primaryWeaponId: s.primaryWeaponId,
      secondaryWeapon: s.secondaryWeapon,
      secondaryWeaponId: s.secondaryWeaponId,
      secondaryWeaponCount: s.secondaryWeaponCount,
      fieldGuns: s.fieldGuns,
      specialization: s.specialization,
      hasAntiMechTraining: s.hasAntiMechTraining,
    });
    expect(Number.isNaN(unitObject.tonnage)).toBe(true);
    const bound = bindInfantry(extractInfantryData(unitObject));
    expect(bound.texts[INFANTRY_TEMPLATE_IDS.transportWt]).toBe(
      TRANSPORT_WEIGHT_UNAVAILABLE_TEXT,
    );
  });
});

describe('direct pinned mm-data@50f7efef BLK parity', () => {
  const parser = new BlkParserService();
  const handler = createInfantryHandler();

  const blk = (pairs: ReadonlyArray<readonly [string, string]>) =>
    pairs.map(([k, v]) => `<${k}>\n${v}\n</${k}>`).join('\n');

  // Verbatim tag sets (fluff prose omitted) from mm-data@50f7efef0c9f775b0258f8283525ed4f906e1985
  const PINNED_BLKS: ReadonlyArray<{
    readonly unitId: string;
    readonly content: string;
    readonly expectedExact: number;
    readonly expectedDesign: number;
    readonly expectedSheet: string;
  }> = [
    {
      unitId: 'beast-infantry-hipposaur-auto-rifle-auto-cannon',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'Beast Infantry (Hipposaur)'],
        ['Model', '(Auto-Rifle/Auto-Cannon)'],
        ['year', '2750'],
        ['type', 'IS Level 3'],
        ['motion_type', 'Beast:Hipposaur'],
        ['Troopers Equipment', 'Environment Suit, Hostile'],
        ['squad_size', '2'],
        ['squadn', '4'],
        ['secondn', '2'],
        ['Primary', 'InfantryAssaultRifle'],
        ['Secondary', 'Autocannon (Semi-Portable)'],
        ['specialization', '4096'],
      ]),
      expectedExact: 143.6,
      expectedDesign: 144,
      expectedSheet: '144.0 tons',
    },
    {
      unitId: 'beast-infantry-aerial',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'Beast Infantry'],
        ['Model', '(Aerial)'],
        ['year', '2300'],
        ['type', 'IS Level 3'],
        ['motion_type', 'Beast:Branth'],
        ['Troopers Equipment', 'Free Worlds League Infantry Kit'],
        ['squad_size', '7'],
        ['squadn', '1'],
        ['Primary', 'Elephant Gun'],
      ]),
      expectedExact: 6.44,
      expectedDesign: 6.5,
      expectedSheet: '6.5 tons',
    },
    {
      unitId: 'field-gun-infantry-motorized-batteries',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'Field Gun Infantry'],
        ['Model', '(Motorized Batteries)'],
        ['year', '2500'],
        ['type', 'IS Level 3'],
        ['motion_type', 'Motorized'],
        ['Troopers Equipment', 'Taurian Concordat/Calderon Infantry Kit'],
        [
          'Field Guns Equipment',
          Array(6).fill('Light Auto Cannon/5\nIS Ammo LAC/5').join('\n'),
        ],
        ['squad_size', '10'],
        ['squadn', '3'],
        ['secondn', '2'],
        ['Primary', 'InfantryAssaultRifle'],
        ['Secondary', 'Particle Cannon (Support)'],
      ]),
      expectedExact: 41.85,
      expectedDesign: 42,
      expectedSheet: '42.0 tons',
    },
    {
      unitId: 'vtol-infantry-hachiman-taro-enterprise-extraction-force',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'VTOL Infantry'],
        ['Model', 'Hachiman Taro Enterprise Extraction Force'],
        ['year', '3045'],
        ['type', 'IS Level 4'],
        ['motion_type', 'Microcopter'],
        ['Troopers Equipment', 'Myomer, Vest'],
        ['squad_size', '4'],
        ['squadn', '4'],
        ['Primary', 'InfantryAssaultRifle'],
      ]),
      expectedExact: 30.4,
      expectedDesign: 30.5,
      expectedSheet: '30.5 tons',
    },
    {
      unitId: 'foot-squad-medic',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'Foot Squad'],
        ['Model', '(Medic)'],
        ['year', '2500'],
        ['type', 'IS Level 3'],
        ['motion_type', 'Leg'],
        ['Troopers Equipment', 'Generic Infantry Kit'],
        ['squad_size', '7'],
        ['squadn', '1'],
        ['Primary', 'Rifle (Federated Long)'],
        ['specialization', '256'],
      ]),
      expectedExact: 0.945,
      expectedDesign: 1,
      expectedSheet: '1.0 tons',
    },
    {
      unitId: 'frogmen-blue-water-marine-response-teams-frogmen',
      content: blk([
        ['UnitType', 'Infantry'],
        ['Name', 'Frogmen'],
        ['Model', 'Blue Water Marine Response Teams (Frogmen)'],
        ['year', '2500'],
        ['type', 'IS Level 3'],
        ['motion_type', 'Motorized SCUBA'],
        ['Troopers Equipment', 'Flak, Standard'],
        ['squad_size', '6'],
        ['squadn', '2'],
        ['secondn', '1'],
        ['Primary', 'InfantryFederatedBarrettM61A'],
        ['Secondary', 'Support Laser'],
        ['specialization', '4096'],
      ]),
      expectedExact: 3.54,
      expectedDesign: 4,
      expectedSheet: '4.0 tons',
    },
  ];

  it.each(PINNED_BLKS)(
    '$unitId matches pinned BLK source, handler, contract, editor state, and sheet ($expectedSheet)',
    ({ unitId, content, expectedExact, expectedDesign, expectedSheet }) => {
      const parsed = parser.parse(content);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const blkWeight = computeInfantrySourceConstruction(parsed.data.document);
      expect(blkWeight.available).toBe(true);
      if (!blkWeight.available) return;
      expect(blkWeight.weightExact).toBeCloseTo(expectedExact, 6);
      expect(blkWeight.weightDesign).toBe(expectedDesign);

      const handled = handler.parse(parsed.data.document);
      expect(handled.success).toBe(true);
      if (!handled.success) return;
      expect(handler.calculateWeight(handled.data.unit)).toBe(expectedDesign);

      const { contract, state } = openCatalogState(unitId);
      const contractWeight =
        computeInfantryCarryingWeightFromContract(contract);
      expect(contractWeight.available).toBe(true);
      if (contractWeight.available) {
        expect(contractWeight.weightExact).toBeCloseTo(
          blkWeight.weightExact,
          6,
        );
        expect(contractWeight.weightDesign).toBe(blkWeight.weightDesign);
      }

      const stateWeight = computeInfantryCarryingWeightFromState(state);
      expect(stateWeight.available).toBe(true);
      if (stateWeight.available) {
        expect(stateWeight.weightExact).toBeCloseTo(blkWeight.weightExact, 6);
        expect(stateWeight.weightDesign).toBe(blkWeight.weightDesign);
      }
      expect(calculateInfantryTransportWeight(state)).toBe(expectedDesign);

      const bound = bindInfantry(
        extractInfantryData(
          buildInfantryUnitObject({ ...state, source: state }),
        ),
      );
      expect(bound.texts[INFANTRY_TEMPLATE_IDS.transportWt]).toBe(
        expectedSheet,
      );
    },
  );
});
