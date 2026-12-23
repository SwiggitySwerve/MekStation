/**
 * Real production validator behavioral probes for `showCorrectArmor` across all
 * 7 actual MegaMek consumer cells (6 verifier classes, 10 concrete subtypes).
 *
 * Reuses independent synthetic baselines from `CELL_DESIGN_SPECS`
 * (`scripts/unit-parity/unit-construction-behavior-designs.ts`), delegates catalog
 * readiness and production validator execution to `defaultCheckCatalog()` and
 * `evaluateProductionDesign()` (`scripts/unit-parity/unit-construction-behavior.ts`), and
 * shares the 4-variant boundary probe runner in
 * `scripts/unit-parity/unit-construction-behavior-boundary.ts`.
 *
 * Pinned reference commits (`config/reference-policy/derivation.json` `goalPins`):
 * - megamek:    `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - megameklab: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 * - mm-data:    `50f7efef0c9f775b0258f8283525ed4f906e1985`
 * - mekhq:      `e7adc2c6f3b17ec8ad243d30843e22207fe935e4`
 */
import type { IRawSerializedUnit } from '../../packages/engine/src/services/units/unitLoaderService';
import type {
  ISettingContext,
  LocalSetting,
} from './unit-construction-settings';

import {
  BEHAVIOR_GOAL_PINS,
  defaultCheckCatalog,
  evaluateProductionDesign,
  type BehaviorProbeStatus,
  type IRulePin,
  type IValidationOutcome,
} from './unit-construction-behavior';
import {
  buildSubtypeBoundaryProbeDesigns,
  probeBoundaryCell,
  type BoundaryProbeVariant,
  type IBoundaryBehaviorProbeOptions,
  type IBoundaryEvaluationRequest,
  type IBoundaryProbeConfig,
  type ISubtypeBoundaryProbeDesign,
  type ISubtypeBoundarySpecBuilder,
} from './unit-construction-behavior-boundary';
import {
  probeCellsById,
  removeBlkTag,
  replaceBlkTag,
  replaceBlkTransporterPrefix,
  toBehaviorLocalSetting,
  type ICellProbeResult,
} from './unit-construction-behavior-core';
import { CELL_DESIGN_SPECS } from './unit-construction-behavior-designs';

export const ARMOR_CONSUMER_CELL_IDS = [
  'aerospace/TestAero',
  'aerospace/TestSmallCraft',
  'battlearmor/TestBattleArmor',
  'battlemechs/TestMek',
  'capital/TestAdvancedAerospace',
  'capital/TestSmallCraft',
  'protomeks/TestProtoMek',
] as const;

export type ArmorConsumerCellId = (typeof ARMOR_CONSUMER_CELL_IDS)[number];

export const ARMOR_NON_CONSUMER_CELL_IDS = [
  'aerospace/TestSupportVehicle',
  'infantry/TestInfantry',
  'vehicles/TestSupportVehicle',
  'vehicles/TestTank',
] as const;

export type ArmorNonConsumerCellId =
  (typeof ARMOR_NON_CONSUMER_CELL_IDS)[number];

const MM = BEHAVIOR_GOAL_PINS.megamek;

/**
 * Exact `showCorrectArmor` call sites and XML/default sources verified against
 * local `goalPins.megamek` (`48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 */
export const ARMOR_RULE_PINS: Readonly<Record<string, IRulePin>> = {
  TestMek: {
    megamekCommit: MM,
    site: 'TestMek.java:757 -> TestMek.java:682-712 (TestEntity.java:266-268)',
    xmlSite: 'TestXMLOption.java:73-74,183-185; UnitVerifierOptions.xml:55-57',
  },
  TestProtoMek: {
    megamekCommit: MM,
    site: 'TestProtoMek.java:262 -> TestProtoMek.java:423-436,683-736; TestEntity.java:266-268,1106-1115',
    xmlSite:
      'TestXMLOption.java:73-74,183-185; UnitVerifierOptions.xml:104-106',
  },
  TestAero: {
    megamekCommit: MM,
    site: 'TestAero.java:819 -> TestAero.java:187-197,604-627; TestEntity.java:266-268,1106-1115',
    xmlSite: 'TestXMLOption.java:73-74,183-185; EntityVerifier.java:88-89',
  },
  TestSmallCraft: {
    megamekCommit: MM,
    site: 'TestSmallCraft.java:572 -> TestSmallCraft.java:107-139,514-529; TestEntity.java:266-268,1106-1115',
    xmlSite: 'TestXMLOption.java:73-74,183-185; EntityVerifier.java:88-89',
  },
  TestAdvancedAerospace: {
    megamekCommit: MM,
    site: 'TestAdvancedAerospace.java:673 -> TestAdvancedAerospace.java:140-152,617-632; TestEntity.java:266-268,1106-1115',
    xmlSite: 'TestXMLOption.java:73-74,183-185; EntityVerifier.java:88-89',
  },
  TestBattleArmor: {
    megamekCommit: MM,
    site: 'TestBattleArmor.java:1078 -> TestBattleArmor.java:576-588; BattleArmor.java:1592-1601; TestEntity.java:266-268',
    xmlSite: 'TestXMLOption.java:73-74,183-185; EntityVerifier.java:91-92',
  },
};

const NON_CONSUMER_REASONS: Readonly<Record<ArmorNonConsumerCellId, string>> = {
  'aerospace/TestSupportVehicle':
    'TestSupportVehicle.java:1040-1055 (pin 48fcb2f64) checks armor caps and over-allocation unconditionally without calling showCorrectArmor()',
  'infantry/TestInfantry':
    'TestInfantry.java:176-195 (pin 48fcb2f64) never calls showCorrectArmor() or correctArmor()',
  'vehicles/TestSupportVehicle':
    'TestSupportVehicle.java:1040-1055 (pin 48fcb2f64) checks armor caps and over-allocation unconditionally without calling showCorrectArmor()',
  'vehicles/TestTank':
    'TestTank.java:338-350 (pin 48fcb2f64) checks armor caps and over-allocation unconditionally without calling showCorrectArmor()',
};

export type ArmorProbeStatus = BehaviorProbeStatus | 'non-armor-rejection';

export type ArmorProbeVariant = BoundaryProbeVariant;

export type IArmorEvaluationRequest = IBoundaryEvaluationRequest;

export type IArmorBehaviorProbeOptions = IBoundaryBehaviorProbeOptions;

export type ISubtypeArmorProbeDesign = ISubtypeBoundaryProbeDesign;

export interface ISubtypeArmorObservation {
  readonly subtype: string;
  readonly expectedHandler: string;
  readonly owner: string;
  readonly status: Exclude<ArmorProbeStatus, 'inapplicable'>;
  readonly observed: boolean | null;
  readonly baseline: IValidationOutcome;
  readonly atLimit: IValidationOutcome;
  readonly overweight: IValidationOutcome;
  readonly overLimit: IValidationOutcome;
  readonly armorErrors: readonly string[];
  readonly nonArmorErrors: readonly string[];
  readonly mutation: string;
  readonly reason: string | null;
}

export type IArmorBehaviorCellResult = ICellProbeResult<
  'showCorrectArmor',
  ArmorProbeStatus,
  ISubtypeArmorObservation
>;

// --- BLK & Mech mutation builders (strictly derived from CELL_DESIGN_SPECS) --

const AEROSPACE_ARMOR_OWNER = (handler: string): string =>
  `packages/engine/src/services/units/handlers/${handler}.ts validate -> packages/engine/src/utils/construction/aerospace/sourceValidation.ts sourceArmorErrors -> packages/engine/src/utils/construction/aerospace/sourceArmor.ts`;

const SUBTYPE_ARMOR_BUILDERS: Readonly<
  Record<string, ISubtypeBoundarySpecBuilder>
> = {
  BattleMech: {
    owner:
      'packages/engine/src/services/validation/UnitValidationOrchestrator.ts validateUnit -> packages/engine/src/services/validation/rules/battlemech/BattleMechArmorLimits.ts (VAL-BM-013) via packages/engine/src/utils/validation/mechArmorValidation.ts',
    mutation:
      'Head armor 10 > 9 (RL 21 -> 20, mass-neutral 160 pts / exact 50.0 t)',
    build: (spec) => {
      if (spec.kind !== 'mech') {
        throw new Error('BattleMech armor probe requires mech spec');
      }
      const baseArmor = spec.baseline.armor;
      const baseAlloc = baseArmor?.allocation;
      if (!baseArmor || !baseAlloc) {
        throw new Error('BattleMech baseline is missing armor.allocation');
      }
      const overLimit: IRawSerializedUnit = {
        ...spec.baseline,
        armor: {
          ...baseArmor,
          allocation: {
            ...baseAlloc,
            HD: 10,
            RL: 20,
          },
        },
      };
      return {
        atLimit: spec.baseline,
        overLimit,
      };
    },
  },
  ProtoMek: {
    owner:
      'packages/engine/src/services/units/handlers/ProtoMechUnitHandler.ts validate -> packages/engine/src/utils/construction/protomech/armor.ts getProtoArmorErrors',
    mutation:
      'Head armor 5 > 4 (Torso 6 -> 4, mass-neutral 15 pts / exact 5.0 t)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('ProtoMek armor probe requires blk spec');
      }
      return {
        atLimit: replaceBlkTag(
          spec.baseline,
          'armor',
          ['4', '5', '2', '2', '2'],
          'armor',
        ),
        overLimit: replaceBlkTag(
          spec.baseline,
          'armor',
          ['5', '4', '2', '2', '2'],
          'armor',
        ),
      };
    },
  },
  AeroSpaceFighter: {
    owner: AEROSPACE_ARMOR_OWNER('AerospaceUnitHandler'),
    mutation:
      'Total armor 401 > 400 (50 t ASF max 8*tonnage; Nose reduced to ISSmallLaser, 39.5 t <= 50.0 t)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('AeroSpaceFighter armor probe requires blk spec');
      }
      const headroom = replaceBlkTag(
        spec.baseline,
        'Nose Equipment',
        ['ISSmallLaser'],
        'armor',
      );
      return {
        atLimit: replaceBlkTag(
          headroom,
          'armor',
          ['100', '100', '100', '100'],
          'armor',
        ),
        overLimit: replaceBlkTag(
          headroom,
          'armor',
          ['101', '100', '100', '100'],
          'armor',
        ),
      };
    },
  },
  ConvFighter: {
    owner: AEROSPACE_ARMOR_OWNER('ConventionalFighterUnitHandler'),
    mutation:
      'Total armor 31 > 30 (30 t ConvFighter max 1*tonnage; mass-neutral 2.0 t armor / exact 30.0 t)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('ConvFighter armor probe requires blk spec');
      }
      return {
        atLimit: replaceBlkTag(
          spec.baseline,
          'armor',
          ['8', '8', '7', '7'],
          'armor',
        ),
        overLimit: replaceBlkTag(
          spec.baseline,
          'armor',
          ['9', '8', '7', '7'],
          'armor',
        ),
      };
    },
  },
  SmallCraft: {
    owner: AEROSPACE_ARMOR_OWNER('SmallCraftUnitHandler'),
    mutation:
      'Armor 27.5 t (457 pts) > 27.0 t max (Aerodyne SI 6; cargobay 48 -> 23 t, 144.0 t <= 150.0 t)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('SmallCraft armor probe requires blk spec');
      }
      const headroom = replaceBlkTransporterPrefix(
        spec.baseline,
        'cargobay:',
        'cargobay:23.0:1:1::-1:0',
        'armor',
      );
      return {
        atLimit: replaceBlkTag(
          headroom,
          'armor',
          ['114', '114', '114', '114'],
          'armor',
        ),
        overLimit: replaceBlkTag(
          headroom,
          'armor',
          ['115', '114', '114', '114'],
          'armor',
        ),
      };
    },
  },
  DropShip: {
    owner: AEROSPACE_ARMOR_OWNER('DropShipUnitHandler'),
    mutation:
      'Armor 36.5 t (617 pts) > 36.0 t max (Spheroid SI 10; cargobay 1386 -> 1336 t, 1964.0 t <= 2000.0 t)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('DropShip armor probe requires blk spec');
      }
      const headroom = replaceBlkTransporterPrefix(
        spec.baseline,
        'cargobay:',
        'cargobay:1336.0:1:1::-1:0',
        'armor',
      );
      return {
        atLimit: replaceBlkTag(
          headroom,
          'armor',
          ['154', '154', '154', '154'],
          'armor',
        ),
        overLimit: replaceBlkTag(
          headroom,
          'armor',
          ['155', '154', '154', '154'],
          'armor',
        ),
      };
    },
  },
  WarShip: {
    owner: AEROSPACE_ARMOR_OWNER('WarShipUnitHandler'),
    mutation:
      'Armor 162.0 t (121 pts) > 160.0 t max (WarShip SI 40; cargobay 74440 -> 73940 t, 199602.0 t <= 200000.0 t)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('WarShip armor probe requires blk spec');
      }
      const headroom = replaceBlkTransporterPrefix(
        spec.baseline,
        'cargobay:',
        'cargobay:73940.0:1:1::-1:0',
        'armor',
      );
      return {
        atLimit: replaceBlkTag(
          headroom,
          'armor',
          ['20', '20', '20', '20', '20', '20'],
          'armor',
        ),
        overLimit: replaceBlkTag(
          headroom,
          'armor',
          ['21', '20', '20', '20', '20', '20'],
          'armor',
        ),
      };
    },
  },
  JumpShip: {
    owner: AEROSPACE_ARMOR_OWNER('JumpShipUnitHandler'),
    mutation:
      'Armor 56.5 t (45 pts) > 55.5 t max (JumpShip SI 1; cargobay 2506 -> 2006 t, 99511.5 t <= 100000.0 t)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('JumpShip armor probe requires blk spec');
      }
      const headroom = replaceBlkTransporterPrefix(
        spec.baseline,
        'cargobay:',
        'cargobay:2006.0:1:1::-1:0',
        'armor',
      );
      return {
        atLimit: replaceBlkTag(
          headroom,
          'armor',
          ['8', '8', '7', '7', '7', '7'],
          'armor',
        ),
        overLimit: replaceBlkTag(
          headroom,
          'armor',
          ['9', '8', '7', '7', '7', '7'],
          'armor',
        ),
      };
    },
  },
  SpaceStation: {
    owner: AEROSPACE_ARMOR_OWNER('SpaceStationUnitHandler'),
    mutation:
      'Armor 894.0 t (721 pts) > 893.0 t max (SpaceStation SI 5; cargobay 48596.5 -> 47596.5 t, 49826.5 t <= 50000.0 t)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('SpaceStation armor probe requires blk spec');
      }
      const headroom = replaceBlkTransporterPrefix(
        spec.baseline,
        'cargobay:',
        'cargobay:47596.5:1:1::-1:0',
        'armor',
      );
      return {
        atLimit: replaceBlkTag(
          headroom,
          'armor',
          ['120', '120', '120', '120', '120', '120'],
          'armor',
        ),
        overLimit: replaceBlkTag(
          headroom,
          'armor',
          ['121', '120', '120', '120', '120', '120'],
          'armor',
        ),
      };
    },
  },
  BattleArmor: {
    owner:
      'packages/engine/src/services/units/handlers/BattleArmorUnitHandler.ts validate -> packages/engine/src/utils/construction/battlearmor/validation.ts validateBattleArmorSource',
    mutation:
      'Armor 11 > 10 per trooper (Medium BA max 10; squad equipment removed, 875 kg <= 1000 kg/trooper)',
    build: (spec) => {
      if (spec.kind !== 'blk') {
        throw new Error('BattleArmor armor probe requires blk spec');
      }
      const headroom = removeBlkTag(spec.baseline, 'Squad Equipment', 'armor');
      return {
        atLimit: replaceBlkTag(headroom, 'armor', ['10'], 'armor'),
        overLimit: replaceBlkTag(headroom, 'armor', ['11'], 'armor'),
      };
    },
  },
};

/**
 * Derive each concrete subtype's `atLimit` and `overLimit` armor probe designs
 * directly from `CELL_DESIGN_SPECS[cellId]`.
 */
export function buildSubtypeArmorProbeDesigns(
  cellId: ArmorConsumerCellId,
): readonly ISubtypeArmorProbeDesign[] {
  return buildSubtypeBoundaryProbeDesigns(
    cellId,
    CELL_DESIGN_SPECS,
    SUBTYPE_ARMOR_BUILDERS,
    'armor',
  );
}

// --- Armor-specific error attribution ----------------------------------------

const ARMOR_WORD_RE = /\barmor\b/i;
const ARMOR_LIMIT_PHRASE_RE =
  /(exceeds|greater than|maximum|too many armor|more armor allocated|over[- ]?allocat|VAL-BM-013|VAL-BA-ARMOR)/i;
const NON_ARMOR_ERROR_RE =
  /(?:\b(?:overweight|weight overflow|VAL-UNIV-014|VAL-UNIV-015|VAL-BM-00[1-9]|VAL-BM-01[012]|critical\s*slots?|slot\s*overflow|slots?\s*too\s*many|unallocated|intro(?:duction)?\s*(?:year|date)|crew|officers?|quarters|heat\s*sinks?|gyro|cockpit|squad\s*size)\b|^Weight:\s|exceeds\s+(?:maximum\s+)?(?:unit\s+|design\s+)?weight)/i;

/**
 * True iff a validator diagnostic specifically attributes failure to armor
 * limits or armor over-allocation (never overweight, slot overflow, intro
 * dates, or other unrelated rules).
 */
export function isArmorLimitError(message: string): boolean {
  if (NON_ARMOR_ERROR_RE.test(message)) return false;
  return ARMOR_WORD_RE.test(message) && ARMOR_LIMIT_PHRASE_RE.test(message);
}

const ARMOR_PROBE_CONFIG: IBoundaryProbeConfig<
  'showCorrectArmor',
  'non-armor-rejection',
  ISubtypeArmorObservation
> = {
  key: 'showCorrectArmor',
  consumerCellIds: ARMOR_CONSUMER_CELL_IDS,
  nonConsumerReasons: NON_CONSUMER_REASONS,
  rulePins: ARMOR_RULE_PINS,
  cellSpecs: CELL_DESIGN_SPECS,
  builders: SUBTYPE_ARMOR_BUILDERS,
  probeName: 'armor',
  errorLabel: 'an armor-limit',
  nonMatchStatus: 'non-armor-rejection',
  nonMatchLabel: 'non-armor',
  isSpecificError: isArmorLimitError,
  defaultCheckCatalog,
  evaluateProductionDesign,
  toObservation: (base, armorErrors, nonArmorErrors) => ({
    ...base,
    armorErrors,
    nonArmorErrors,
  }),
};

/**
 * Probe `showCorrectArmor` for `(family, verifierClass)` by running every
 * concrete subtype's real production validator against:
 * - untouched `CELL_DESIGN_SPECS` `baseline` (must pass),
 * - `atLimit` armor-boundary control with same headroom (must pass),
 * - `overweight` liveness control (must fail to prove validation ran), and
 * - mass-legal `overLimit` armor mutation (+1 point over limit):
 *   - rejected exclusively by armor-limit errors -> `observed: true`
 *   - rejected by non-armor or mixed errors -> fail closed (`non-armor-rejection`)
 *   - accepted while `overweight` failed -> `observed: false`
 */
export function probeCellShowCorrectArmor(
  family: string,
  verifierClass: string,
  options: IArmorBehaviorProbeOptions = {},
): IArmorBehaviorCellResult {
  return probeBoundaryCell(ARMOR_PROBE_CONFIG, family, verifierClass, options);
}

/**
 * Adapter returning `unit-construction-settings.ts`'s `LocalSetting` contract
 * (`{ value, owner } | { gap }`) for `showCorrectArmor`.
 */
export function armorBehaviorLocalSetting(
  ctx: Pick<ISettingContext, 'family' | 'verifierClass'>,
  options: IArmorBehaviorProbeOptions = {},
): LocalSetting {
  return toBehaviorLocalSetting(
    'showCorrectArmor',
    ctx.family,
    ctx.verifierClass,
    probeCellShowCorrectArmor(ctx.family, ctx.verifierClass, options),
  );
}

/** Probe every pinned `showCorrectArmor` consumer cell deterministically. */
export function probeAllArmorBehaviorCells(
  options: IArmorBehaviorProbeOptions = {},
): Record<ArmorConsumerCellId, IArmorBehaviorCellResult> {
  return probeCellsById(ARMOR_CONSUMER_CELL_IDS, (family, verifierClass) =>
    probeCellShowCorrectArmor(family, verifierClass, options),
  );
}
