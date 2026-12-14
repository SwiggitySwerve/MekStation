/**
 * Fog-of-war projection of `DamageApplied` and `UnitDestroyed` for one
 * viewer: credit ids and hidden target state. `fogOfWar.ts` owns the
 * visibility model and passes `isKnown(unitId)` (owned or visible).
 *
 * @spec openspec/specs/fog-of-war/spec.md (Event Redaction Rules)
 * @spec openspec/specs/fog-of-war/spec.md (Combat-State Redaction for Hidden Units)
 */

import type {
  GameEventPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IUnitDestroyedPayload,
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
  const record = event.payload as unknown as Readonly<Record<string, unknown>>;
  const picked: Record<string, unknown> = {};
  for (const field of HIDDEN_TARGET_SHOT_FIELDS) {
    if (record[field] !== undefined) picked[field] = record[field];
  }
  return Object.keys(picked).length === Object.keys(record).length
    ? event
    : { ...event, payload: picked as unknown as GameEventPayload };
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
    { ...event, payload: payload as unknown as GameEventPayload },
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
