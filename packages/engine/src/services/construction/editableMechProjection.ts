import type { ISourceOnlyCriticalSlot } from '@/services/units/unitLoaderService/criticalSlotRecognitionTypes';
import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';
import type { IArmorAllocation } from '@/types/construction/ArmorAllocation';
import type {
  IComponentTechBases,
  TechBaseComponent,
} from '@/types/construction/TechBaseConfiguration';
import type { TechBase } from '@/types/enums/TechBase';
import type {
  ICriticalSlotPart,
  IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';
import type { Era } from '@/types/temporal/Era';
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';
import type { UnitState } from '@/unit-editor/unitState';
import type { JumpJetType } from '@/utils/construction/movementCalculations';
import type { UnitData } from '@/utils/construction/validate-bv-types';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { mapDonorStructureType } from '@/types/construction/InternalStructureType';
import {
  resolveUnitChassisTechBase,
  serializeComponentTechBases,
  serializeTechBaseMode,
  TechBaseMode,
} from '@/types/construction/TechBaseConfiguration';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { calculateRatedWalkMP } from '@/utils/construction/engineCalculations';
import { mountedCriticalName } from '@/utils/construction/equipmentBVCatalogData';
import { mechJumpMP } from '@/utils/construction/frankenJump';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { frankenDonorTypeName } from '@/utils/construction/structureCalculations';
import {
  joinPairedSlotTexts,
  pairedSlotTexts,
} from '@/utils/construction/superheavyAmmoPairs';
import { deriveEffectiveConfiguration } from '@/utils/construction/validate-bv-calculator-setup';
import { toMechLoc } from '@/utils/construction/validate-bv-normalizers';
import { frameSlotToken } from '@/utils/equipment/frameSlots';

import type {
  IEditableMech,
  IArmorAllocation as IEditableArmorAllocation,
  IEquipmentSlot,
} from './editableMech.types';

import { extractJumpMP } from './CalculationService.calculations';

export function buildEditableArmorAllocation(
  armorAllocation: IArmorAllocation,
): IEditableArmorAllocation {
  return {
    head: armorAllocation[MechLocation.HEAD],
    centerTorso: armorAllocation[MechLocation.CENTER_TORSO],
    centerTorsoRear: armorAllocation.centerTorsoRear,
    leftTorso: armorAllocation[MechLocation.LEFT_TORSO],
    leftTorsoRear: armorAllocation.leftTorsoRear,
    rightTorso: armorAllocation[MechLocation.RIGHT_TORSO],
    rightTorsoRear: armorAllocation.rightTorsoRear,
    leftArm: armorAllocation[MechLocation.LEFT_ARM],
    rightArm: armorAllocation[MechLocation.RIGHT_ARM],
    leftLeg: armorAllocation[MechLocation.LEFT_LEG],
    rightLeg: armorAllocation[MechLocation.RIGHT_LEG],
    frontLeftLeg: armorAllocation[MechLocation.FRONT_LEFT_LEG] ?? 0,
    frontRightLeg: armorAllocation[MechLocation.FRONT_RIGHT_LEG] ?? 0,
    rearLeftLeg: armorAllocation[MechLocation.REAR_LEFT_LEG] ?? 0,
    rearRightLeg: armorAllocation[MechLocation.REAR_RIGHT_LEG] ?? 0,
    centerLeg: armorAllocation[MechLocation.CENTER_LEG] ?? 0,
  };
}

export interface IEditableMechProjectionInput {
  readonly bvContext?: IMechBVContext;
  /** The jets, as the editor counts them (`mechJumpMP`). */
  readonly jumpMP?: number;
  readonly jumpJetType?: JumpJetType;
  readonly name: string;
  readonly chassis: string;
  readonly model: string;
  readonly tonnage: number;
  readonly configuration: MechConfiguration;
  readonly techBase: string;
  readonly techBaseMode?: TechBaseMode;
  readonly componentTechBases?: Pick<
    IComponentTechBases,
    TechBaseComponent.CHASSIS
  >;
  readonly engineType: IEditableMech['engineType'];
  readonly engineRating: number;
  readonly internalStructureType: IEditableMech['structureType'];
  readonly frankenStructure?: IEditableMech['frankenStructure'];
  readonly gyroType: IEditableMech['gyroType'];
  readonly cockpitType: IEditableMech['cockpitType'];
  readonly armorType: IEditableMech['armorType'];
  readonly armorTonnage?: number;
  readonly armorAllocation: IArmorAllocation;
  readonly heatSinkType: IEditableMech['heatSinkType'];
  readonly heatSinkCount: number;
  readonly equipment: readonly IMountedEquipmentInstance[];
}

/**
 * Compile-time brand. The symbol is declared, never exported and never given a value, so only
 * {@link buildEditableMechProjectionInput} (which casts to it) can produce a value of this type.
 * `projectEditableMech` accepts only the branded type: a hand-built object, a raw `UnitState`, or an
 * input built through an aliased or namespace import cannot be passed, whatever the caller imports.
 */
declare const projectionInputBrand: unique symbol;
type ProjectionInputBrand = { readonly [projectionInputBrand]: true };

/** What `projectEditableMech` accepts: the input as the one owner built it. */
export type EditableMechProjectionInput = IEditableMechProjectionInput &
  ProjectionInputBrand;

/**
 * Every field of {@link IEditableMechProjectionInput}. `satisfies` makes the list exhaustive: adding a
 * field to the interface without listing it here is a compile error, so the owner can never silently
 * drop one (this is how `PreviewTab` once lost `bvContext`).
 */
const PROJECTION_INPUT_FIELDS = {
  bvContext: true,
  jumpMP: true,
  jumpJetType: true,
  name: true,
  chassis: true,
  model: true,
  tonnage: true,
  configuration: true,
  techBase: true,
  techBaseMode: true,
  componentTechBases: true,
  engineType: true,
  engineRating: true,
  internalStructureType: true,
  frankenStructure: true,
  gyroType: true,
  cockpitType: true,
  armorType: true,
  armorTonnage: true,
  armorAllocation: true,
  heatSinkType: true,
  heatSinkCount: true,
  equipment: true,
} as const satisfies Record<keyof IEditableMechProjectionInput, true>;

/**
 * The one owner of `projectEditableMech`'s input. Picks every projection field from the unit's state
 * (a `UnitState`, the unit store's state, or a props object carrying the same fields) and nothing
 * else. Read points pass their state to this function; none assembles the input field by field.
 * Absent fields stay absent so `projectEditableMech`'s undefined checks keep their meaning.
 */
export function buildEditableMechProjectionInput<
  S extends IEditableMechProjectionInput,
>(
  source: S,
): Pick<S, Extract<keyof S, keyof IEditableMechProjectionInput>> &
  ProjectionInputBrand {
  // Generic so a caller keeps its own narrower field types (the store's engine and gyro enums).
  const input: Record<string, unknown> = {};
  for (const key of Object.keys(PROJECTION_INPUT_FIELDS)) {
    const value = (source as Record<string, unknown>)[key];
    if (value !== undefined) input[key] = value;
  }
  return input as Pick<
    S,
    Extract<keyof S, keyof IEditableMechProjectionInput>
  > &
    ProjectionInputBrand;
}

/** Shared construction-service projection for editor summaries and record sheets. */
export function projectEditableMech(
  state: EditableMechProjectionInput,
  walkMP: number,
  id = 'preview',
): IEditableMech {
  const sourceChassis = resolveUnitChassisTechBase(
    'battlemechs',
    state.bvContext?.source ?? {},
  );
  // The loader's binary IS fallback is not construction evidence. Only a
  // source-backed selection may replace the legacy BV owner's fallback.
  const chassisTechBase =
    sourceChassis === undefined
      ? undefined
      : (state.componentTechBases?.chassis ?? sourceChassis);
  return {
    id,
    bvContext: state.bvContext,
    jumpMP: state.jumpMP === undefined ? undefined : mechJumpMP(state),
    chassis: state.chassis || state.name.split(' ')[0] || 'Unknown',
    variant:
      state.model || state.name.split(' ').slice(1).join(' ') || 'Custom',
    tonnage: state.tonnage,
    configuration: state.configuration,
    techBase: state.techBase as TechBase,
    ...(state.techBaseMode === undefined
      ? {}
      : { techBaseMode: state.techBaseMode }),
    ...(chassisTechBase === undefined ? {} : { chassisTechBase }),
    engineType: state.engineType,
    engineRating: state.engineRating,
    walkMP,
    structureType: state.internalStructureType,
    frankenStructure: state.frankenStructure,
    gyroType: state.gyroType,
    cockpitType: state.cockpitType,
    armorType: state.armorType,
    ...(state.armorTonnage === undefined
      ? {}
      : { armorTonnage: state.armorTonnage }),
    armorAllocation: buildEditableArmorAllocation(state.armorAllocation),
    heatSinkType: state.heatSinkType,
    heatSinkCount: state.heatSinkCount,
    equipment: state.equipment.map((item) => ({
      instanceId: item.instanceId,
      name: item.name,
      category: item.category,
      slots: item.slots,
      splitSlots: item.splitSlots,
      spreadSlots: item.spreadSlots,
      criticalSlots: item.criticalSlots,
      isRearMounted: item.isRearMounted,
      equipmentId: item.equipmentId,
      location: item.location ?? '',
      slotIndex: item.slots?.[0] ?? 0,
    })),
    isDirty: false,
  };
}

/** Source details that normalization cannot represent; never a cached BV. */
export interface IMechBVContext {
  readonly source: IRawSerializedUnit;
  readonly equipment: readonly IMountedEquipmentInstance[];
  /**
   * What the loader made of the source: a live value still equal to its
   * baseline is unedited (keepSourceValue). Drafts persisted before row 2.2.35
   * lack year, rulesLevel and era.
   */
  readonly types: Pick<
    UnitState,
    | 'engineType'
    | 'gyroType'
    | 'internalStructureType'
    | 'cockpitType'
    | 'armorType'
    | 'heatSinkType'
  > &
    Partial<Pick<UnitState, 'year' | 'rulesLevel'>> & {
      /** The source's stored era, read once by the loader (findEra). */
      readonly era?: Era;
    };
  /**
   * Source cells the editor cannot manipulate but a save writes back
   * unchanged. Armor and structure markers are here only when their number does
   * not match the type, or in a draft from before they were mounts.
   */
  readonly sourceOnlySlots?: readonly ISourceOnlyCriticalSlot[];
}

/** The structure type of one location; a FrankenMek states its own there. */
function structureTypeAt(
  location: MechLocation,
  type: IEditableMech['structureType'],
  franken: ISerializedStructure | undefined,
): IEditableMech['structureType'] {
  return franken?.typeByLocation
    ? mapDonorStructureType(frankenDonorTypeName(franken, location))
    : type;
}

/**
 * A source armor or structure marker is gone once the live type of its kind,
 * in a FrankenMek that of its location, differs from the loaded baseline:
 * changing that type replaces the old markers. Other source-only cells are
 * never removed by a type change.
 */
export function isSourceMarkerRemoved(
  cell: Pick<ISourceOnlyCriticalSlot, 'kind' | 'location'>,
  { types, source }: Pick<IMechBVContext, 'types' | 'source'>,
  live: Pick<IEditableMech, 'armorType' | 'structureType' | 'frankenStructure'>,
): boolean {
  if (cell.kind === 'armor-marker') return live.armorType !== types.armorType;
  if (cell.kind === 'structure-marker')
    return (
      structureTypeAt(
        cell.location,
        live.structureType,
        live.frankenStructure,
      ) !==
      structureTypeAt(
        cell.location,
        types.internalStructureType,
        source.structure,
      )
    );
  return false;
}

/** The source cells a save of this unit writes back; nothing may take them. */
export function keptSourceCells(
  state: Pick<
    UnitState,
    'armorType' | 'internalStructureType' | 'frankenStructure'
  > & {
    readonly bvContext?: IMechBVContext;
  },
): readonly ISourceOnlyCriticalSlot[] {
  const context = state.bvContext;
  return (context?.sourceOnlySlots ?? []).filter(
    (cell) =>
      !isSourceMarkerRemoved(cell, context!, {
        armorType: state.armorType,
        structureType: state.internalStructureType,
        frankenStructure: state.frankenStructure,
      }),
  );
}

/**
 * A live value still equal to its loaded baseline is unedited, so it keeps the
 * source's own value (GetPut); an edited one, or a source without the value,
 * takes `derived`.
 */
export function keepSourceValue<T>(
  live: unknown,
  baseline: unknown,
  original: T | undefined,
  derived: T,
): T {
  return live === baseline && original ? original : derived;
}

/** The source's armor tag and patchwork sections describe the same installation. */
export function projectMechArmorIdentity(
  live: IEditableMech['armorType'],
  context: IMechBVContext | undefined,
  fallback: string,
): Pick<
  NonNullable<IRawSerializedUnit['armor']>,
  'type' | 'typeByLocation' | 'techBaseByLocation'
> {
  const source = context?.source.armor;
  const type = keepSourceValue(
    live,
    context?.types.armorType,
    source?.type,
    fallback,
  );
  return {
    type,
    ...(live === context?.types.armorType &&
    type === source?.type &&
    source.typeByLocation
      ? {
          typeByLocation: { ...source.typeByLocation },
          ...(source.techBaseByLocation && {
            techBaseByLocation: { ...source.techBaseByLocation },
          }),
        }
      : {}),
  };
}

/** Every part of a projected mount; its location is '' when unallocated. */
function liveSlotParts(item: IEquipmentSlot): readonly ICriticalSlotPart[] {
  return getSlotParts({
    ...item,
    location: (item.location || undefined) as MechLocation | undefined,
  });
}

/**
 * The live mount that is each source mount, by source index, or undefined
 * when that source mount is gone. A match has the same equipment id and the
 * exact cells of every part, never the same instanceId: save fingerprints
 * rename every live instanceId but keep bvContext's. Same-facing pairs are
 * made first, so a mount whose rear flag changed never takes another mount's
 * source. Each live mount stands for at most one source mount.
 */
export function matchSourceMounts<
  T extends Pick<IEquipmentSlot, 'equipmentId' | 'isRearMounted'>,
>(
  originals: readonly IMountedEquipmentInstance[],
  live: readonly T[],
  partsOf: (item: T) => readonly ICriticalSlotPart[],
): (T | undefined)[] {
  const mountKey = (
    item: Pick<IEquipmentSlot, 'equipmentId'>,
    parts: readonly ICriticalSlotPart[],
  ) => JSON.stringify([item.equipmentId, parts]);
  const current = live.map((item) => ({
    item,
    key: mountKey(item, partsOf(item)),
  }));
  const keys = originals.map((original) =>
    mountKey(original, getSlotParts(original)),
  );
  const matches: (T | undefined)[] = originals.map(() => undefined);
  for (const sameFacing of [true, false]) {
    originals.forEach((original, index) => {
      if (matches[index]) return;
      const match = current.findIndex(
        ({ item, key }) =>
          key === keys[index] &&
          (!sameFacing || item.isRearMounted === original.isRearMounted),
      );
      if (match >= 0) matches[index] = current.splice(match, 1)[0]?.item;
    });
  }
  return matches;
}

export function buildEditableMechBVInput(mech: IEditableMech): UnitData {
  const context = mech.bvContext;
  const source = context?.source;
  const types = context?.types;
  const sourceType = (
    live: string,
    baseline: string | undefined,
    original: string | undefined,
  ) => keepSourceValue(live, baseline, original, live);
  const criticalSlots = Object.fromEntries(
    Object.entries(source?.criticalSlots ?? {}).map(([loc, slots]) => [
      loc,
      [...slots],
    ]),
  );
  const critLocation = (location: string) => {
    const short = toMechLoc(location);
    return (
      (short &&
        Object.keys(criticalSlots).find((key) => toMechLoc(key) === short)) ||
      location.toUpperCase().replace(/ /g, '_')
    );
  };
  // A changed armor or structure type drops its old source markers.
  if (context)
    for (const cell of context.sourceOnlySlots ?? []) {
      const cells = criticalSlots[critLocation(cell.location)];
      if (
        cells?.[cell.slot] === cell.text &&
        isSourceMarkerRemoved(cell, context, mech)
      )
        cells[cell.slot] = null;
    }
  const equipment: UnitData['equipment'] = [];
  const matches = matchSourceMounts(
    context?.equipment ?? [],
    mech.equipment,
    liveSlotParts,
  );
  const kept = new Set<IEquipmentSlot>();
  const seenAt = (seen: Set<string>, location: string, slot: number) => {
    const key = `${critLocation(location)}:${slot}`;
    const before = seen.has(key);
    seen.add(key);
    return before;
  };
  const originalCells = new Set<string>();
  const liveCells = new Set<string>();
  context?.equipment.forEach((original, index) => {
    const live = matches[index];
    // The second ammunition bin of a superheavy slot owns the second half of
    // the slot's text; every other mount owns the whole text.
    const secondHalf = getSlotParts(original)
      .flatMap((part) =>
        part.slots.map((slot) => seenAt(originalCells, part.location, slot)),
      )
      .includes(true);
    // A changed rear flag rewrites the mount: source cells carry the old marker.
    if (live && live.isRearMounted === original.isRearMounted) {
      kept.add(live);
      for (const part of getSlotParts(original))
        for (const slot of part.slots) seenAt(liveCells, part.location, slot);
      const raw = source?.equipment?.[index];
      // Old saves defaulted facing to false even for rear-mounted lasers.
      // Keep their assigned cells intact. Only an unplaced source mount
      // needs its explicit facing applied to the cells found by the loader.
      if (raw?.slots === undefined && raw?.isRearMounted === false) {
        for (const part of getSlotParts(original)) {
          const cells = criticalSlots[critLocation(part.location)];
          for (const slot of part.slots) {
            const token = cells?.[slot];
            if (token) cells[slot] = token.replace(/\s*\((?:R|Rear)\)/gi, '');
          }
        }
      }
      // Recovered ammo/sinks already exist in the critical grid. Some ammo IDs
      // are also weapon IDs, so adding them here would invent extra weapons.
      // Keep the source id for reporting. The loader already matched the
      // actual technology and facing to the cells of this particular copy.
      if (raw)
        equipment.push({
          id: raw.id,
          ...(mech.techBaseMode === TechBaseMode.MIXED &&
            live.slots?.length && { mountedId: live.equipmentId }),
          location: raw.location,
          category: live.category,
          ...(live.isRearMounted === true && { isRearMounted: true }),
        });
    } else {
      // Split and spread mounts fill cells outside their primary location.
      for (const part of getSlotParts(original)) {
        const cells = criticalSlots[critLocation(part.location)];
        for (const slot of part.slots) {
          if (!cells) continue;
          const halves = pairedSlotTexts(cells[slot] ?? '');
          cells[slot] =
            halves.length > 1 ? (halves[secondHalf ? 0 : 1] ?? null) : null;
        }
      }
    }
  });
  for (const item of mech.equipment) {
    if (kept.has(item)) continue;
    const loc = critLocation(item.location);
    // A slot of the armor or structure type is a cell, never equipment.
    const token = frameSlotToken(item.equipmentId);
    if (!token)
      equipment.push({
        id: item.equipmentId,
        location: loc + (item.isRearMounted ? ' (R)' : ''),
        category: item.category,
      });
    else if (!item.slots?.length) continue;
    if (!loc) continue;
    const slots = (criticalSlots[loc] ??= []);
    const name =
      token ??
      mountedCriticalName(
        item.name ?? item.equipmentId,
        item.equipmentId,
        mech.techBaseMode === TechBaseMode.MIXED,
      ) + (item.isRearMounted ? ' (R)' : '');
    for (
      let i = 0;
      i < Math.max(1, item.slots?.length ?? item.criticalSlots ?? 1);
      i++
    ) {
      const slot = item.slots?.[i];
      if (slot === undefined) slots.push(name);
      else {
        const first = seenAt(liveCells, item.location, slot)
          ? slots[slot]
          : null;
        slots[slot] = first ? joinPairedSlotTexts(first, name) : name;
      }
    }
    for (const part of liveSlotParts(item).slice(1)) {
      const cells = (criticalSlots[critLocation(part.location)] ??= []);
      for (const slot of part.slots) cells[slot] = name;
    }
  }
  const a = mech.armorAllocation;
  const effectiveConfiguration =
    source?.configuration === mech.configuration
      ? deriveEffectiveConfiguration(
          mech.configuration,
          '',
          Object.keys(source?.armor?.allocation ?? {}),
        )
      : mech.configuration;
  const quad =
    effectiveConfiguration === MechConfiguration.QUAD ||
    effectiveConfiguration === MechConfiguration.QUADVEE;
  const allocation: UnitData['armor']['allocation'] = {
    HEAD: a.head,
    CENTER_TORSO: { front: a.centerTorso, rear: a.centerTorsoRear },
    LEFT_TORSO: { front: a.leftTorso, rear: a.leftTorsoRear },
    RIGHT_TORSO: { front: a.rightTorso, rear: a.rightTorsoRear },
    ...(quad
      ? {
          FRONT_LEFT_LEG: a.frontLeftLeg ?? 0,
          FRONT_RIGHT_LEG: a.frontRightLeg ?? 0,
          REAR_LEFT_LEG: a.rearLeftLeg ?? 0,
          REAR_RIGHT_LEG: a.rearRightLeg ?? 0,
        }
      : {
          LEFT_ARM: a.leftArm,
          RIGHT_ARM: a.rightArm,
          LEFT_LEG: a.leftLeg,
          RIGHT_LEG: a.rightLeg,
          // The shared owner also recognizes legacy Biped-labeled tripods.
          ...(mech.configuration === MechConfiguration.TRIPOD || a.centerLeg
            ? { CENTER_LEG: a.centerLeg ?? 0 }
            : {}),
        }),
  };
  let engine = sourceType(
    String(mech.engineType),
    types?.engineType,
    source?.engine?.type,
  );
  if (engine === EngineType.XL_IS) engine = 'XL';
  if (engine === EngineType.XL_CLAN) engine = 'CLAN_XL';
  if (engine === EngineType.XXL_CLAN) engine = 'XXL';
  return {
    id: source?.id ?? mech.id,
    ...(source?.riscHeatSinkOverrideKit === true && {
      riscHeatSinkOverrideKit: true,
    }),
    ...(source?.fullHeadEjection === true && { fullHeadEjection: true }),
    ...(source?.sourceDefinition && {
      sourceDefinition: source.sourceDefinition,
    }),
    chassis: mech.chassis,
    model: mech.variant,
    unitType: source?.unitType ?? 'BattleMech',
    configuration: mech.configuration ?? 'Biped',
    lamType: typeof source?.lamType === 'string' ? source.lamType : undefined,
    techBase:
      mech.techBaseMode === undefined
        ? (source?.techBase ??
          String(mech.techBase).toUpperCase().replace(/ /g, '_'))
        : serializeTechBaseMode(mech.techBaseMode),
    ...(mech.chassisTechBase === undefined
      ? {}
      : {
          componentTechBases: serializeComponentTechBases({
            chassis: mech.chassisTechBase,
          }),
        }),
    tonnage: mech.tonnage,
    engine: { type: engine, rating: mech.engineRating },
    gyro: {
      type: sourceType(
        String(mech.gyroType),
        types?.gyroType,
        source?.gyro?.type,
      ),
    },
    cockpit: sourceType(
      String(mech.cockpitType),
      types?.cockpitType,
      source?.cockpit,
    ),
    structure: {
      ...(mech.frankenStructure?.locationTonnage
        ? { locationTonnage: { ...mech.frankenStructure.locationTonnage } }
        : {}),
      type: sourceType(
        String(mech.structureType),
        types?.internalStructureType,
        source?.structure?.type,
      ),
    },
    armor: {
      ...projectMechArmorIdentity(
        mech.armorType,
        context,
        String(mech.armorType),
      ),
      allocation,
    },
    heatSinks: {
      type: sourceType(
        String(mech.heatSinkType),
        types?.heatSinkType,
        source?.heatSinks?.type,
      ),
      count: mech.heatSinkCount,
    },
    movement: {
      // Rated walk MP owns the primitive-engine rule; mech.walkMP is the fallback for an unrated mech.
      walk:
        mech.engineRating > 0 && mech.tonnage > 0
          ? calculateRatedWalkMP(
              mech.engineRating,
              mech.tonnage,
              String(mech.cockpitType),
            )
          : mech.walkMP,
      jump: mech.jumpMP ?? extractJumpMP(mech),
    },
    equipment,
    criticalSlots,
  };
}
