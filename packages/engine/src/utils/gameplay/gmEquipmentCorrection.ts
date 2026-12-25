import type {
  IAmmoExplosionPayload,
  ICriticalHitResolvedPayload,
  IGameEvent,
  IGameSession,
  IGmCorrectionAppliedPayload,
  IPilotHitPayload,
  IPSRTriggeredPayload,
  IShutdownCheckPayload,
  IUnitDestroyedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { toCanonicalJson } from '@/utils/events/hashUtils';

import { isLegActuator } from './criticalHitResolution/actuatorEffects';
import { deriveState } from './gameState';
import { applyEvent } from './gameState/eventDispatch';
import { structureLocationOf, type Correction } from './gmDamageRules';
import { getUnitOperability } from './unitOperability';

type EquipmentCorrection = Correction<'equipment'>;

/** One critical hit a game master may want to take back. */
export interface IOfferedHit {
  /** The sequence of the event that recorded the hit. */
  readonly hitSequence: number;
  readonly unitId: string;
  readonly turn: number;
  readonly location: string;
  readonly componentName: string;
  /** What followed from the hit, so that it stays; absent when it can go. */
  readonly refusal?: string;
}

const equipmentCorrection = ({
  type,
  payload,
}: IGameEvent): EquipmentCorrection | undefined => {
  if (type !== GameEventType.GmCorrectionApplied) return undefined;
  const correction = payload as IGmCorrectionAppliedPayload;
  return correction.family === 'equipment' ? correction : undefined;
};

/**
 * The critical hits of this log that a game master took back, by the sequence
 * of their events. Whatever reads damage out of a log asks here.
 */
export function hitsTakenBack(
  events: readonly IGameEvent[],
): ReadonlySet<number> {
  return new Set(
    events.flatMap((event) => equipmentCorrection(event)?.hitSequence ?? []),
  );
}

/** What the battle did because of this hit, or undefined. */
function whatFollowed(
  { events, currentState }: IGameSession,
  hitSequence: number,
  hit: ICriticalHitResolvedPayload,
): string | undefined {
  const { unitId, componentType, location, slotIndex, ammoBinId } = hit;
  const since = <Payload>(
    type: GameEventType,
    counts: (payload: Payload) => boolean = () => true,
  ): boolean =>
    events.some(
      (event) =>
        event.sequence > hitSequence &&
        event.type === type &&
        (event.payload as { readonly unitId: string }).unitId === unitId &&
        counts(event.payload as Payload),
    );
  const woundedBy = (...sources: readonly IPilotHitPayload['source'][]) =>
    since<IPilotHitPayload>(GameEventType.PilotHit, ({ source }) =>
      sources.includes(source),
    );

  if ((hit.explosionDamage ?? 0) > 0) return 'This exploded.';
  if (componentType === 'cockpit')
    return 'A cockpit hit kills whoever sits there.';
  if (componentType === 'ammo')
    return since<IAmmoExplosionPayload>(
      GameEventType.AmmoExplosion,
      ({ binId }) => !binId || !ammoBinId || binId === ammoBinId,
    )
      ? 'This ammunition exploded.'
      : undefined;
  if (componentType === 'engine' || componentType === 'heat_sink') {
    if (
      componentType === 'engine' &&
      since<IUnitDestroyedPayload>(
        GameEventType.UnitDestroyed,
        ({ cause }) => cause === 'engine_destroyed',
      )
    )
      return 'The unit was lost with its engine.';
    if (
      since<IShutdownCheckPayload>(
        GameEventType.ShutdownCheck,
        ({ shutdownOccurred }) => shutdownOccurred,
      )
    )
      return 'The unit has shut down from heat since this hit.';
    if (
      since<IAmmoExplosionPayload>(
        GameEventType.AmmoExplosion,
        ({ source }) => source === 'HeatInduced',
      )
    )
      return 'Ammunition has exploded from heat since this hit.';
    return woundedBy('heat')
      ? 'Heat has wounded the pilot since this hit.'
      : undefined;
  }
  if (componentType === 'life_support')
    return woundedBy('heat', 'suffocation')
      ? 'The pilot has been wounded for want of life support since this hit.'
      : undefined;
  const steadies =
    componentType === 'gyro' ||
    isLegActuator(
      currentState.units[unitId]?.criticalSlotManifest?.[location]?.find(
        (slot) => slot.slotIndex === slotIndex,
      )?.actuatorType,
    );
  if (steadies && since(GameEventType.UnitFell))
    return 'The unit has fallen since this hit.';
  return undefined;
}

/** The rolls of later gyro hits count this one too. */
function awaitsGyroRoll(
  { currentState, events }: IGameSession,
  hitSequence: number,
  { unitId, componentType }: ICriticalHitResolvedPayload,
  taken: ReadonlySet<number>,
): boolean {
  return (
    componentType === 'gyro' &&
    (currentState.units[unitId]?.pendingPSRs ?? []).some(
      ({ triggerSource }) => triggerSource === 'gyro_critical',
    ) &&
    events.some(({ type, sequence, payload }) => {
      if (type !== GameEventType.CriticalHitResolved) return false;
      const later = payload as ICriticalHitResolvedPayload;
      return (
        sequence > hitSequence &&
        later.unitId === unitId &&
        later.componentType === 'gyro' &&
        !taken.has(sequence)
      );
    })
  );
}

/** Ends the refusal of a hit that only going back in the battle can undo. */
export const NOT_UNDONE = 'A correction does not undo that.';

/**
 * Why this hit stays although it is of a kind that can be taken back, or
 * undefined.
 */
function followedRefusal(
  session: IGameSession,
  hitSequence: number,
  hit: ICriticalHitResolvedPayload,
  taken: ReadonlySet<number>,
): string | undefined {
  const followed = whatFollowed(session, hitSequence, hit);
  if (followed) return `${followed} ${NOT_UNDONE}`;
  return awaitsGyroRoll(session, hitSequence, hit, taken)
    ? 'A later gyro hit still waits for its piloting roll. Take that one back first.'
    : undefined;
}

/** Whether a hit on this kind of unit is ever taken back. */
const takesHitsBack = (
  unit: IUnitGameState | undefined,
): unit is IUnitGameState =>
  unit !== undefined &&
  (!unit.combatState || unit.combatState.kind === 'vehicle');

/** Why what this hit did to the unit cannot be taken back, or undefined. */
function hitRefusal(
  unit: IUnitGameState | undefined,
  hit: ICriticalHitResolvedPayload,
): string | undefined {
  if (!takesHitsBack(unit))
    return 'Critical hits can be taken back only on BattleMechs and vehicles.';
  if (!getUnitOperability(unit).onField)
    return 'This unit has left the battle.';
  if (unit.combatState) {
    if (hit.effect !== 'weapon_destroyed')
      return 'On a vehicle, only a destroyed gun can be restored.';
    if (!hit.weaponId)
      return 'This battle did not record which gun was destroyed, so it cannot be restored.';
  }
  return hit.destroyed
    ? undefined
    : 'This hit destroyed nothing, so there is nothing to restore.';
}

const NO_SUCH_HIT = 'Choose the critical hit to take back.';
const LOST =
  'Its location was destroyed as well, so this hit cannot be taken back.';

/**
 * The hits whose location was gone when they landed or was lost later, even
 * if a correction gave the location back since.
 */
function hitsInLostLocations(
  session: IGameSession,
  hits: ReadonlyMap<number, ICriticalHitResolvedPayload>,
): ReadonlySet<number> {
  const lost = new Set<number>();
  if (hits.size === 0) return lost;
  let state = deriveState(session.id, []);
  for (const event of session.events) {
    state = applyEvent(state, event);
    for (const [sequence, { unitId, location }] of hits) {
      if (sequence > event.sequence || lost.has(sequence)) continue;
      const gone = state.units[unitId]?.destroyedLocations ?? [];
      if (
        gone.some(
          (place) =>
            structureLocationOf(place) === structureLocationOf(location),
        )
      )
        lost.add(sequence);
    }
  }
  return lost;
}

/**
 * The critical hits a game master can take back, and those that stay only
 * because something followed from them, in recorded order.
 */
export function offeredHits(session: IGameSession): readonly IOfferedHit[] {
  const { units } = session.currentState;
  const taken = hitsTakenBack(session.events);
  const hits = new Map(
    session.events.flatMap(({ type, sequence, turn, payload }) => {
      if (type !== GameEventType.CriticalHitResolved || taken.has(sequence))
        return [];
      const hit = payload as ICriticalHitResolvedPayload;
      const unit = units[hit.unitId];
      const refusal =
        takesHitsBack(unit) && followedRefusal(session, sequence, hit, taken);
      return !refusal && hitRefusal(unit, hit)
        ? []
        : [[sequence, { ...hit, turn, ...(refusal && { refusal }) }] as const];
    }),
  );
  const lost = hitsInLostLocations(session, hits);
  return [...hits].flatMap(([hitSequence, hit]) => {
    const { unitId, turn, location, componentName, refusal } = hit;
    return lost.has(hitSequence) && !refusal
      ? []
      : [
          {
            hitSequence,
            unitId,
            turn,
            location,
            componentName,
            ...(refusal && { refusal }),
          },
        ];
  });
}

/** What a critical hit writes on a unit, and how it reads with no hit. */
const UNHURT = {
  componentDamage: {
    engineHits: 0,
    gyroHits: 0,
    sensorHits: 0,
    lifeSupport: 0,
    actuators: {},
    actuatorsByLocation: {},
    weaponsDestroyed: [],
    heatSinksDestroyed: 0,
    jumpJetsDestroyed: 0,
    superCooledMyomerHits: 0,
    emergencyCoolantSystemDamaged: false,
    playtestAutocannonFirstCrits: [],
    breachedLocations: [],
    vehicleCriticalsByLocation: {},
  },
  gear: {
    destroyedEquipment: [],
    destroyedArtemisFcs: [],
    leftArmHasClaw: false,
    rightArmHasClaw: false,
    leftArmHasTalons: false,
    rightArmHasTalons: false,
    leftLegHasTalons: false,
    rightLegHasTalons: false,
    targetingComputerEquipment: false,
    partialWingJumpBonus: 0,
    ppcCapacitors: {},
  },
} satisfies {
  readonly componentDamage: Required<EquipmentCorrection['componentDamage']>;
  readonly gear: Required<EquipmentCorrection['gear']>;
};

/** The values of `then` that differ from `now`, for the names of `unhurt`. */
function changedValues<Values extends object>(
  unhurt: Required<Values>,
  now: Values | undefined,
  then: Values | undefined,
): Partial<Values> {
  const changed: Partial<Values> = {};
  for (const name of Object.keys(unhurt) as (keyof Values)[]) {
    const value = then?.[name] ?? unhurt[name];
    if (toCanonicalJson(now?.[name] ?? unhurt[name]) !== toCanonicalJson(value))
      changed[name] = value;
  }
  return changed;
}

/** The slots destroyed on `now` that work on `then`. */
function slotsBack(
  now: IUnitGameState,
  then: IUnitGameState,
): EquipmentCorrection['slots'] {
  return Object.entries(now.criticalSlotManifest ?? {}).flatMap(
    ([location, slots]) => {
      const working = new Set(
        then.criticalSlotManifest?.[location]
          ?.filter((slot) => !slot.destroyed)
          .map((slot) => slot.slotIndex),
      );
      return slots
        .filter((slot) => slot.destroyed && working.has(slot.slotIndex))
        .map(({ slotIndex }) => ({ location, slotIndex }));
    },
  );
}

/**
 * The piloting roll a gyro or leg hit asked for: the engine records it before
 * any other hit.
 */
function rollAskedFor(
  events: readonly IGameEvent[],
  hitSequence: number,
): IGameEvent | undefined {
  const next = events.find(
    ({ sequence, type }) =>
      sequence > hitSequence && type !== GameEventType.ComponentDestroyed,
  );
  if (next?.type !== GameEventType.PSRTriggered) return undefined;
  const { triggerSource } = next.payload as IPSRTriggeredPayload;
  return triggerSource === 'gyro_critical' ||
    triggerSource === 'actuator_critical'
    ? next
    : undefined;
}

/** The place of the roll that waits on `now` and not on `then`. */
function rollDropped(now: IUnitGameState, then: IUnitGameState) {
  const waiting = now.pendingPSRs ?? [];
  const left = then.pendingPSRs ?? [];
  if (waiting.length === left.length) return {};
  const at = waiting.findIndex(
    (roll, index) =>
      toCanonicalJson(roll) !== toCanonicalJson(left[index] ?? null),
  );
  return { droppedRoll: at };
}

/**
 * The correction that takes one critical hit back: the unit is worked out
 * again from the log without the hit, and what differs is set. A piloting roll
 * the hit asked for and nobody made yet is dropped. Heat, wounds, spent rounds
 * and spent Edge stay as they are.
 */
export function gmEquipmentCorrection(
  session: IGameSession,
  hitSequence: number,
): { readonly correction: EquipmentCorrection } | { readonly refusal: string } {
  const event = session.events.find(
    ({ type, sequence }) =>
      sequence === hitSequence && type === GameEventType.CriticalHitResolved,
  );
  if (!event) return { refusal: NO_SUCH_HIT };
  const taken = hitsTakenBack(session.events);
  if (taken.has(hitSequence))
    return { refusal: 'This hit has already been taken back.' };
  const hit = event.payload as ICriticalHitResolvedPayload;
  const now = session.currentState.units[hit.unitId];
  const refusal =
    (takesHitsBack(now) && followedRefusal(session, hitSequence, hit, taken)) ||
    hitRefusal(now, hit);
  if (refusal) return { refusal };
  if (hitsInLostLocations(session, new Map([[hitSequence, hit]])).size > 0)
    return { refusal: LOST };
  const gone = new Set(
    [...taken, hitSequence].flatMap((sequence) => [
      sequence,
      rollAskedFor(session.events, sequence)?.sequence ?? sequence,
    ]),
  );
  // Earlier corrections of this kind held values that counted this hit.
  const then = deriveState(
    session.id,
    session.events.filter(
      (kept) => !gone.has(kept.sequence) && !equipmentCorrection(kept),
    ),
  ).units[hit.unitId];
  if (!now || !then) return { refusal: NO_SUCH_HIT };
  return {
    correction: {
      family: 'equipment',
      unitId: hit.unitId,
      hitSequence,
      location: hit.location,
      componentName: hit.componentName,
      componentDamage: changedValues<EquipmentCorrection['componentDamage']>(
        UNHURT.componentDamage,
        now.componentDamage,
        then.componentDamage,
      ),
      gear: changedValues<EquipmentCorrection['gear']>(UNHURT.gear, now, then),
      slots: slotsBack(now, then),
      ...rollDropped(now, then),
    },
  };
}

/**
 * Why this correction of a critical hit cannot be applied, or undefined. Its
 * values must be exactly the ones the battle works out for the same hit.
 */
export function gmEquipmentRefusal(
  session: IGameSession,
  correction: EquipmentCorrection,
): string | undefined {
  const worked = gmEquipmentCorrection(session, correction.hitSequence);
  if ('refusal' in worked) return worked.refusal;
  return toCanonicalJson(worked.correction) === toCanonicalJson(correction)
    ? undefined
    : 'The battle has moved on since this correction was made. Choose the hit again.';
}
