/**
 * Pure BattleMech armor/structure pip projection helpers for
 * `useHexMapStateFromEvents`.
 *
 * Delegates location alias parsing to existing pure owners
 * (`damageLocationShortLabel` in `damageEffectHelpers.ts` and
 * `normalizeWeaponMountLocation` in `hullDownRestrictions.ts`) and quad leg
 * placement to `quadLegAtLocation` (`quadLegLocation.ts`) instead of
 * duplicating alias tables.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` parity citations:
 * - `megamek/src/megamek/common/units/Mek.java:161-170` (`LOC_*` incl. `LOC_CENTER_LEG`)
 * - `megamek/src/megamek/common/units/Mek.java:2547-2591` (torso-only rear armor)
 * - `megamek/src/megamek/common/units/Mek.java:3153-3185` (transfer & dependent locations)
 * - `megamek/src/megamek/common/units/BipedMek.java:55-58` (biped location abbreviations)
 * - `megamek/src/megamek/common/units/QuadMek.java:66-70,88-96` (quad legs in arm/leg slots)
 * - `megamek/src/megamek/common/units/TripodMek.java:63-66` (tripod `CL` / Center Leg)
 * - `megamek/src/megamek/common/units/Entity.java:4658-4674` (shared torso internal structure)
 */

import type {
  IDamageAppliedPayload,
  IGameCreatedPayload,
  IGameUnit,
} from '@/types/gameplay';
import type {
  ArmorPipState,
  BipedPipLocation,
  ChassisArchetype,
  PipLocationState,
  QuadPipLocation,
} from '@/types/gameplay/UnitSpriteTypes';

import { damageLocationShortLabel } from '@/components/gameplay/effects/damageEffectHelpers';
import { quadLegAtLocation } from '@/components/gameplay/quadLegLocation';
import { createInitialUnitState } from '@/utils/gameplay/gameState';
import { applyCarriedDamage } from '@/utils/gameplay/gameState/carriedDamage';
import { normalizeWeaponMountLocation } from '@/utils/gameplay/hullDownRestrictions';

export type CanonicalMechLocationCode =
  | 'HD'
  | 'CT'
  | 'LT'
  | 'RT'
  | 'LA'
  | 'RA'
  | 'LL'
  | 'RL'
  | 'FLL'
  | 'FRL'
  | 'RLL'
  | 'RRL'
  | 'CL';

const INTERNAL_COMPONENT_TYPES: ReadonlySet<string> = new Set([
  'engine',
  'gyro',
  'weapon',
  'actuator',
  'heat_sink',
  'cockpit',
  'sensor',
  'life_support',
  'jump_jet',
  'ammo',
]);

const REAR_TORSO_FRONT_CODE: Readonly<
  Partial<Record<string, CanonicalMechLocationCode>>
> = {
  CTR: 'CT',
  LTR: 'LT',
  RTR: 'RT',
};

const CANONICAL_MECH_CODES: ReadonlySet<string> =
  new Set<CanonicalMechLocationCode>([
    'HD',
    'CT',
    'LT',
    'RT',
    'LA',
    'RA',
    'LL',
    'RL',
    'FLL',
    'FRL',
    'RLL',
    'RRL',
    'CL',
  ]);

const BIPED_LOCATION_BY_CODE: Readonly<
  Partial<Record<CanonicalMechLocationCode, BipedPipLocation>>
> = {
  HD: 'head',
  CT: 'centerTorso',
  LT: 'leftTorso',
  RT: 'rightTorso',
  LA: 'leftArm',
  RA: 'rightArm',
  LL: 'leftLeg',
  RL: 'rightLeg',
};

/** A quad's legs come from `quadLegAtLocation`; only its body is local. */
const QUAD_BODY_BY_CODE: Readonly<
  Partial<Record<CanonicalMechLocationCode, QuadPipLocation>>
> = {
  HD: 'head',
  CT: 'centerTorso',
};

function quadPipLocation(
  code: CanonicalMechLocationCode,
): QuadPipLocation | null {
  return QUAD_BODY_BY_CODE[code] ?? quadLegAtLocation(code) ?? null;
}

const PIP_SEVERITY: Readonly<Record<PipLocationState, number>> = {
  missing: -1,
  full: 0,
  partial: 1,
  structure: 2,
  destroyed: 3,
};

/**
 * Resolve any canonical snake_case, rear torso, legacy short-code, Quad, or
 * Tripod location string to its front canonical MegaMek location code, or
 * `null` when unrecognized.
 */
export function canonicalMechLocationCode(
  raw: string | undefined,
): CanonicalMechLocationCode | null {
  if (!raw) return null;

  const shortLabel = damageLocationShortLabel(raw);
  if (shortLabel !== null) {
    const frontCode = REAR_TORSO_FRONT_CODE[shortLabel] ?? shortLabel;
    if (CANONICAL_MECH_CODES.has(frontCode)) {
      return frontCode as CanonicalMechLocationCode;
    }
  }

  // Tripod Center Leg (`CL` / `center_leg` / `Center Leg` / `centerLeg`) is
  // owned by `normalizeWeaponMountLocation` (`hullDownRestrictions.ts:117-120`).
  const camelSplit = raw.replace(/([a-z])([A-Z])/g, '$1_$2');
  if (normalizeWeaponMountLocation(camelSplit) === 'center_leg') {
    return 'CL';
  }

  return null;
}

export function isCenterTorsoLocation(raw: string | undefined): boolean {
  return canonicalMechLocationCode(raw) === 'CT';
}

export function normalizeStructureBaseline(
  structureByLocation: Readonly<Record<string, number>> | undefined,
): ReadonlyMap<CanonicalMechLocationCode, number> | undefined {
  if (!structureByLocation) return undefined;

  const normalized = new Map<CanonicalMechLocationCode, number>();
  for (const [rawKey, value] of Object.entries(structureByLocation)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const code = canonicalMechLocationCode(rawKey);
    if (code !== null && !normalized.has(code)) {
      normalized.set(code, value);
    }
  }
  return normalized.size > 0 ? normalized : undefined;
}

/** Every location in one state: `full` for a whole unit, `missing` for an unknown one. */
export function uniformArmorPipState(
  archetype: ChassisArchetype,
  state: 'full' | 'missing',
): ArmorPipState {
  if (archetype === 'quad') {
    const quadLocations: Record<QuadPipLocation, PipLocationState> = {
      head: state,
      centerTorso: state,
      frontLeftLeg: state,
      frontRightLeg: state,
      rearLeftLeg: state,
      rearRightLeg: state,
    };
    return {
      archetype: 'quad',
      locations: quadLocations,
    };
  }

  const bipedLocations: Record<BipedPipLocation, PipLocationState> = {
    head: state,
    centerTorso: state,
    leftTorso: state,
    rightTorso: state,
    leftArm: state,
    rightArm: state,
    leftLeg: state,
    rightLeg: state,
  };
  return {
    archetype,
    locations: bipedLocations,
  };
}

function mergeMonotonicPipState(
  current: PipLocationState,
  target: Exclude<PipLocationState, 'missing'>,
): PipLocationState {
  return PIP_SEVERITY[target] > PIP_SEVERITY[current] ? target : current;
}

function applyPipTargetState(
  prev: ArmorPipState | undefined,
  archetype: ChassisArchetype,
  locationRaw: string,
  target: Exclude<PipLocationState, 'missing'>,
): ArmorPipState | undefined {
  const code = canonicalMechLocationCode(locationRaw);
  if (code === null) return prev;

  const base = prev ?? uniformArmorPipState(archetype, 'full');
  if (base.archetype === 'quad') {
    const key = quadPipLocation(code);
    if (key === null) return prev;
    const current = base.locations[key];
    const next = mergeMonotonicPipState(current, target);
    if (next === current) return prev;
    return {
      archetype: 'quad',
      locations: { ...base.locations, [key]: next },
    };
  }

  const key = BIPED_LOCATION_BY_CODE[code] ?? null;
  if (key === null) return prev;
  const current = base.locations[key];
  const next = mergeMonotonicPipState(current, target);
  if (next === current) return prev;
  return {
    archetype: base.archetype,
    locations: { ...base.locations, [key]: next },
  };
}

export function applyDamageAppliedToPips(
  prev: ArmorPipState | undefined,
  archetype: ChassisArchetype,
  payload: IDamageAppliedPayload,
  initialStructureByCode?: ReadonlyMap<CanonicalMechLocationCode, number>,
): ArmorPipState | undefined {
  const code = canonicalMechLocationCode(payload.location);
  if (code === null) return prev;

  let target: Exclude<PipLocationState, 'missing'> | null = null;
  if (payload.locationDestroyed === true || payload.structureRemaining <= 0) {
    target = 'destroyed';
  } else {
    const initialStructure = initialStructureByCode?.get(code);
    const structureDamaged =
      initialStructure !== undefined &&
      payload.structureRemaining < initialStructure;
    if (
      structureDamaged ||
      (payload.damage > 0 && payload.armorRemaining <= 0)
    ) {
      target = 'structure';
    } else if (payload.damage > 0) {
      target = 'partial';
    }
  }

  if (target === null) return prev;
  return applyPipTargetState(prev, archetype, payload.location, target);
}

export function applyLocationDestroyedToPips(
  prev: ArmorPipState | undefined,
  archetype: ChassisArchetype,
  locationRaw: string,
): ArmorPipState | undefined {
  return applyPipTargetState(prev, archetype, locationRaw, 'destroyed');
}

export function applyComponentDestroyedToPips(
  prev: ArmorPipState | undefined,
  locationCode: string,
  componentType: string,
  locationAlreadyDestroyed: boolean,
  archetype: ChassisArchetype = 'humanoid',
): ArmorPipState | undefined {
  const target: Exclude<PipLocationState, 'missing'> = locationAlreadyDestroyed
    ? 'destroyed'
    : INTERNAL_COMPONENT_TYPES.has(componentType)
      ? 'structure'
      : 'partial';
  return applyPipTargetState(prev, archetype, locationCode, target);
}

/**
 * The dots of a unit that enters the battle damaged, or undefined for one that
 * enters whole, as every unit without a recorded condition does. The engine's
 * own opening state says what is left.
 */
export function carriedDamagePips(
  unit: IGameUnit,
  archetype: ChassisArchetype,
  wholeTorsoLoss: IGameCreatedPayload['wholeTorsoLoss'],
): ArmorPipState | undefined {
  const condition = unit.campaignCondition;
  if (!condition) return undefined;
  const { armor, structure, destroyedLocations } = applyCarriedDamage(
    createInitialUnitState(
      unit,
      { q: 0, r: 0 },
      undefined,
      undefined,
      condition,
    ),
    condition,
    wholeTorsoLoss,
  );
  const fullStructure = normalizeStructureBaseline(unit.structureByLocation);

  let pips: ArmorPipState | undefined;
  for (const [location, full] of Object.entries(unit.armorByLocation ?? {})) {
    const armorRemaining = armor[location] ?? full;
    pips = applyDamageAppliedToPips(
      pips,
      archetype,
      {
        unitId: unit.id,
        location,
        damage: full - armorRemaining,
        armorRemaining,
        // A torso's rear has no structure of its own; its front reports it.
        structureRemaining: structure[location] ?? Infinity,
        locationDestroyed: destroyedLocations.includes(location),
      },
      fullStructure,
    );
  }
  for (const { location, componentType } of condition.criticalHits ?? [])
    pips = applyComponentDestroyedToPips(
      pips,
      location,
      componentType,
      false,
      archetype,
    );
  return pips;
}
