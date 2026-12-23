/**
 * Catalog document fixtures shared by the infantry engine and store tests.
 */

import fs from 'fs';
import path from 'path';

import {
  mapRulesLevel,
  mapTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { CURRENT_UNIT_SCHEMA_VERSION } from '@/types/contracts/generated/unit.zod';
import { RULES_LEVEL_TAGS } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import {
  buildFieldGun,
  findFieldGunCatalogEntry,
} from '@/utils/construction/infantry/fieldGuns';
import { resolveInfantryProtection } from '@/utils/construction/infantry/infantryBVAdapter';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import {
  resolveInfantryOffenseSource,
  squadMotionTypeForMotive,
  totalTroopers,
} from '@/utils/construction/infantry/platoonComposition';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

const INFANTRY_DIR = 'public/data/units/infantry';

export function loadCatalogDoc(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(INFANTRY_DIR, filename), 'utf8')),
  );
}

export function openFromContract(doc: IUnitContract): InfantryState {
  const mapped = mapInfantryDefinition(doc);
  return { ...createDefaultInfantryState(mapped), ...mapped };
}

export function saveFull(state: InfantryState): IUnitContract {
  return UnitContract.parse(
    JSON.parse(
      JSON.stringify(
        serializeCustomSmallUnitState(state, {
          id: `custom-${state.id}`,
          chassis: state.chassis,
          variant: state.model,
          era: getEditorSaveEra(state) ?? Era.LATE_SUCCESSION_WARS,
        }),
      ),
    ),
  );
}

export function stripToPortable(saved: IUnitContract): IUnitContract {
  const raw = JSON.parse(JSON.stringify(saved)) as Record<string, unknown>;
  delete raw.smallUnitEditor;
  delete raw.sourceDefinition;
  delete raw.librarySource;
  return UnitContract.parse(raw);
}

export function saveAndStripWrappers(state: InfantryState): IUnitContract {
  const saved = JSON.parse(
    JSON.stringify(
      serializeCustomSmallUnitState(state, {
        id: `custom-${state.id}`,
        chassis: state.chassis,
        variant: state.model,
        era: getEditorSaveEra(state) ?? Era.LATE_SUCCESSION_WARS,
      }),
    ),
  ) as Record<string, unknown>;
  delete saved.smallUnitEditor;
  delete saved.sourceDefinition;
  delete saved.librarySource;
  return UnitContract.parse(saved);
}

export function savePortable(state: InfantryState, id = `custom-${state.id}`) {
  const saved = serializeCustomSmallUnitState(state, {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: getEditorSaveEra(state) ?? Era.LATE_SUCCESSION_WARS,
  });
  return UnitContract.parse(JSON.parse(JSON.stringify(saved)));
}

/**
 * Construct a provably historical pre-Phase-2 portable infantry document
 * matching `HEAD` (`8c230145b`) `mapInfantryDefinition` + `infantryEditorSchema`
 * + `serializeCustomSmallUnitState` directly from a canonical catalog file.
 *
 * Pre-Phase-2 (`8c230145b`) behavior facts:
 * - `armorKit` matched only `InfantryArmorKit` enum display strings, falling back
 *   to `InfantryArmorKit.NONE` for all MegaMek `F_ARMOR_KIT` / flag-only units.
 * - `specialization` defaulted to `InfantrySpecialization.NONE`.
 * - `hasAntiMechTraining` defaulted to `false`.
 * - `beastMount` and all Phase-2 explicit fields (`mountedInstallations`,
 *   `motiveDeclaration`, `specializationMask`, `armorKitName`,
 *   `customArmorDamageDivisor`, `customArmorName`, `armorFlags`,
 *   `prostheticEnhancements`, `prostheticEnhancementCounts`, `disposableWeapon`,
 *   `srmMunition`, `manualMPOverride`) did not exist on `smallUnitEditor`.
 * - `fieldGuns` mapped only the 13-entry `FIELD_GUN_CATALOG` without
 *   `assignmentId` or `sourceRow` (non-catalog artillery/guns mapped to `[]`).
 * - `augmentationType` was `source.augmentations?.join(', ')` (`""` when `[]`).
 */
interface PrePhase2EditorPayload {
  name: string;
  chassis: string;
  model: string;
  mulId: string;
  year: number;
  rulesLevel: ReturnType<typeof mapRulesLevel>;
  techBase: ReturnType<typeof mapTechBase>;
  librarySource: IUnitContract;
  unitType: UnitType.INFANTRY;
  umuMP?: number;
  squadSize: number;
  numberOfSquads: number;
  motionType: SquadMotionType;
  infantryMotive: InfantryMotive;
  platoonComposition: { squads: number; troopersPerSquad: number };
  groundMP: number;
  jumpMP: number;
  primaryWeapon: string;
  primaryWeaponId?: string;
  secondaryWeapon?: string;
  secondaryWeaponId?: string;
  secondaryWeaponCount: number;
  armorKit: InfantryArmorKit;
  damageDivisor: number;
  specialization: InfantrySpecialization;
  hasAntiMechTraining: boolean;
  isAugmented: boolean;
  augmentationType?: string;
  fieldGuns: Array<{
    weaponId: string;
    equipmentId: string;
    name: string;
    ammoRounds: number;
    crewCount: number;
    crew: number;
  }>;
}

export function buildPrePhase2Editor(
  source: IUnitContract,
): PrePhase2EditorPayload {
  if (
    !source.chassis ||
    source.year === undefined ||
    !source.rulesLevel ||
    !source.techBase ||
    !source.platoon ||
    !source.primaryWeapon
  ) {
    throw new Error('Expected a complete catalog infantry definition');
  }
  const motionType =
    source.motionType === 'SUBMARINE'
      ? SquadMotionType.UMU
      : Object.entries(SquadMotionType).find(
          ([key]) => key === source.motionType,
        )?.[1];
  if (!motionType) {
    throw new Error(
      `Unsupported test motionType: ${String(source.motionType)}`,
    );
  }
  const infantryMotive =
    Object.values(InfantryMotive).find(
      (motive) => squadMotionTypeForMotive(motive) === motionType,
    ) ?? InfantryMotive.FOOT;
  const primary =
    typeof source.primaryWeapon === 'string'
      ? { name: source.primaryWeapon, id: source.primaryWeapon }
      : source.primaryWeapon;
  const armorKit =
    Object.values(InfantryArmorKit).find((kit) => kit === source.armorKit) ??
    InfantryArmorKit.NONE;

  const tags: Record<string, string | string[]> = {
    motion_type: source.motiveType ?? 'Leg',
    Primary: primary.name,
    squadn: String(source.platoon.squadCount),
    armordivisor: String(source.customArmorDamageDivisor ?? 1),
    specialization: String(source.specializations ?? 0),
    augmentation: source.augmentations ?? [],
    ...source.prostheticEnhancements,
    ...Object.fromEntries(
      Object.entries(source.prostheticEnhancementCounts ?? {}).map(([k, v]) => [
        `${k}Count`,
        String(v),
      ]),
    ),
    'Troopers Equipment': (source.equipment ?? [])
      .filter((e) => e.location === 'TROOPERS')
      .map((e) => e.name ?? e.id),
    'Field Guns Equipment': (source.equipment ?? [])
      .filter((e) => e.location === 'FIELD_GUNS')
      .map((e) => e.name ?? e.id),
  };
  if (source.secondaryWeapon) {
    tags.Secondary = source.secondaryWeapon.name;
    tags.secondn = String(source.secondaryWeapon.count ?? 0);
  }
  for (const flag of source.armorFlags ?? []) tags[flag] = '';
  if (source.armorKit) tags.armorKit = source.armorKit;
  if (source.customArmorName) tags.armor_name = source.customArmorName;
  const protection = resolveInfantryProtection(tags);
  const movement = resolveInfantryOffenseSource(
    tags,
    protection.isArmorEncumbering,
  );

  if (movement.runMP === undefined || movement.jumpMP === undefined)
    throw new Error('Expected known catalog movement');
  const model = source.model ?? '';
  return {
    name: [source.chassis, model].filter(Boolean).join(' '),
    chassis: source.chassis,
    model,
    mulId: String(source.mulId ?? -1),
    year: source.year,
    rulesLevel: mapRulesLevel(source.rulesLevel),
    techBase: mapTechBase(source.techBase),
    librarySource: JSON.parse(JSON.stringify(source)) as IUnitContract,
    unitType: UnitType.INFANTRY,
    umuMP: movement.umuMP,
    squadSize: source.platoon.squadSize,
    numberOfSquads: source.platoon.squadCount,
    motionType,
    infantryMotive,
    platoonComposition: {
      squads: source.platoon.squadCount,
      troopersPerSquad: source.platoon.squadSize,
    },
    groundMP: movement.runMP,
    jumpMP: movement.jumpMP,
    primaryWeapon: primary.name,
    primaryWeaponId: primary.id,
    ...(source.secondaryWeapon
      ? {
          secondaryWeapon: source.secondaryWeapon.name,
          secondaryWeaponId: source.secondaryWeapon.id,
          secondaryWeaponCount: source.secondaryWeapon.count,
        }
      : { secondaryWeaponCount: 0 }),
    armorKit,
    damageDivisor: source.damageDivisor ?? 1,
    specialization: InfantrySpecialization.NONE,
    hasAntiMechTraining: false,
    isAugmented: !!source.augmentations?.length,
    augmentationType: source.augmentations?.join(', '),
    fieldGuns: (source.equipment ?? [])
      .filter((e) => e.location === 'FIELD_GUNS')
      .flatMap((e) => {
        const gun = findFieldGunCatalogEntry(e);
        return gun ? [buildFieldGun(gun, 0)] : [];
      }),
  };
}

export function buildPrePhase2PortableDoc(
  source: IUnitContract,
  options?: {
    editEditor?: (editor: PrePhase2EditorPayload) => void;
    editContract?: (contract: Record<string, unknown>) => void;
  },
): IUnitContract {
  const baselineEditor = buildPrePhase2Editor(source);
  const editor: PrePhase2EditorPayload = JSON.parse(
    JSON.stringify(baselineEditor),
  );
  options?.editEditor?.(editor);

  const projectOld = (value: PrePhase2EditorPayload) => ({
    unitType: value.unitType,
    year: value.year,
    mulId: value.mulId,
    techBase: value.techBase === TechBase.CLAN ? 'CLAN' : 'INNER_SPHERE',
    rulesLevel: RULES_LEVEL_TAGS[value.rulesLevel],
    platoon: {
      squadSize: value.squadSize,
      squadCount: value.numberOfSquads,
      totalTroopers: totalTroopers(value.platoonComposition),
    },
    motionType: value.motionType.toUpperCase(),
    motiveType: squadMotionTypeForMotive(value.infantryMotive),
    primaryWeapon: {
      id: value.primaryWeaponId ?? value.primaryWeapon,
      name: value.primaryWeapon,
    },
    secondaryWeapon: value.secondaryWeapon
      ? {
          id: value.secondaryWeaponId ?? value.secondaryWeapon,
          name: value.secondaryWeapon,
          count: value.secondaryWeaponCount,
        }
      : undefined,
    armorKit: value.armorKit,
    damageDivisor: value.damageDivisor,
  });

  const baseProj = projectOld(baselineEditor);
  const curProj = projectOld(editor);
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(curProj)) {
    if (
      JSON.stringify(v) !== JSON.stringify(baseProj[k as keyof typeof baseProj])
    ) {
      patch[k] = v;
    }
  }

  const raw: Record<string, unknown> = {
    ...JSON.parse(JSON.stringify(source)),
    ...patch,
    schemaVersion: CURRENT_UNIT_SCHEMA_VERSION,
    id: `legacy-${source.id}`,
    chassis: editor.chassis,
    model: editor.model,
    variant: editor.model,
    family: 'infantry',
    unitType: UnitType.INFANTRY,
    era: source.era,
    smallUnitEditor: editor,
  };
  options?.editContract?.(raw);
  return UnitContract.parse(raw);
}
