import type {
  ArmorPipState,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  ILocationDestroyedPayload,
  IUnitDestroyedPayload,
} from '@/types/gameplay';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { getLocationAbbreviation } from '@/types/construction/mechConfigHelpers';
import { GameEventType } from '@/types/gameplay';

import type { EffectPoint } from './primitives';

const EFFECT_LOCATION_ORDER = [
  'head',
  'leftArm',
  'rightArm',
  'leftTorso',
  'rightTorso',
  'centerTorso',
  'leftLeg',
  'rightLeg',
  'frontLeftLeg',
  'frontRightLeg',
  'rearLeftLeg',
  'rearRightLeg',
] as const;

export type EffectLocation = (typeof EFFECT_LOCATION_ORDER)[number];
export type SmokeLocation = EffectLocation | 'wreck';

type TypedGameEvent<TType extends GameEventType, TPayload> = IGameEvent & {
  readonly type: TType;
  readonly payload: TPayload;
};

export type DamageAppliedEvent = TypedGameEvent<
  GameEventType.DamageApplied,
  IDamageAppliedPayload
>;

export type LocationDestroyedEvent = TypedGameEvent<
  GameEventType.LocationDestroyed,
  ILocationDestroyedPayload
>;

export type CriticalHitResolvedEvent = TypedGameEvent<
  GameEventType.CriticalHitResolved,
  ICriticalHitResolvedPayload
>;

export type UnitDestroyedEvent = TypedGameEvent<
  GameEventType.UnitDestroyed,
  IUnitDestroyedPayload
>;

const LOCATION_ALIASES: Readonly<Record<string, EffectLocation>> = {
  h: 'head',
  hd: 'head',
  head: 'head',

  c: 'centerTorso',
  ct: 'centerTorso',
  ctr: 'centerTorso',
  center: 'centerTorso',
  centre: 'centerTorso',
  centertorso: 'centerTorso',
  centretorso: 'centerTorso',
  centertorsorear: 'centerTorso',
  centretorsorear: 'centerTorso',

  ltorso: 'leftTorso',
  lt: 'leftTorso',
  ltr: 'leftTorso',
  lefttorso: 'leftTorso',
  lefttorsorear: 'leftTorso',

  rtorso: 'rightTorso',
  rt: 'rightTorso',
  rtr: 'rightTorso',
  righttorso: 'rightTorso',
  righttorsorear: 'rightTorso',

  la: 'leftArm',
  larm: 'leftArm',
  leftarm: 'leftArm',

  ra: 'rightArm',
  rarm: 'rightArm',
  rightarm: 'rightArm',

  ll: 'leftLeg',
  lleg: 'leftLeg',
  leftleg: 'leftLeg',

  rl: 'rightLeg',
  rleg: 'rightLeg',
  rightleg: 'rightLeg',

  fll: 'frontLeftLeg',
  frontleftleg: 'frontLeftLeg',
  flleg: 'frontLeftLeg',

  frl: 'frontRightLeg',
  frontrightleg: 'frontRightLeg',
  frleg: 'frontRightLeg',

  rll: 'rearLeftLeg',
  rearleftleg: 'rearLeftLeg',
  rlleg: 'rearLeftLeg',

  rrl: 'rearRightLeg',
  rearrightleg: 'rearRightLeg',
  rrleg: 'rearRightLeg',
};

const LOCATION_LABELS = {
  head: MechLocation.HEAD,
  centerTorso: MechLocation.CENTER_TORSO,
  leftTorso: MechLocation.LEFT_TORSO,
  rightTorso: MechLocation.RIGHT_TORSO,
  leftArm: MechLocation.LEFT_ARM,
  rightArm: MechLocation.RIGHT_ARM,
  leftLeg: MechLocation.LEFT_LEG,
  rightLeg: MechLocation.RIGHT_LEG,
  frontLeftLeg: MechLocation.FRONT_LEFT_LEG,
  frontRightLeg: MechLocation.FRONT_RIGHT_LEG,
  rearLeftLeg: MechLocation.REAR_LEFT_LEG,
  rearRightLeg: MechLocation.REAR_RIGHT_LEG,
  wreck: 'Wreck',
} as const satisfies Record<SmokeLocation, string>;

const LOCATION_ANCHORS: Readonly<Record<SmokeLocation, EffectPoint>> = {
  head: { x: 0, y: -48 },
  leftArm: { x: -44, y: -24 },
  rightArm: { x: 44, y: -24 },
  leftTorso: { x: -34, y: -4 },
  rightTorso: { x: 34, y: -4 },
  centerTorso: { x: 0, y: 16 },
  leftLeg: { x: -24, y: 34 },
  rightLeg: { x: 24, y: 34 },
  frontLeftLeg: { x: -34, y: -18 },
  frontRightLeg: { x: 34, y: -18 },
  rearLeftLeg: { x: -30, y: 28 },
  rearRightLeg: { x: 30, y: 28 },
  wreck: { x: 0, y: -10 },
};

const LOCATION_ORDER_INDEX: Readonly<Record<EffectLocation, number>> =
  EFFECT_LOCATION_ORDER.reduce(
    (acc, location, index) => ({ ...acc, [location]: index }),
    {} as Record<EffectLocation, number>,
  );

export function isDamageAppliedEvent(
  event: IGameEvent,
): event is DamageAppliedEvent {
  return event.type === GameEventType.DamageApplied;
}

export function isLocationDestroyedEvent(
  event: IGameEvent,
): event is LocationDestroyedEvent {
  return event.type === GameEventType.LocationDestroyed;
}

function isCriticalHitResolvedEvent(
  event: IGameEvent,
): event is CriticalHitResolvedEvent {
  return event.type === GameEventType.CriticalHitResolved;
}

export function isUnitDestroyedEvent(
  event: IGameEvent,
): event is UnitDestroyedEvent {
  return event.type === GameEventType.UnitDestroyed;
}

export function isEngineCriticalEvent(
  event: IGameEvent,
): event is CriticalHitResolvedEvent {
  if (!isCriticalHitResolvedEvent(event)) return false;

  const componentType = event.payload.componentType.trim().toLowerCase();
  const componentName = event.payload.componentName.trim().toLowerCase();

  return componentType.includes('engine') || componentName.includes('engine');
}

export function normalizeDamageLocation(
  location: string | undefined,
): EffectLocation {
  const key = toLocationKey(location);
  return LOCATION_ALIASES[key] ?? 'centerTorso';
}

export function effectAnchorForLocation(location: SmokeLocation): EffectPoint {
  return LOCATION_ANCHORS[location];
}

export function effectLocationLabel(location: SmokeLocation): string {
  return LOCATION_LABELS[location];
}

const REAR_TORSO_CODES: ReadonlySet<string> = new Set(['ctr', 'ltr', 'rtr']);

/**
 * Record-sheet code for a damage location (`CT`, `LTR`, ...), or null when
 * the location is not a mech location, so a vehicle or aero hit is never
 * mislabelled (unlike `normalizeDamageLocation`, which falls back to CT).
 */
export function damageLocationShortLabel(
  location: string | undefined,
): string | null {
  const key = toLocationKey(location);
  // A tripod has a center leg on the sheet, but no separate effect anchor.
  if (key === 'centerleg' || key === 'cl') {
    return getLocationAbbreviation(MechLocation.CENTER_LEG);
  }
  const known = LOCATION_ALIASES[key];
  if (!known) return null;
  const isRear = key.endsWith('rear') || REAR_TORSO_CODES.has(key);
  return `${getLocationAbbreviation(LOCATION_LABELS[known])}${isRear ? 'R' : ''}`;
}

function compareEffectLocations(
  left: EffectLocation,
  right: EffectLocation,
): number {
  return LOCATION_ORDER_INDEX[left] - LOCATION_ORDER_INDEX[right];
}

export function damageFlashLocations(
  payload: IDamageAppliedPayload,
): readonly EffectLocation[] {
  const sourceLocation =
    readStringField(payload, 'fromLocation') ??
    readStringField(payload, 'sourceLocation') ??
    readStringField(payload, 'transferredFromLocation') ??
    readStringField(payload, 'originalLocation');
  const targetLocation =
    readStringField(payload, 'toLocation') ??
    readStringField(payload, 'transferredToLocation') ??
    payload.location;

  const locations: EffectLocation[] = [];
  if (sourceLocation) {
    locations.push(normalizeDamageLocation(sourceLocation));
  }
  locations.push(normalizeDamageLocation(targetLocation));

  return uniqueEffectLocations(locations);
}

export function destroyedLocationsFromEvent(
  payload: ILocationDestroyedPayload,
): readonly EffectLocation[] {
  const locations = [normalizeDamageLocation(payload.location)];
  if (payload.cascadedTo) {
    locations.push(normalizeDamageLocation(payload.cascadedTo));
  }
  return uniqueEffectLocations(locations);
}

export function destroyedLocationsFromArmorState(
  state: ArmorPipState | undefined,
): readonly EffectLocation[] {
  if (!state) return [];

  // Every biped and quad pip location is also an effect location.
  const entries = Object.entries(state.locations) as readonly [
    EffectLocation,
    string,
  ][];
  return uniqueEffectLocations(
    entries
      .filter(([, value]) => value === 'destroyed')
      .map(([location]) => location),
  );
}

export function uniqueEffectLocations(
  locations: readonly EffectLocation[],
): readonly EffectLocation[] {
  return Array.from(new Set(locations)).sort(compareEffectLocations);
}

export function toDomToken(value: string): string {
  const token = value.trim().replace(/[^A-Za-z0-9_-]+/g, '-');
  return token.length > 0 ? token : 'effect';
}

function toLocationKey(location: string | undefined): string {
  return (location ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function readStringField<TField extends string>(
  payload: IDamageAppliedPayload,
  field: TField,
): string | undefined {
  const value = (
    payload as IDamageAppliedPayload & Partial<Record<TField, unknown>>
  )[field];
  return typeof value === 'string' ? value : undefined;
}
