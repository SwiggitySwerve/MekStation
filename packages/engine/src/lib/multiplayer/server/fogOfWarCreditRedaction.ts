/**
 * Fog-of-war projection, for one viewer, of events that can name or count a
 * unit the viewer does not know: credit ids, hidden shooters and spotters,
 * hidden target state, hidden wrecks and unit lists.
 * `fogOfWar.ts` owns the visibility model and passes `isKnown(unitId)` (owned
 * or visible).
 */

import {
  GameEventType,
  type GameEventPayload,
  type IAMSInterceptionPayload,
  type IAttackResolvedPayload,
  type IAttacksRevealedPayload,
  type IDamageAppliedPayload,
  type IEquipmentSwitchedPayload,
  type IGameEvent,
  type IPhaseChangedPayload,
  type IRedactedAMSInterceptionPayload,
  type IRedactedAttackResolvedPayload,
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
 * killer; of a hidden wreck the viewer is told nothing.
 */
export function filterUnitDestroyedForViewer(
  event: IGameEvent,
  isKnown: UnitKnownToViewer,
): IGameEvent | null {
  const { unitId, killerUnitId } = event.payload as IUnitDestroyedPayload;
  const destroyedId = unitId ?? event.actorId;

  if (!destroyedId) {
    return event;
  }

  if (!isKnown(destroyedId)) return null;

  return redactHiddenCredit(
    event,
    killerUnitId,
    killerUnitId !== undefined && isKnown(killerUnitId),
    ['killerUnitId'],
  );
}

/**
 * The reveal of locked attacks lists the units that were free to fire and
 * counts all declared attacks. The count is not split by attacker, so when the
 * list holds a hidden unit the count may tell of its attacks: the event is
 * then left out. A count of zero tells of none, so only the list is cut.
 */
export function filterAttacksRevealedForViewer(
  event: IGameEvent,
  isKnown: UnitKnownToViewer,
): IGameEvent | null {
  const payload = event.payload as IAttacksRevealedPayload;
  const unitIds = payload.unitIds.filter(isKnown);
  if (unitIds.length === payload.unitIds.length) return event;
  if (payload.attackCount > 0) return null;
  return { ...event, payload: { ...payload, unitIds } };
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
 * out; the rest of the event, and the stored copy, are unchanged. The loss of
 * a spotter is news of that unit's destruction, so for a hidden spotter the
 * whole event is withheld.
 */
export function withoutHiddenSpotter(
  event: IGameEvent,
  isKnown: UnitKnownToViewer,
): IGameEvent | null {
  const { spotterId } = event.payload as { readonly spotterId?: string | null };
  if (
    event.type === GameEventType.IndirectFireSpotterLost &&
    spotterId &&
    !isKnown(spotterId)
  ) {
    return null;
  }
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

/**
 * What a viewer who does not know the shooter may learn. The number the shot
 * needed is left out because it follows from the shooter's range, movement
 * and gunnery.
 */
export function redactAttackResolvedPayload(
  payload: IAttackResolvedPayload,
): IRedactedAttackResolvedPayload {
  return {
    targetId: payload.targetId,
    roll: payload.roll,
    hit: payload.hit,
    ...(payload.location !== undefined ? { location: payload.location } : {}),
    ...(payload.damage !== undefined ? { damage: payload.damage } : {}),
    ...(payload.targetHeat !== undefined
      ? { targetHeat: payload.targetHeat }
      : {}),
    ...(payload.hitGroups !== undefined
      ? { hitGroups: payload.hitGroups }
      : {}),
    ...(payload.rolls !== undefined ? { rolls: payload.rolls } : {}),
  };
}
