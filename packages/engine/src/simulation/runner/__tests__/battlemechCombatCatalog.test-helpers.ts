import { readFileSync } from 'node:fs';
/**
 * Catalog-driven BattleMech combat validation anchors.
 *
 * This is the first lane of the larger combat validation suite: every official
 * ranged weapon and ammo catalog entry must be visible to combat-facing tests,
 * while physical weapons and missing mechanics are tracked as explicit gaps.
 */
import { join } from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import {
  expectJavaCatalogAddition,
  javaCatalogAdditions,
  javaCatalogAdditionById,
} from '@/__tests__/helpers/equipmentJavaAdditions.test-helpers';
import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';
import { WEAPON_DATABASE } from '@/engine/adapters/CompendiumWeaponData';
import { getSPADefinition } from '@/lib/spa';
import { GameSide } from '@/types/gameplay';
import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBVCatalogData';
import {
  resolveAmmoBV,
  resolveEquipmentBV,
} from '@/utils/construction/equipmentBVResolver';
import {
  consumeAmmo,
  getTotalAmmo,
  hasAmmoForWeapon,
  initializeAmmoState,
} from '@/utils/gameplay/ammoTracking';
import {
  isRotaryAutocannon,
  isUltraAutocannon,
} from '@/utils/gameplay/autocannonModes';
import { isStreakLauncher } from '@/utils/gameplay/clusterWeapons';
import { SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES } from '@/utils/gameplay/physicalAttacks/types';
import {
  isAMS,
  isLBXAC,
  isNarc,
  isTAG,
} from '@/utils/gameplay/specialWeaponMechanics';

import officialIndex from '../../../../../../public/data/equipment/official/index.json';
import { selectWeaponMode } from '../../ai/AIWeaponModeSelector';
import {
  resolveSpecialProjectileHit,
  shouldSpendAmmoAndHeatOnMiss,
} from '../phases/weaponAttackFiringModes';
import {
  createMinimalUnitState,
  toCatalogAIUnitState,
  toAIUnitState,
} from '../SimulationRunnerSupport';
import {
  buildWeaponLookupFromCatalogFiles,
  hydrateAmmoStateFromFullUnit,
  resolveCatalogDamage,
  toAIWeapon,
  type ICatalogWeaponStats,
} from '../UnitHydration';

interface ICatalogFile {
  readonly items?: readonly Record<string, unknown>[];
}

interface IAmmoCatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly variant?: string;
  readonly rulesLevel: string;
  readonly compatibleWeaponIds: readonly string[];
  readonly shotsPerTon: number;
  readonly battleValue: number;
  readonly isExplosive: boolean;
}

interface IBattleMechUnitIndexEntry {
  readonly path: string;
}

interface IBattleMechUnitIndexFile {
  readonly units: readonly IBattleMechUnitIndexEntry[];
}

interface IUnitEquipmentEntry {
  readonly id?: unknown;
  readonly location?: unknown;
}

type AmmoCompatibilityGapClass =
  | 'battlemech-ammo-missing-compatible-weapon-refs'
  | 'duplicate-runtime-id'
  | 'experimental-empty-compatible-row'
  | 'non-battlemech-aerospace-capital-ammo'
  | 'non-battlemech-battle-armor'
  | 'non-battlemech-protomech'
  | 'unsupported-aquatic-torpedo-ammo'
  | 'unsupported-artillery-ammo'
  | 'unsupported-rotary-ac-10-20-ammo'
  | 'unofficial-empty-compatible-row';

type AmmoCompatibilitySupportId =
  | AmmoCompatibilityGapClass
  | 'battlemech-compatible-ammo';

type PinnedBattleMechAmmoGapClass =
  | 'battlemech-ammo-missing-compatible-weapon-refs'
  | 'duplicate-runtime-id'
  | 'unsupported-rotary-ac-10-20-ammo';

type PinnedScopeSplitAmmoGapClass =
  | 'non-battlemech-aerospace-capital-ammo'
  | 'non-battlemech-battle-armor'
  | 'non-battlemech-protomech'
  | 'unsupported-aquatic-torpedo-ammo'
  | 'unsupported-artillery-ammo';

/** Names a Rotary AC/10 or AC/20 would have; no such weapon is official. */
const ABSENT_ROTARY_AC_10_20_WEAPON_IDS = [
  'rac-10',
  'rac-20',
  'clan-rac-10',
  'clan-rac-20',
  'rotary-ac-10',
  'rotary-ac-20',
  'clan-rotary-ac-10',
  'clan-rotary-ac-20',
] as const;

const EXPECTED_BATTLEMECH_AMMO_GAP_IDS = {
  'battlemech-ammo-missing-compatible-weapon-refs': [
    // Aircraft carry the bombs, the pods and the air-to-air missiles on bomb
    // points; no weapon fires them.
    'air-to-air-arrow',
    'ammo-lrm-10',
    'ammo-lrm-15',
    'ammo-lrm-20',
    'ammo-lrm-5',
    'ammo-srm-2',
    'ammo-srm-4',
    'ammo-srm-6',
    'bomb-cluster',
    'bomb-fuel-air-large',
    'bomb-fuel-air-small',
    'bomb-he',
    'bomb-inferno',
    'bomb-laser-guided',
    'bomb-thunder',
    'light-air-to-air',
    'rocket-pod',
    'tag-pod',
  ],
  'unsupported-rotary-ac-10-20-ammo': ['rotaryac10', 'rotaryac20'],
  'duplicate-runtime-id': [
    'ams',
    'clan-lb-10-x-ac',
    'clan-lb-20-x-ac',
    'clan-lb-5-x-ac',
    'mrm-10',
    'mrm-20',
    'mrm-30',
    'mrm-40',
  ],
} satisfies Record<PinnedBattleMechAmmoGapClass, readonly string[]>;

const UNSUPPORTED_ROTARY_AC_10_20_AMMO_ID_SET: ReadonlySet<string> = new Set(
  EXPECTED_BATTLEMECH_AMMO_GAP_IDS['unsupported-rotary-ac-10-20-ammo'],
);

const PROTOMECH_PROTO_MACHINE_GUN_AMMO_IDS = new Set([
  'clan-heavy-machine-gun-ammo-proto',
]);

const EXPECTED_SCOPE_SPLIT_AMMO_GAP_IDS = {
  'non-battlemech-aerospace-capital-ammo': [],
  'non-battlemech-battle-armor': [
    'ba-advanced-srm-1',
    'ba-advanced-srm-2',
    'ba-advanced-srm-3',
    'ba-advanced-srm-4',
    'ba-advanced-srm-5',
    'ba-advanced-srm-6',
    'ba-ammo-lrm-1',
    'ba-ammo-lrm-2',
    'ba-ammo-lrm-3',
    'ba-ammo-lrm-4',
    'ba-ammo-lrm-5',
    'ba-srm1',
    'ba-srm2',
    'ba-srm3',
    'ba-srm4',
    'ba-srm5',
    'ba-srm6',
  ],
  'non-battlemech-protomech': [
    'clan-ammo-protomech-lrm-1',
    'clan-ammo-protomech-lrm-11',
    'clan-ammo-protomech-lrm-13',
    'clan-ammo-protomech-lrm-14',
    'clan-ammo-protomech-lrm-16',
    'clan-ammo-protomech-lrm-17',
    'clan-ammo-protomech-lrm-18',
    'clan-ammo-protomech-lrm-19',
    'clan-ammo-protomech-lrm-7',
    'clan-ammo-protomech-lrm-8',
    'clan-ammo-protomech-lrm-9',
    'clan-ammo-protomech-lrtorpedo-1',
    'clan-ammo-protomech-lrtorpedo-11',
    'clan-ammo-protomech-lrtorpedo-12',
    'clan-ammo-protomech-lrtorpedo-13',
    'clan-ammo-protomech-lrtorpedo-14',
    'clan-ammo-protomech-lrtorpedo-16',
    'clan-ammo-protomech-lrtorpedo-17',
    'clan-ammo-protomech-lrtorpedo-18',
    'clan-ammo-protomech-lrtorpedo-19',
    'clan-ammo-protomech-lrtorpedo-2',
    'clan-ammo-protomech-lrtorpedo-3',
    'clan-ammo-protomech-lrtorpedo-4',
    'clan-ammo-protomech-lrtorpedo-6',
    'clan-ammo-protomech-lrtorpedo-7',
    'clan-ammo-protomech-lrtorpedo-8',
    'clan-ammo-protomech-lrtorpedo-9',
    'clan-heavy-machine-gun-ammo-proto',
    'clan-protomech-ac-4',
    'clan-protomech-ac-8',
  ],
  'unsupported-aquatic-torpedo-ammo': [
    'ammo-lrtorpedo-10',
    'ammo-lrtorpedo-15',
    'ammo-lrtorpedo-20',
    'ammo-lrtorpedo-5',
    'ammo-srtorpedo-2',
    'ammo-srtorpedo-4',
    'ammo-srtorpedo-6',
    'clan-ammo-srtorpedo-1',
    'clan-ammo-srtorpedo-3',
    'clan-ammo-srtorpedo-5',
    'clan-torpedo-lrm5',
  ],
  'unsupported-artillery-ammo': [
    'arrowivammo',
    'longtomammo',
    'longtomcannonammo',
    'primitivelongtomammo',
    'prototypearrowivammo',
    'sniperammo',
    'snipercannonammo',
    'thumperammo',
    'thumpercannonammo',
  ],
} satisfies Record<PinnedScopeSplitAmmoGapClass, readonly string[]>;

const EXPECTED_EXPERIMENTAL_EMPTY_COMPATIBLE_AMMO_IDS = [
  'ammo-extended-lrm-10',
  'ammo-extended-lrm-15',
  'ammo-extended-lrm-20',
  'ammo-extended-lrm-5',
  'clan-ammo-iatm-12-iiw',
  'clan-ammo-iatm-12-imp',
  'clan-ammo-iatm-3-iiw',
  'clan-ammo-iatm-3-imp',
  'clan-ammo-iatm-6-iiw',
  'clan-ammo-iatm-6-imp',
  'clan-ammo-iatm-9-iiw',
  'clan-ammo-iatm-9-imp',
  'clan-lb-5-x-cluster',
  'clan-streak-lrm-1',
  'clan-streak-lrm-10',
  'clan-streak-lrm-11',
  'clan-streak-lrm-12',
  'clan-streak-lrm-13',
  'clan-streak-lrm-14',
  'clan-streak-lrm-15',
  'clan-streak-lrm-16',
  'clan-streak-lrm-17',
  'clan-streak-lrm-18',
  'clan-streak-lrm-19',
  'clan-streak-lrm-2',
  'clan-streak-lrm-20',
  'clan-streak-lrm-3',
  'clan-streak-lrm-4',
  'clan-streak-lrm-6',
  'clan-streak-lrm-7',
  'clan-streak-lrm-8',
  'clan-streak-lrm-9',
  'enhancedlrm10',
  'enhancedlrm15',
  'enhancedlrm20',
  'enhancedlrm5',
  'improvedheavygauss',
  'silver-bullet-gauss',
] satisfies readonly string[];

const EXPECTED_UNOFFICIAL_EMPTY_COMPATIBLE_AMMO_IDS = [
  'ammo-ac-10-primitive',
  'ammo-ac-15',
  'ammo-ac-2-primitive',
  'ammo-ac-20-primitive',
  'ammo-ac-5-primitive',
  'ammo-gac-2',
  'ammo-gac-4',
  'ammo-gac-6',
  'ammo-gac-8',
  'ammo-lac-10',
  'ammo-lac-2',
  'ammo-lac-20',
  'ammo-lac-5',
  'ammo-lrm-10-primitive',
  'ammo-lrm-15-primitive',
  'ammo-lrm-20-primitive',
  'ammo-lrm-5-primitive',
  'ammo-srm-2-primitive',
  'ammo-srm-4-primitive',
  'ammo-srm-6-primitive',
  'clan-ammo-atm-12',
  'clan-ammo-atm-12-er',
  'clan-ammo-atm-12-he',
  'clan-ammo-atm-3',
  'clan-ammo-atm-3-er',
  'clan-ammo-atm-3-he',
  'clan-ammo-atm-6',
  'clan-ammo-atm-6-er',
  'clan-ammo-atm-6-he',
  'clan-ammo-atm-9',
  'clan-ammo-atm-9-er',
  'clan-ammo-atm-9-he',
  'clan-ammo-iatm-12',
  'clan-ammo-iatm-12-er',
  'clan-ammo-iatm-12-he',
  'clan-ammo-iatm-3-er',
  'clan-ammo-iatm-3-he',
  'clan-ammo-iatm-6',
  'clan-ammo-iatm-6-er',
  'clan-ammo-iatm-6-he',
  'clan-ammo-iatm-9',
  'clan-ammo-iatm-9-er',
  'clan-ammo-iatm-9-he',
  'clanimpammosrm2',
  'clanimprovedlrm10ammo',
  'clanimprovedlrm15ammo',
  'clanimprovedlrm20ammo',
  'clanimprovedlrm5ammo',
  'climpammosrm4',
  'compact-narc-ammo',
  'gauss',
  'heavy-machine-gun-ammo-full',
  'heavygauss',
  'impammosrm6',
  'impgaussammo',
  'inarc-ecm-pods',
  'inarc-explosive-pods',
  'inarc-haywire-pods',
  'inarc-nemesis-pods',
  'lb-2-x-ac-ammo-thb',
  'lb-2-x-cluster-ammo-thb',
  'lb-20-x-ac-ammo-thb',
  'lb-20-x-cluster-ammo-thb',
  'lb-5-x-ac-ammo-thb',
  'lb-5-x-cluster-ammo-thb',
  'light-gauss',
  'light-machine-gun-ammo-full',
  'mrm-1',
  'mrm-2',
  'mrm-3',
  'mrm-4',
  'mrm-5',
  'narc-explosivepods',
  'narc-pods',
  'rotaryac2',
  'rotaryac5',
  'ultra-ac-10-ammo-thb',
  'ultra-ac-2-ammo-thb',
  'ultra-ac-20-ammo-thb',
] satisfies readonly string[];

const EXPECTED_BATTLEMECH_COMPATIBLE_AMMO_IDS = [
  // Bins that took the launchers of their retired Java twins.
  'ammo-barracuda',
  'ammo-barracuda-t',
  'ammo-heavy-n-gauss',
  'ammo-light-n-gauss',
  'ammo-medium-n-gauss',
  'ammo-nac-10',
  'ammo-nac-20',
  'ammo-nac-25',
  'ammo-nac-30',
  'ammo-nac-35',
  'ammo-nac-40',
  'apgaussrifle',
  'clan-ammo-iatm-3',
  'clan-ammo-protomech-lrm-12',
  'clan-ammo-protomech-lrm-2',
  'clan-ammo-protomech-lrm-3',
  'clan-ammo-protomech-lrm-4',
  'clan-ammo-protomech-lrm-6',
  'clan-ammo-srm-1',
  'clan-ammo-srm-3',
  'clan-ammo-srm-5',
  'clan-lb-2-x-ac',
  'clan-light-machine-gun-ammo-proto',
  'clan-machine-gun-ammo-proto',
  'clan-protomech-ac-2',
  'clan-streak-lrm-5',
  'clan-streak-srm-1',
  'clan-streak-srm-2',
  'clan-streak-srm-3',
  'clan-streak-srm-4',
  'clan-streak-srm-5',
  'clan-streak-srm-6',
  'ac-10-ammo',
  'ac-2-ammo',
  'ac-2-ap-ammo',
  'ac-2-precision-ammo',
  'ac-20-ammo',
  'ac-5-ammo',
  'ac-5-ap-ammo',
  // AmmoType.isAmmoValid (48fcb2f6, AmmoType.java:17147-17155): MG / rack 2.
  'ammo-mg-full',
  'ams-ammo',
  'ap-gauss-ammo',
  'atm-er-ammo',
  'atm-he-ammo',
  'atm-standard-ammo',
  'clan-ams-ammo',
  'clan-large-chemical-laser-ammo',
  'clan-lb-2-x-cluster',
  'clan-medium-chemical-laser-ammo',
  'clan-plasma-cannon-ammo',
  'clan-small-chemical-laser-ammo',
  'gauss-ammo',
  'heavy-gauss-ammo',
  'heavy-machine-gun-ammo-half',
  'heavy-mg-ammo',
  'impammoac10',
  'impammoac2',
  'impammoac20',
  'impammoac5',
  'inarc-ammo',
  'lb-10-x-ammo',
  'lb-10-x-cluster-ammo',
  'lb-2-x-ammo',
  'lb-20-x-ammo',
  'lb-20-x-cluster-ammo',
  'lb-5-x-ammo',
  'light-gauss-ammo',
  'light-machine-gun-ammo-half',
  'light-mg-ammo',
  'lrm-ammo',
  'lrm-fragmentation-ammo',
  'lrm-swarm-ammo',
  'lrm-thunder-ammo',
  'machine-gun-ammo-half',
  'mg-ammo',
  'mg-ammo-half',
  'mrm-ammo',
  'narc-ammo',
  'plasma-rifle-ammo',
  'srm-ammo',
  'srm-fragmentation-ammo',
  'srm-inferno-ammo',
  'srm-tandem-charge-ammo',
  'streak-srm-ammo',
  'uac-10-ammo',
  'uac-2-ammo',
  'uac-20-ammo',
  'uac-5-ammo',
  // Semi-guided and anti-armor missiles (AmmoType.java, MegaMek 48fcb2f64).
  'ammo-lrm-10-primitive-semi-guided',
  'ammo-lrm-10-semi-guided',
  'ammo-lrm-15-primitive-semi-guided',
  'ammo-lrm-15-semi-guided',
  'ammo-lrm-20-primitive-semi-guided',
  'ammo-lrm-20-semi-guided',
  'ammo-lrm-5-primitive-semi-guided',
  'ammo-lrm-5-semi-guided',
  'ammo-mml-3-lrm-semi-guided',
  'ammo-mml-3-srm-ax',
  'ammo-mml-5-lrm-semi-guided',
  'ammo-mml-5-srm-ax',
  'ammo-mml-7-lrm-semi-guided',
  'ammo-mml-7-srm-ax',
  'ammo-mml-9-lrm-semi-guided',
  'ammo-mml-9-srm-ax',
  'ammo-srm-2-ax',
  'ammo-srm-2-primitive-ax',
  'ammo-srm-4-ax',
  'ammo-srm-4-primitive-ax',
  'ammo-srm-6-ax',
  'ammo-srm-6-primitive-ax',
  'ammo-thunderbolt-10-semi-guided',
  'ammo-thunderbolt-15-semi-guided',
  'ammo-thunderbolt-20-semi-guided',
  'ammo-thunderbolt-5-semi-guided',
  'enhancedlrm10-semi-guided',
  'enhancedlrm15-semi-guided',
  'enhancedlrm20-semi-guided',
  'enhancedlrm5-semi-guided',
  // The rounds of one launcher size, and the Clan light machine gun bins.
  'ammo-lrm-10-fragmentation',
  'ammo-lrm-10-swarm',
  'ammo-lrm-10-thunder',
  'ammo-lrm-15-fragmentation',
  'ammo-lrm-15-swarm',
  'ammo-lrm-15-thunder',
  'ammo-lrm-20-fragmentation',
  'ammo-lrm-20-swarm',
  'ammo-lrm-20-thunder',
  'ammo-lrm-5-fragmentation',
  'ammo-lrm-5-swarm',
  'ammo-lrm-5-thunder',
  'ammo-srm-2-fragmentation',
  'ammo-srm-2-inferno',
  'ammo-srm-2-tandem-charge',
  'ammo-srm-4-fragmentation',
  'ammo-srm-4-inferno',
  'ammo-srm-4-tandem-charge',
  'ammo-srm-6-fragmentation',
  'ammo-srm-6-inferno',
  'ammo-srm-6-tandem-charge',
  'clan-ammo-lrm-10-fragmentation',
  'clan-ammo-lrm-10-swarm',
  'clan-ammo-lrm-10-thunder',
  'clan-ammo-lrm-15-fragmentation',
  'clan-ammo-lrm-15-swarm',
  'clan-ammo-lrm-15-thunder',
  'clan-ammo-lrm-20-fragmentation',
  'clan-ammo-lrm-20-swarm',
  'clan-ammo-lrm-20-thunder',
  'clan-ammo-lrm-5-fragmentation',
  'clan-ammo-lrm-5-swarm',
  'clan-ammo-lrm-5-thunder',
  'clan-ammo-srm-2-fragmentation',
  'clan-ammo-srm-2-inferno',
  'clan-ammo-srm-2-tandem-charge',
  'clan-ammo-srm-4-fragmentation',
  'clan-ammo-srm-4-inferno',
  'clan-ammo-srm-4-tandem-charge',
  'clan-ammo-srm-6-fragmentation',
  'clan-ammo-srm-6-inferno',
  'clan-ammo-srm-6-tandem-charge',
  'clan-light-machine-gun-ammo-full',
  'clan-light-machine-gun-ammo-half',
  // The special artillery and mortar rounds.
  'smoke-long-tom-ammo',
  'smoke-sniper-ammo',
  'smoke-thumper-ammo',
  'cluster-long-tom-ammo',
  'cluster-sniper-ammo',
  'cluster-thumper-ammo',
  'flechette-long-tom-ammo',
  'flechette-sniper-ammo',
  'flechette-thumper-ammo',
  'copperhead-long-tom-ammo',
  'copperhead-sniper-ammo',
  'copperhead-thumper-ammo',
  'fascam-long-tom-ammo',
  'fascam-sniper-ammo',
  'fascam-thumper-ammo',
  'arrow-iv-smoke-ammo',
  'clan-arrow-iv-smoke-ammo',
  'is-ammo-sg-mortar-1',
  'is-ammo-sg-mortar-2',
  'is-ammo-sg-mortar-4',
  'is-ammo-sg-mortar-8',
] satisfies readonly string[];

const EXPECTED_STRING_DAMAGE_RESOLUTIONS = {
  lrtorpedo1: 1,
  'lrtorpedo10-ios': 10,
  'lrtorpedo10-os': 10,
  lrtorpedo11: 11,
  lrtorpedo12: 12,
  lrtorpedo13: 13,
  lrtorpedo14: 14,
  'lrtorpedo15-ios': 15,
  'lrtorpedo15-os': 15,
  lrtorpedo16: 16,
  lrtorpedo17: 17,
  lrtorpedo18: 18,
  lrtorpedo19: 19,
  lrtorpedo2: 2,
  'lrtorpedo20-ios': 20,
  'lrtorpedo20-os': 20,
  lrtorpedo3: 3,
  lrtorpedo4: 4,
  'lrtorpedo5-ios': 5,
  'lrtorpedo5-os': 5,
  lrtorpedo6: 6,
  lrtorpedo7: 7,
  lrtorpedo8: 8,
  lrtorpedo9: 9,
  'rl-5': 5,
  rl1: 1,
  rl10: 10,
  rl15: 15,
  rl2: 2,
  rl20: 20,
  rl3: 3,
  rl4: 4,
  srt1: 2,
  srt3: 6,
  srt3os: 6,
  'srt4-ios': 8,
  'srt4-os': 8,
  srt5: 10,
  srt5os: 10,
  'srt6-ios': 12,
  'srt6-os': 12,
  'clan-lrm-1': 1,
  'clan-lrm-2': 2,
  'clan-lrm-3': 3,
  'clan-lrm-4': 4,
  lrm6: 6,
  lrm7: 7,
  lrm8: 8,
  lrm9: 9,
  lrm11: 11,
  lrm12: 12,
  lrm13: 13,
  lrm14: 14,
  lrm16: 16,
  lrm17: 17,
  lrm18: 18,
  lrm19: 19,
  'atm-12': 24,
  'atm-3': 6,
  'atm-6': 12,
  'atm-9': 18,
  'clan-lrm-10': 10,
  'clan-lrm-15': 15,
  'clan-lrm-20': 20,
  'clan-lrm-5': 5,
  'clan-srm-1': 2,
  'clan-srm-2': 4,
  'clan-srm-3': 6,
  'clan-srm-4': 8,
  'clan-srm-5': 10,
  'clan-srm-6': 12,
  'clan-streak-srm-2': 4,
  'clan-streak-srm-4': 8,
  'clan-streak-srm-6': 12,
  'iatm-12': 24,
  'iatm-3': 6,
  'iatm-6': 12,
  'iatm-9': 18,
  'lrm-10': 10,
  'lrm-15': 15,
  'lrm-20': 20,
  'lrm-5': 5,
  'mml-3': 6,
  'mml-5': 10,
  'mml-7': 14,
  'mml-9': 18,
  'mrm-10': 10,
  'mrm-20': 20,
  'mrm-30': 30,
  'mrm-40': 40,
  'srm-2': 4,
  'srm-4': 8,
  'srm-6': 12,
  'streak-srm-2': 4,
  'streak-srm-4': 8,
  'streak-srm-6': 12,
  advancedsrm1: 2,
  advancedsrm1os: 2,
  advancedsrm2: 4,
  advancedsrm2os: 4,
  advancedsrm3: 6,
  advancedsrm3os: 6,
  advancedsrm4: 8,
  advancedsrm4os: 8,
  advancedsrm5: 10,
  advancedsrm5os: 10,
  advancedsrm6: 12,
  advancedsrm6os: 12,
  balrm1: 1,
  balrm1os: 1,
  balrm2: 2,
  balrm2os: 2,
  balrm3: 3,
  balrm3os: 3,
  balrm4: 4,
  balrm4os: 4,
  'balrm5-os': 5,
  bamrm1: 1,
  bamrm1os: 1,
  bamrm2: 2,
  bamrm2os: 2,
  bamrm3: 3,
  bamrm3os: 3,
  bamrm4: 4,
  bamrm4os: 4,
  bamrm5: 5,
  bamrm5os: 5,
  basrm1: 2,
  basrm1os: 2,
  'basrm2-os': 4,
  basrm3: 6,
  'basrm3-os': 6,
  'basrm4-os': 8,
  basrm5: 10,
  basrm5os: 10,
  'basrm6-os': 12,
  'enhanced-lrm-10': 10,
  'enhanced-lrm-15': 15,
  'enhanced-lrm-20': 20,
  'enhanced-lrm-5': 5,
  'extended-lrm-10': 10,
  'extended-lrm-15': 15,
  'extended-lrm-20': 20,
  'extended-lrm-5': 5,
  iatm12: 24,
  iatm3: 6,
  iatm6: 12,
  iatm9: 18,
  'improved-lrm-10': 10,
  'improved-lrm-15': 15,
  'improved-lrm-20': 20,
  'improved-lrm-5': 5,
  'improved-srm-2': 4,
  'improved-srm-4': 8,
  'improved-srm-6': 12,
  iosstreaklrm10: 10,
  iosstreaklrm15: 15,
  iosstreaklrm20: 20,
  iosstreaklrm5: 5,
  'lrm10-ios': 10,
  'lrm10-os': 10,
  'lrm15-ios': 15,
  'lrm15-os': 15,
  'lrm20-ios': 20,
  'lrm20-os': 20,
  'lrm5-ios': 5,
  // Follow-up 93: Clan LRT/SRT carry Java's per-missile damage (CLLRTn/CLSRTn).
  lrtorpedo10: 10,
  lrtorpedo15: 15,
  lrtorpedo20: 20,
  lrtorpedo5: 5,
  'mrm-10-i-os': 10,
  'mrm-10-os': 10,
  'mrm-20-i-os': 20,
  'mrm-20-os': 20,
  'mrm-30-i-os': 30,
  'mrm-30-os': 30,
  'mrm-40-i-os': 40,
  'mrm-40-os': 40,
  osstreaklrm10: 10,
  osstreaklrm15: 15,
  osstreaklrm20: 20,
  osstreaklrm5: 5,
  'primitive-prototype-lrm-10': 10,
  'primitive-prototype-lrm-15': 15,
  'primitive-prototype-lrm-20': 20,
  'primitive-prototype-lrm-5': 5,
  'primitive-prototype-srm-2': 4,
  'primitive-prototype-srm-4': 8,
  'primitive-prototype-srm-6': 12,
  'srm2-ios': 4,
  'srm4-ios': 8,
  'srm6-ios': 12,
  srmt1os: 2,
  srt2: 4,
  'srt2-ios': 4,
  'srt2-os': 4,
  srt4: 8,
  srt6: 12,
  streaklrm1: 1,
  streaklrm10: 10,
  streaklrm11: 11,
  streaklrm11os: 11,
  streaklrm12: 12,
  'streaklrm12-os': 12,
  streaklrm13: 13,
  streaklrm13os: 13,
  streaklrm14: 14,
  streaklrm14os: 14,
  streaklrm15: 15,
  streaklrm16: 16,
  streaklrm16os: 16,
  streaklrm17: 17,
  streaklrm17os: 17,
  streaklrm18: 18,
  streaklrm18os: 18,
  streaklrm19: 19,
  streaklrm19os: 19,
  streaklrm1os: 1,
  streaklrm2: 2,
  streaklrm20: 20,
  streaklrm2os: 2,
  streaklrm3: 3,
  streaklrm3os: 3,
  streaklrm4: 4,
  streaklrm4os: 4,
  streaklrm5: 5,
  streaklrm6: 6,
  streaklrm6os: 6,
  streaklrm7: 7,
  streaklrm7os: 7,
  streaklrm8: 8,
  streaklrm8os: 8,
  streaklrm9: 9,
  streaklrm9os: 9,
  streaksrm1: 2,
  'streaksrm2-ios': 4,
  'streaksrm2-os': 4,
  streaksrm3: 6,
  'streaksrm4-ios': 8,
  'streaksrm4-os': 8,
  streaksrm4prototype: 8,
  streaksrm5: 10,
  'streaksrm6-ios': 12,
  'streaksrm6-os': 12,
  streaksrm6prototype: 12,
} satisfies Record<string, number>;

const EXPECTED_ZERO_DAMAGE_RANGED_WEAPON_IDS = {
  'defensive-system': ['ams'],
  'standard-special-effect': [
    'clan-narc',
    'clan-plasma-cannon',
    'inarc',
    'narc',
    'narcbeacon-i-os',
    'narcbeacon-os',
  ],
  'standard-rows': [
    'ams',
    'clan-narc',
    'clan-plasma-cannon',
    'inarc',
    'nail-rivet-gun',
    'narc',
    'narcbeacon-i-os',
    'narcbeacon-os',
  ],
} satisfies Record<string, readonly string[]>;

const EXPECTED_MULTI_MODE_SPECIAL_WEAPON_FAMILY_IDS = {
  'lb-x-ac': [
    'clan-lb-10-x-ac',
    'clan-lb-2-x-ac',
    'clan-lb-20-x-ac',
    'clan-lb-5-x-ac',
    'lb-10-x-ac',
    'lb-2-x-ac',
    'lb-20-x-ac',
    'lb-5-x-ac',
  ],
  mml: ['mml-3', 'mml-5', 'mml-7', 'mml-9'],
  'rotary-ac': ['clan-rac-2', 'clan-rac-5', 'rac-2', 'rac-5'],
  'ultra-ac': [
    'clan-uac-10',
    'clan-uac-2',
    'clan-uac-20',
    'clan-uac-5',
    'uac-10',
    'uac-2',
    'uac-20',
    'uac-5',
  ],
} satisfies Record<string, readonly string[]>;

const EXPECTED_STREAK_WEAPON_FAMILY_IDS = {
  'damage-capable': [
    'clan-streak-srm-2',
    'clan-streak-srm-4',
    'clan-streak-srm-6',
    // Follow-up 93: pinned Java IS Streak SRM OS additions.
    'iosstreaklrm10',
    'iosstreaklrm15',
    'iosstreaklrm20',
    'iosstreaklrm5',
    // Follow-up 92 slice 5: pinned Java ISStreakSRM2/4/6IOS additions.
    'isstreaksrm2ios-registry',
    'isstreaksrm2os-registry',
    'isstreaksrm4ios-registry',
    'isstreaksrm4os-registry',
    'isstreaksrm6ios-registry',
    'isstreaksrm6os-registry',
    'osstreaklrm10',
    'osstreaklrm15',
    'osstreaklrm20',
    'osstreaklrm5',
    'streak-srm-2',
    'streak-srm-4',
    'streak-srm-6',
    'streaklrm1',
    'streaklrm10',
    'streaklrm11',
    'streaklrm11os',
    'streaklrm12',
    'streaklrm12-os',
    'streaklrm13',
    'streaklrm13os',
    'streaklrm14',
    'streaklrm14os',
    'streaklrm15',
    'streaklrm16',
    'streaklrm16os',
    'streaklrm17',
    'streaklrm17os',
    'streaklrm18',
    'streaklrm18os',
    'streaklrm19',
    'streaklrm19os',
    'streaklrm1os',
    'streaklrm2',
    'streaklrm20',
    'streaklrm2os',
    'streaklrm3',
    'streaklrm3os',
    'streaklrm4',
    'streaklrm4os',
    'streaklrm5',
    'streaklrm6',
    'streaklrm6os',
    'streaklrm7',
    'streaklrm7os',
    'streaklrm8',
    'streaklrm8os',
    'streaklrm9',
    'streaklrm9os',
    'streaksrm1',
    'streaksrm2-ios',
    'streaksrm2-os',
    'streaksrm3',
    'streaksrm4-ios',
    'streaksrm4-os',
    'streaksrm4prototype',
    'streaksrm5',
    'streaksrm6-ios',
    'streaksrm6-os',
    'streaksrm6prototype',
  ],
  'zero-damage-data-gap': [],
} satisfies Record<string, readonly string[]>;

const EXPECTED_DESIGNATOR_DEFENSIVE_SPECIAL_FAMILY_IDS = {
  ams: ['ams', 'clan-ams', 'clan-laser-ams', 'laser-ams'],
  artemis: ['artemisiv', 'artemisivproto', 'artemisv'],
  narc: [
    'bacompactnarc',
    'clan-narc',
    'improvednarc',
    'improvednarc-os',
    'inarc',
    // Follow-up 92 slice 4: pinned Java ISNarcIOS / ISNarcOS additions.
    'isnarcbeacon-i-os-registry',
    'isnarcbeacon-os-registry',
    'narc',
    'narcbeacon',
    'narcbeacon-i-os',
    'narcbeacon-os',
    'narcbeaconprototype',
  ],
  tag: ['clan-light-tag', 'clan-tag', 'light-tag', 'tag'],
} satisfies Record<string, readonly string[]>;

function flattenItems(
  files: readonly ICatalogFile[],
): readonly Record<string, unknown>[] {
  return files.flatMap((file) => [...(file.items ?? [])]);
}

function isRangedWeapon(
  item: Record<string, unknown>,
): item is Record<string, unknown> & ICatalogWeaponStats {
  const ranges = item.ranges;
  return (
    typeof item.id === 'string' &&
    typeof item.name === 'string' &&
    (typeof item.damage === 'number' || typeof item.damage === 'string') &&
    typeof item.heat === 'number' &&
    !!ranges &&
    typeof ranges === 'object'
  );
}

function isPhysicalWeapon(item: Record<string, unknown>): boolean {
  return (
    typeof item.id === 'string' &&
    typeof item.type === 'string' &&
    typeof item.damageFormula === 'string' &&
    !('ranges' in item)
  );
}

function isStringDamageWeapon(
  item: Record<string, unknown> & ICatalogWeaponStats,
): item is Record<string, unknown> & ICatalogWeaponStats & { damage: string } {
  return typeof item.damage === 'string';
}

function isAmmoEntry(
  item: Record<string, unknown>,
): item is Record<string, unknown> & IAmmoCatalogEntry {
  return (
    typeof item.id === 'string' &&
    typeof item.name === 'string' &&
    typeof item.category === 'string' &&
    typeof item.rulesLevel === 'string' &&
    Array.isArray(item.compatibleWeaponIds) &&
    item.compatibleWeaponIds.every((id) => typeof id === 'string') &&
    typeof item.shotsPerTon === 'number' &&
    typeof item.battleValue === 'number' &&
    typeof item.isExplosive === 'boolean'
  );
}

const weaponCatalogFiles = WEAPON_CATALOG_FILES as readonly ICatalogFile[];
const ammunitionCatalogFiles =
  AMMUNITION_CATALOG_FILES as readonly ICatalogFile[];
const electronicsCatalogFiles =
  ELECTRONICS_CATALOG_FILES as readonly ICatalogFile[];
const miscellaneousCatalogFiles =
  MISCELLANEOUS_CATALOG_FILES as readonly ICatalogFile[];
const allWeaponCatalogItems = flattenItems(weaponCatalogFiles);
const rangedWeaponItems = allWeaponCatalogItems.filter(isRangedWeapon);
const physicalWeaponItems = allWeaponCatalogItems.filter(isPhysicalWeapon);
const ammoItems = flattenItems(ammunitionCatalogFiles).filter(isAmmoEntry);
const electronicsItems = flattenItems(electronicsCatalogFiles);
const miscellaneousItems = flattenItems(miscellaneousCatalogFiles);
const weaponLookup = buildWeaponLookupFromCatalogFiles(weaponCatalogFiles);
const weaponCatalogIds = new Set(ids(allWeaponCatalogItems));

function itemText(item: Record<string, unknown>): string {
  return [
    item.id,
    item.name,
    item.subType,
    item.category,
    item.variant,
    item.rulesLevel,
    ...(Array.isArray(item.special) ? item.special : []),
  ]
    .filter((part): part is string => typeof part === 'string')
    .join(' ');
}

function ids(items: readonly Record<string, unknown>[]): readonly string[] {
  return items
    .map((item) => item.id)
    .filter((id): id is string => typeof id === 'string')
    .sort();
}

function familyItems(pattern: RegExp): readonly Record<string, unknown>[] {
  return rangedWeaponItems.filter((item) => pattern.test(itemText(item)));
}

function normalizeCriticalSlotTextForCatalogTest(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeEquipmentLocationForCatalogTest(location: unknown): string {
  return typeof location === 'string'
    ? (location.split(',')[0]?.trim() ?? location.trim())
    : '';
}

type ArtemisFcsKind = 'artemis_iv' | 'prototype_artemis_iv' | 'artemis_v';

function artemisFcsKindFromCatalogText(
  text: string,
): ArtemisFcsKind | undefined {
  const normalized = normalizeCriticalSlotTextForCatalogTest(text);
  if (normalized.includes('ammo') || normalized.includes('capable')) {
    return undefined;
  }
  if (
    normalized.includes('prototypeartemisiv') ||
    normalized.includes('artemisivproto') ||
    normalized.includes('protoartemisiv')
  ) {
    return 'prototype_artemis_iv';
  }
  if (normalized.includes('artemisv')) {
    return 'artemis_v';
  }
  if (normalized.includes('artemisiv')) {
    return 'artemis_iv';
  }
  return undefined;
}

function artemisFcsSystemCount(
  slots: readonly string[],
  kind: ArtemisFcsKind,
): number {
  let count = 0;
  let previousMatched = false;
  for (const slot of slots) {
    const matched = artemisFcsKindFromCatalogText(slot) === kind;
    if (matched && !previousMatched) count++;
    previousMatched = matched;
  }
  return count;
}

function hasArtemisCapableAmmo(
  slots: readonly string[],
  kind: ArtemisFcsKind,
): boolean {
  return slots.some((slot) => {
    const normalized = normalizeCriticalSlotTextForCatalogTest(slot);
    return kind === 'artemis_v'
      ? normalized.includes('artemisvcapable')
      : normalized.includes('artemiscapable') &&
          !normalized.includes('artemisvcapable');
  });
}

function isTorpedoSlotText(slot: string): boolean {
  return /\b(?:IS|CL|Clan)?\s*(?:LRT|SRT)\b|lrtorpedo|srtorpedo|torpedo/i.test(
    slot,
  );
}

function isArtemisCompatibleWeapon(
  catalogWeapon: ICatalogWeaponStats,
): boolean {
  const text = [
    catalogWeapon.id,
    catalogWeapon.name,
    catalogWeapon.subType ?? '',
    ...(catalogWeapon.special ?? []),
  ]
    .join(' ')
    .toLowerCase();

  if (/\bstreak\b|narc|tag|anti[-\s]?missile|ams/.test(text)) return false;
  return (
    /\blrm\b|lrm[-\s]?\d+/.test(text) ||
    /\bsrm\b|srm[-\s]?\d+/.test(text) ||
    /\bmml\b|mml[-\s]?\d+/.test(text)
  );
}

function officialBattleMechDataPath(...parts: readonly string[]): string {
  return join(
    process.cwd(),
    'public',
    'data',
    'units',
    'battlemechs',
    ...parts,
  );
}

function readOfficialBattleMechUnitIndex(): IBattleMechUnitIndexFile {
  return JSON.parse(
    readFileSync(officialBattleMechDataPath('index.json'), 'utf8'),
  ) as IBattleMechUnitIndexFile;
}

function readOfficialBattleMechUnit(path: string): IFullUnit {
  return JSON.parse(
    readFileSync(officialBattleMechDataPath(path), 'utf8'),
  ) as IFullUnit;
}

function officialUnitEquipmentEntries(
  fullUnit: IFullUnit,
): readonly IUnitEquipmentEntry[] {
  return Array.isArray(fullUnit.equipment)
    ? (fullUnit.equipment as readonly IUnitEquipmentEntry[])
    : [];
}

function officialUnitCriticalSlots(
  fullUnit: IFullUnit,
): Record<string, readonly unknown[]> {
  return fullUnit.criticalSlots && typeof fullUnit.criticalSlots === 'object'
    ? (fullUnit.criticalSlots as Record<string, readonly unknown[]>)
    : {};
}

function officialUnitCatalogLocations(
  equipment: readonly IUnitEquipmentEntry[],
  criticalSlots: Record<string, readonly unknown[]>,
): readonly string[] {
  return Array.from(
    new Set([
      ...equipment
        .map((entry) =>
          normalizeEquipmentLocationForCatalogTest(entry.location),
        )
        .filter(Boolean),
      ...Object.keys(criticalSlots),
    ]),
  );
}

function criticalSlotTextsForLocation(
  criticalSlots: Record<string, readonly unknown[]>,
  location: string,
): readonly string[] {
  return (criticalSlots[location] ?? []).filter(
    (slot): slot is string => typeof slot === 'string',
  );
}

function countCompatibleArtemisLaunchersAtLocation(
  equipment: readonly IUnitEquipmentEntry[],
  location: string,
): number {
  return equipment.filter((entry) => {
    if (
      normalizeEquipmentLocationForCatalogTest(entry.location) !== location ||
      typeof entry.id !== 'string'
    ) {
      return false;
    }
    const weapon = weaponLookup(entry.id);
    return weapon ? isArtemisCompatibleWeapon(weapon) : false;
  }).length;
}

function equipmentArtemisFcsCountAtLocation(
  equipment: readonly IUnitEquipmentEntry[],
  location: string,
  kind: ArtemisFcsKind,
): number {
  return equipment.filter((entry) => {
    return (
      normalizeEquipmentLocationForCatalogTest(entry.location) === location &&
      typeof entry.id === 'string' &&
      artemisFcsKindFromCatalogText(entry.id) === kind
    );
  }).length;
}

function artemisFcsCountAtLocation(
  equipment: readonly IUnitEquipmentEntry[],
  slots: readonly string[],
  location: string,
  kind: ArtemisFcsKind,
): number {
  return (
    equipmentArtemisFcsCountAtLocation(equipment, location, kind) ||
    artemisFcsSystemCount(slots, kind)
  );
}

function hasSupportedArtemisAllocation(
  compatibleLauncherCount: number,
  fcsCount: number,
): boolean {
  return (
    compatibleLauncherCount === 1 ||
    (compatibleLauncherCount > 0 && compatibleLauncherCount === fcsCount)
  );
}

function auditOfficialUnitArtemisLocation(
  fullUnit: IFullUnit,
  equipment: readonly IUnitEquipmentEntry[],
  criticalSlots: Record<string, readonly unknown[]>,
  location: string,
  nonTorpedoFailures: string[],
  torpedoResiduals: string[],
): void {
  const slots = criticalSlotTextsForLocation(criticalSlots, location);
  const compatibleLauncherCount = countCompatibleArtemisLaunchersAtLocation(
    equipment,
    location,
  );
  const torpedoLauncherCount = slots.filter(isTorpedoSlotText).length;

  for (const kind of [
    'artemis_iv',
    'prototype_artemis_iv',
    'artemis_v',
  ] as const) {
    const fcsCount = artemisFcsCountAtLocation(
      equipment,
      slots,
      location,
      kind,
    );
    if (fcsCount <= 0 || !hasArtemisCapableAmmo(slots, kind)) continue;
    if (hasSupportedArtemisAllocation(compatibleLauncherCount, fcsCount)) {
      continue;
    }

    const label = `${fullUnit.id} ${location} ${kind}: fcs=${fcsCount} compatible=${compatibleLauncherCount}`;
    if (compatibleLauncherCount === 0 && torpedoLauncherCount > 0) {
      torpedoResiduals.push(label);
    } else {
      nonTorpedoFailures.push(label);
    }
  }
}

function officialUnitArtemisAllocationAudit(): {
  readonly nonTorpedoFailures: readonly string[];
  readonly torpedoResiduals: readonly string[];
} {
  const unitIndex = readOfficialBattleMechUnitIndex();
  const nonTorpedoFailures: string[] = [];
  const torpedoResiduals: string[] = [];

  for (const indexEntry of unitIndex.units) {
    const fullUnit = readOfficialBattleMechUnit(indexEntry.path);
    const equipment = officialUnitEquipmentEntries(fullUnit);
    const criticalSlots = officialUnitCriticalSlots(fullUnit);

    for (const location of officialUnitCatalogLocations(
      equipment,
      criticalSlots,
    )) {
      auditOfficialUnitArtemisLocation(
        fullUnit,
        equipment,
        criticalSlots,
        location,
        nonTorpedoFailures,
        torpedoResiduals,
      );
    }
  }

  return { nonTorpedoFailures, torpedoResiduals };
}

function ammoCompatibilityGapClass(
  ammo: IAmmoCatalogEntry & Record<string, unknown>,
): AmmoCompatibilityGapClass | null {
  if (javaCatalogAdditionById.has(ammo.id)) expectJavaCatalogAddition(ammo);
  if (ammo.compatibleWeaponIds.length > 0) return null;

  const text = itemText(ammo).toLowerCase();
  if (weaponCatalogIds.has(ammo.id)) return 'duplicate-runtime-id';
  if (ammo.id.startsWith('ba-') || /\bbattle armor\b/i.test(text)) {
    return 'non-battlemech-battle-armor';
  }
  if (
    /\bprotomech\b/i.test(text) ||
    PROTOMECH_PROTO_MACHINE_GUN_AMMO_IDS.has(ammo.id)
  ) {
    return 'non-battlemech-protomech';
  }
  if (
    ammo.category === 'Artillery' ||
    // The air-to-air Arrow hangs on a bomb point; it is no artillery round.
    (ammo.id !== 'air-to-air-arrow' &&
      /\barrow|long tom|sniper|thumper/i.test(text))
  ) {
    return 'unsupported-artillery-ammo';
  }
  if (/\btorpedo\b|\blrtorpedo\b|\bsrtorpedo\b/i.test(text)) {
    return 'unsupported-aquatic-torpedo-ammo';
  }
  if (
    /\bnac\b|\bnaval\b|\bcapital\b|\btele-missile\b|\bkiller whale\b|\bwhite shark\b|\bbarracuda\b|\bkraken\b|\bscreen launcher\b/i.test(
      text,
    )
  ) {
    return 'non-battlemech-aerospace-capital-ammo';
  }
  if (UNSUPPORTED_ROTARY_AC_10_20_AMMO_ID_SET.has(ammo.id)) {
    return 'unsupported-rotary-ac-10-20-ammo';
  }
  if (
    ammo.rulesLevel === 'STANDARD' ||
    ammo.rulesLevel === 'ADVANCED' ||
    ammo.rulesLevel === 'INTRODUCTORY'
  ) {
    return 'battlemech-ammo-missing-compatible-weapon-refs';
  }
  if (ammo.rulesLevel === 'EXPERIMENTAL') {
    return 'experimental-empty-compatible-row';
  }
  return 'unofficial-empty-compatible-row';
}

function ammoIdsByGapClass(
  classification: AmmoCompatibilityGapClass,
): readonly string[] {
  return ammoItems
    .filter((ammo) => ammoCompatibilityGapClass(ammo) === classification)
    .map((ammo) => ammo.id)
    .sort();
}

function zeroDamageClassification(
  item: Record<string, unknown>,
):
  | 'defensive-system'
  | 'standard-special-effect'
  | 'nonstandard-data-gap'
  | 'java-zero-damage'
  | null {
  if (item.damage !== 0) return null;
  if (javaCatalogAdditionById.has(String(item.id))) {
    expectJavaCatalogAddition(item);
    return 'java-zero-damage';
  }

  // NailRivetGunWeapon.java:66 (48fcb2f64) has no damage.
  if (item.id === 'nail-rivet-gun') return 'java-zero-damage';

  const rulesLevel = typeof item.rulesLevel === 'string' ? item.rulesLevel : '';
  const text = itemText(item);
  if (/Anti-Missile System/i.test(text) && /Defensive/i.test(text)) {
    return 'defensive-system';
  }
  if (rulesLevel === 'STANDARD' && /\b(?:i?NARC|Plasma)\b/i.test(text)) {
    return 'standard-special-effect';
  }
  if (rulesLevel !== 'STANDARD') {
    return 'nonstandard-data-gap';
  }
  return null;
}

function addedAmmoIds(classification: string | null): string[] {
  return javaCatalogAdditions
    .filter((row) => row.kind === 'ammunition')
    .flatMap((row) => {
      if (!isAmmoEntry(row.values))
        throw Error('Incomplete Java ammo fixture: ' + row.native);
      return ammoCompatibilityGapClass(row.values) === classification
        ? [row.values.id]
        : [];
    })
    .sort();
}
function withAddedAmmoGroups(
  previous: Readonly<Record<string, readonly string[]>>,
): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(previous).map(([group, ids]) => [
      group,
      [...ids, ...addedAmmoIds(group)].sort(),
    ]),
  );
}

export {
  addedAmmoIds,
  withAddedAmmoGroups,
  EXPECTED_BATTLEMECH_AMMO_GAP_IDS,
  EXPECTED_BATTLEMECH_COMPATIBLE_AMMO_IDS,
  EXPECTED_DESIGNATOR_DEFENSIVE_SPECIAL_FAMILY_IDS,
  EXPECTED_EXPERIMENTAL_EMPTY_COMPATIBLE_AMMO_IDS,
  EXPECTED_MULTI_MODE_SPECIAL_WEAPON_FAMILY_IDS,
  EXPECTED_SCOPE_SPLIT_AMMO_GAP_IDS,
  EXPECTED_STREAK_WEAPON_FAMILY_IDS,
  EXPECTED_STRING_DAMAGE_RESOLUTIONS,
  EXPECTED_UNOFFICIAL_EMPTY_COMPATIBLE_AMMO_IDS,
  EXPECTED_ZERO_DAMAGE_RANGED_WEAPON_IDS,
  GameSide,
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
  ABSENT_ROTARY_AC_10_20_WEAPON_IDS,
  WEAPON_DATABASE,
  allWeaponCatalogItems,
  ammoCompatibilityGapClass,
  ammoIdsByGapClass,
  ammoItems,
  consumeAmmo,
  createMinimalUnitState,
  electronicsItems,
  familyItems,
  getSPADefinition,
  getTotalAmmo,
  getWeaponData,
  hasAmmoForWeapon,
  hydrateAmmoStateFromFullUnit,
  ids,
  initializeAmmoState,
  isAMS,
  isLBXAC,
  isNarc,
  isRotaryAutocannon,
  isStreakLauncher,
  isStringDamageWeapon,
  isTAG,
  isUltraAutocannon,
  itemText,
  miscellaneousItems,
  officialIndex,
  officialUnitArtemisAllocationAudit,
  physicalWeaponItems,
  rangedWeaponItems,
  resolveAmmoBV,
  resolveCatalogDamage,
  resolveEquipmentBV,
  resolveSpecialProjectileHit,
  selectWeaponMode,
  shouldSpendAmmoAndHeatOnMiss,
  toAIUnitState,
  toAIWeapon,
  toCatalogAIUnitState,
  weaponCatalogIds,
  weaponLookup,
  zeroDamageClassification,
};
export type {
  AmmoCompatibilityGapClass,
  AmmoCompatibilitySupportId,
  ICatalogWeaponStats,
  IFullUnit,
};
