import type { BattleArmorState } from '@/unit-editor/battleArmorState';
import type { InfantryState } from '@/unit-editor/infantryState';
import type { ProtoMechState } from '@/unit-editor/protoMechState';

import { projectBattleArmorDefinition } from '@/services/units/unitLoaderService/battleArmorDefinitionProjection';
import { projectInfantryEditorDefinition } from '@/services/units/unitLoaderService/infantryDefinitionProjection';
import {
  mapProtoMechDefinitionToState,
  mapBattleArmorDefinitionToState,
} from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import {
  applyUnitTechBaseIdentity,
  serializeTechBaseMode,
  TechBaseMode,
} from '@/types/construction/TechBaseConfiguration';
import {
  BattleArmorLocation,
  ProtoMechLocation,
} from '@/types/construction/UnitLocation';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { CURRENT_UNIT_SCHEMA_VERSION } from '@/types/contracts/generated/unit.zod';
import { RULES_LEVEL_TAGS as RULES_LEVEL } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { BattleArmorChassisType } from '@/types/unit/PersonnelInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  battleArmorEditorSchema,
  protoMechEditorSchema,
  infantryEditorSchema,
} from '@/types/unit/SmallUnitSerialization';
import { savedSourceDefinition } from '@/unit-editor/unitSaveLineage';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { protoArmorContractType } from '@/utils/construction/protomech/armorType';
import {
  getProtoWeightClass,
  toProtoCatalogWeightClassToken,
} from '@/utils/construction/protomech/weightClass';

import type { CustomUnitSaveIdentity } from './CustomUnitSerializer';

import { smallUnitEquipmentRows } from './CustomUnitSerializer.smallUnitMounts';
import { carriedQuirkFacts } from './designQuirks';
import { smallUnitQuirks } from './smallUnitQuirks';

type Row = Record<string, unknown>;

/** Small-unit store -> contract, retaining source declarations and exact editor facts. */
export function serializeCustomSmallUnitState(
  state: ProtoMechState | BattleArmorState | InfantryState,
  identity: CustomUnitSaveIdentity,
  purpose: 'document' | 'fingerprint' = 'document',
): IUnitContract & {
  family: 'protomechs' | 'battlearmor' | 'infantry';
  smallUnitEditor:
    | ReturnType<typeof protoMechEditorSchema.parse>
    | ReturnType<typeof battleArmorEditorSchema.parse>
    | ReturnType<typeof infantryEditorSchema.parse>;
} {
  const family =
    state.unitType === UnitType.PROTOMECH
      ? 'protomechs'
      : state.unitType === UnitType.BATTLE_ARMOR
        ? 'battlearmor'
        : 'infantry';
  const source = state.librarySource;
  const smallUnitEditor = (
    state.unitType === UnitType.PROTOMECH
      ? protoMechEditorSchema
      : state.unitType === UnitType.BATTLE_ARMOR
        ? battleArmorEditorSchema
        : infantryEditorSchema
  ).parse({
    ...state,
    ...(state.unitType === UnitType.BATTLE_ARMOR &&
    Number.isNaN(state.weightPerTrooper)
      ? { weightPerTrooper: null }
      : {}),
    ...(state.unitType === UnitType.PROTOMECH
      ? { weightClass: getProtoWeightClass(state.tonnage) }
      : {}),
    chassis: identity.chassis,
    model: identity.variant,
    name: [identity.chassis, identity.variant].filter(Boolean).join(' '),
  });
  const location = (value: string) => {
    const tag = Object.entries({
      ...ProtoMechLocation,
      ...BattleArmorLocation,
    }).find(([, name]) => name === value)?.[0];
    if (!tag) throw new TypeError(`Unknown small-unit location: ${value}`);
    return tag;
  };
  const project = (
    value: ProtoMechState | BattleArmorState | InfantryState,
  ): Record<string, unknown> => ({
    unitType: value.unitType,
    year: value.year,
    mulId: value.mulId,
    // Compare the designation as well as the chassis side. A Mixed Clan
    // chassis and a pure Clan design have the same binary editor selection.
    techBase: serializeTechBaseMode(
      value.techBaseMode === TechBaseMode.MIXED
        ? TechBaseMode.MIXED
        : value.techBase === TechBase.CLAN
          ? TechBaseMode.CLAN
          : TechBaseMode.INNER_SPHERE,
    ),
    ...(value.unitType === UnitType.BATTLE_ARMOR &&
    value.techBaseMode !== TechBaseMode.MIXED &&
    value.librarySource?.clanChassis !== undefined
      ? { clanChassis: value.techBase === TechBase.CLAN }
      : {}),
    rulesLevel: RULES_LEVEL[value.rulesLevel],
    ...(value.unitType === UnitType.INFANTRY
      ? projectInfantryEditorDefinition(value)
      : value.unitType === UnitType.PROTOMECH
        ? {
            tonnage: value.tonnage,
            weightClass: toProtoCatalogWeightClassToken(
              getProtoWeightClass(value.tonnage),
            ),
            isQuad: value.chassisType === ProtoChassis.QUAD,
            isGlider: value.chassisType === ProtoChassis.GLIDER,
            hasMainGun: value.hasMainGun,
            engine: {
              type: value.librarySource?.engine?.type ?? 'FUSION',
              rating: value.engineRating,
            },
            movement: { cruiseMP: value.cruiseMP, jumpMP: value.jumpMP },
            armor: {
              type: protoArmorContractType(value.armorType),
              byLocation: Object.fromEntries(
                Object.entries(value.armorByLocation).map(([key, points]) => [
                  location(key),
                  points,
                ]),
              ),
            },
            mainGun: {
              weapons: value.equipment
                .filter(
                  (mount) => mount.location === ProtoMechLocation.MAIN_GUN,
                )
                .map((mount) => ({ id: mount.equipmentId, name: mount.name })),
            },
          }
        : projectBattleArmorDefinition(value)),
    ...(value.unitType === UnitType.PROTOMECH
      ? {
          equipment: value.equipment.map((mount) => ({
            id: mount.equipmentId,
            name: mount.name,
            location: location(mount.location),
            ...('unitLocation' in mount
              ? { unitLocation: mount.unitLocation }
              : {}),
            ...('isAPMount' in mount ? { isAPMMounted: mount.isAPMount } : {}),
          })),
        }
      : {}),
  });
  const loaded =
    source && state.unitType !== UnitType.INFANTRY
      ? state.unitType === UnitType.PROTOMECH
        ? mapProtoMechDefinitionToState(source)
        : mapBattleArmorDefinitionToState(source)
      : undefined;
  const original =
    source && state.unitType === UnitType.INFANTRY
      ? { ...state, ...mapInfantryDefinition(source) }
      : loaded;
  const baseline = original ? project(original) : {};
  // Two installations can look identical in the editor while their source
  // placements differ. Check their row identities even on a visual no-op.
  const hasRowIdentity =
    state.unitType !== UnitType.INFANTRY &&
    state.equipment.some((item) => item.sourceRow !== undefined);
  const equipmentRows = (rows: Row[]) =>
    source && loaded && state.unitType !== UnitType.INFANTRY
      ? smallUnitEquipmentRows(
          { mounts: state.equipment, rows },
          { mounts: loaded.equipment, rows: baseline.equipment as Row[] },
          (source.equipment ?? []) as Row[],
          purpose,
        )
      : rows;
  const patch = Object.fromEntries(
    Object.entries(project(state))
      .filter(
        ([key, value]) =>
          !source ||
          (key === 'equipment' && hasRowIdentity) ||
          JSON.stringify(value) !== JSON.stringify(baseline[key]),
      )
      .map(([key, value]) => {
        if (key === 'equipment') return [key, equipmentRows(value as Row[])];
        // These maps describe all occupied slots. Merging the old record
        // would restore any slot removed from the editor.
        if (
          state.unitType === UnitType.INFANTRY &&
          (key === 'prostheticEnhancements' ||
            key === 'prostheticEnhancementCounts')
        )
          return [key, value];
        const original = source?.[key];
        return [
          key,
          typeof value === 'object' &&
          value !== null &&
          !Array.isArray(value) &&
          typeof original === 'object' &&
          original !== null &&
          !Array.isArray(original)
            ? { ...original, ...value }
            : value,
        ];
      }),
  );
  const clearedSourceFields: Record<string, undefined> = {};
  if (
    state.unitType === UnitType.INFANTRY &&
    !(state.motionType === SquadMotionType.BEAST && state.beastMount)
  ) {
    clearedSourceFields.beastMount = undefined;
  }
  if (
    state.unitType === UnitType.BATTLE_ARMOR &&
    (state.chassisType !== BattleArmorChassisType.QUAD ||
      !state.hasTurretMount ||
      state.turretSize === 0)
  ) {
    clearedSourceFields.turretSize = undefined;
    clearedSourceFields.hasModularTurret = undefined;
  }
  // The editor's recorded original replaces any record the source carried.
  // Quirks come from the editor, which may have removed the source's.
  const {
    sourceDefinition: _sourceLineage,
    quirks: _sourceQuirks,
    weaponQuirks: _sourceWeaponQuirks,
    ...sourceFacts
  } = source ?? {};
  const definition = UnitContract.parse({
    ...sourceFacts,
    ...patch,
    ...clearedSourceFields,
    ...carriedQuirkFacts(smallUnitQuirks(state)),
    ...savedSourceDefinition(state.sourceDefinition),
    schemaVersion: CURRENT_UNIT_SCHEMA_VERSION,
    id: identity.id,
    chassis: identity.chassis,
    model: identity.variant,
    variant: identity.variant,
    family,
    unitType: state.unitType,
    era: source?.year === state.year ? source.era : identity.era,
    smallUnitEditor,
  });
  return {
    ...applyUnitTechBaseIdentity(definition, state, family),
    family,
    smallUnitEditor,
  };
}
