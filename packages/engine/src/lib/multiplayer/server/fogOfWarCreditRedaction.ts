/**
 * Fog-of-war projection, for one viewer, of events that can name a unit the
 * viewer does not know: credit ids, hidden shooters and hidden target state.
 * `fogOfWar.ts` owns the visibility model and passes `isKnown(unitId)` (owned
 * or visible).
 */

import {
  GameEventType,
  type GameEventPayload,
  type IAMSInterceptionPayload,
  type IDamageAppliedPayload,
  type IEquipmentSwitchedPayload,
  type IGameEvent,
  type IPhaseChangedPayload,
  type IRedactedAMSInterceptionPayload,
  type IUnitDestroyedPayload,
} from '@/types/gameplay';

export type UnitKnownToViewer = (unitId: string) => boolean;

/**
 * A known target keeps its full payload minus a hidden shooter. A hidden
 * target reaches a viewer who knows the shooter as the shot only, never
 * its family state. Otherwise nothing is delivered.
 */
export function filterDamageAppliedForViewer(
  event: IGameEvent,
  isKnown: UnitKnownToViewer,
): IGameEvent | null {
  const { unitId, sourceUnitId } = event.payload as IDamageAppliedPayload;
  const sourceKnown = sourceUnitId !== undefined && isKnown(sourceUnitId);

  if (isKnown(unitId)) {
    return redactHiddenCredit(event, sourceUnitId, sourceKnown, [
      'sourceUnitId',
      'attackId',
    ]);
  }

  return sourceKnown ? toHiddenTargetShot(event) : null;
}

/**
 * Judged by the destroyed unit, never by `actorId`: runner physical-attack
 * destructions name the killer as actor. A known wreck loses only a hidden
 * killer; a hidden wreck is id-only.
 */
export function filterUnitDestroyedForViewer(
  event: IGameEvent,
  isKnown: UnitKnownToViewer,
): IGameEvent {
  const { unitId, killerUnitId } = event.payload as IUnitDestroyedPayload;
  const destroyedId = unitId ?? event.actorId;

  if (!destroyedId) {
    return event;
  }

  if (isKnown(destroyedId)) {
    return redactHiddenCredit(
      event,
      killerUnitId,
      killerUnitId !== undefined && isKnown(killerUnitId),
      ['killerUnitId'],
    );
  }

  return {
    ...withoutForeignActor(event, (actorId) => actorId === destroyedId),
    payload: { unitId: destroyedId },
  };
}

/**
 * For an event the viewer receives because they know its actor. If its
 * `attackerId` is hidden, a missile-defence event keeps the defender's own
 * part, and any other event is withheld. The others are `MimeticBonus` and
 * `StealthBonus`, which nothing in the app creates yet.
 */
export function withoutHiddenShooter(
  event: IGameEvent,
  isKnown: UnitKnownToViewer,
): IGameEvent | null {
  const { attackerId } = event.payload as { readonly attackerId?: string };
  if (attackerId === undefined || isKnown(attackerId)) return event;
  if (event.type !== GameEventType.AMSInterception) return null;
  return {
    ...event,
    payload: redactAMSInterceptionPayload(
      event.payload as IAMSInterceptionPayload,
    ),
  };
}

/** A critical hit names the unit that caused it; a hidden one is left out. */
export function withoutHiddenSource(
  event: IGameEvent,
  isKnown: UnitKnownToViewer,
): IGameEvent {
  const { sourceUnitId } = event.payload as { readonly sourceUnitId?: string };
  return redactHiddenCredit(
    event,
    sourceUnitId,
    sourceUnitId !== undefined && isKnown(sourceUnitId),
    ['sourceUnitId'],
  );
}

/**
 * An indirect-fire event names the unit that spotted. A hidden one is left
 * out; the rest of the event, and the stored copy, are unchanged.
 */
export function withoutHiddenSpotter(
  event: IGameEvent,
  isKnown: UnitKnownToViewer,
): IGameEvent {
  const { spotterId } = event.payload as { readonly spotterId?: string | null };
  return redactHiddenCredit(
    event,
    spotterId ?? undefined,
    Boolean(spotterId && isKnown(spotterId)),
    ['spotterId'],
  );
}

/** Leaves hidden vehicles out of the list of those that shed iNarc pods. */
export function withoutHiddenSweptUnits(
  event: IGameEvent,
  isKnown: UnitKnownToViewer,
): IGameEvent {
  const { sweptINarcPods, ...rest } = event.payload as IPhaseChangedPayload;
  if (!sweptINarcPods || sweptINarcPods.every(isKnown)) return event;
  const known = sweptINarcPods.filter(isKnown);
  return {
    ...event,
    payload: known.length ? { ...rest, sweptINarcPods: known } : rest,
  };
}

/** Leaves hidden units out of the list of those a searchlight lit. */
export function withoutHiddenLitUnits(
  event: IGameEvent,
  isKnown: UnitKnownToViewer,
): IGameEvent {
  if (event.type !== GameEventType.EquipmentSwitched) return event;
  const { litUnitIds, ...rest } = event.payload as IEquipmentSwitchedPayload;
  if (!litUnitIds || litUnitIds.every(isKnown)) return event;
  const known = litUnitIds.filter(isKnown);
  return {
    ...event,
    payload: known.length ? { ...rest, litUnitIds: known } : rest,
  };
}

/** Missile counts and cluster numbers are left out: they identify the launcher. */
function redactAMSInterceptionPayload(
  payload: IAMSInterceptionPayload,
): IRedactedAMSInterceptionPayload {
  return {
    defenderId: payload.defenderId,
    targetId: payload.targetId,
    amsWeaponId: payload.amsWeaponId,
    projectilesIntercepted: payload.projectilesIntercepted,
    ammoConsumed: payload.ammoConsumed,
    roll: payload.roll,
    ...(payload.ammoBinId !== undefined
      ? { ammoBinId: payload.ammoBinId }
      : {}),
    ...(payload.ammoRemaining !== undefined
      ? { ammoRemaining: payload.ammoRemaining }
      : {}),
  };
}

/** Fields a viewer who sees only the shooter may learn about a hidden target. */
const HIDDEN_TARGET_SHOT_FIELDS = [
  'unitId',
  'location',
  'damage',
  'armorRemaining',
  'structureRemaining',
  'locationDestroyed',
  'criticals',
  'sourceUnitId',
  'attackId',
] as const satisfies readonly (keyof IDamageAppliedPayload)[];

/**
 * Keep only the shared hit fields of a hidden target's `DamageApplied`.
 * Any family state (`aerospaceState`, `aerospaceEvents`, future keys) is
 * dropped by allow-list. Returns the original event when nothing is dropped.
 */
function toHiddenTargetShot(event: IGameEvent): IGameEvent {
  const record = event.payload as Readonly<Record<string, unknown>>;
  const picked: Record<string, unknown> = {};
  for (const field of HIDDEN_TARGET_SHOT_FIELDS) {
    if (record[field] !== undefined) picked[field] = record[field];
  }
  return Object.keys(picked).length === Object.keys(record).length
    ? event
    : { ...event, payload: picked as GameEventPayload };
}

/**
 * Strip a hidden credited unit's id fields, and an `actorId` naming it.
 * Callers pass `creditedUnitKnown` from their own visibility check.
 */
function redactHiddenCredit(
  event: IGameEvent,
  creditedUnitId: string | undefined,
  creditedUnitKnown: boolean,
  fields: readonly string[],
): IGameEvent {
  if (!creditedUnitId || creditedUnitKnown) {
    return event;
  }

  const payload: Record<string, unknown> = { ...event.payload };
  for (const field of fields) delete payload[field];
  return withoutForeignActor(
    { ...event, payload: payload as GameEventPayload },
    (actorId) => actorId !== creditedUnitId,
  );
}

/** The envelope side is derived from the actor, so redact the pair together. */
export function withoutEventActor(event: IGameEvent): IGameEvent {
  const { actorId: _actor, side: _side, ...withoutActor } = event;
  return withoutActor;
}

function withoutForeignActor(
  event: IGameEvent,
  keep: (actorId: string) => boolean,
): IGameEvent {
  if (event.actorId === undefined || keep(event.actorId)) {
    return event;
  }
  return withoutEventActor(event);
}
