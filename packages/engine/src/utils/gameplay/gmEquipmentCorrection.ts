import type {
  ICriticalHitResolvedPayload,
  IGameEvent,
  IGameSession,
  IGmCorrectionAppliedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { toCanonicalJson } from '@/utils/events/hashUtils';

import { deriveState } from './gameState';
import { applyEvent } from './gameState/eventDispatch';
import { structureLocationOf, type Correction } from './gmDamageRules';
import { getUnitOperability } from './unitOperability';

type EquipmentCorrection = Correction<'equipment'>;

/** One critical hit whose piece can work again. */
export interface IRestorableHit {
  /** The sequence of the event that recorded the hit. */
  readonly hitSequence: number;
  readonly unitId: string;
  readonly turn: number;
  readonly location: string;
  readonly componentName: string;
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

const RESTORABLE: ReadonlySet<string> = new Set([
  'weapon',
  'equipment',
  'heat_sink',
  'jump_jet',
]);

/** Why what this hit did to the unit cannot be taken back, or undefined. */
function hitRefusal(
  unit: IUnitGameState | undefined,
  hit: ICriticalHitResolvedPayload,
): string | undefined {
  const kind = unit?.combatState?.kind;
  if (!unit || (kind && kind !== 'vehicle'))
    return 'Equipment can be restored only on BattleMechs and vehicles.';
  if (!getUnitOperability(unit).onField)
    return 'This unit has left the battle.';
  if ((hit.explosionDamage ?? 0) > 0)
    return 'This exploded, so it cannot be restored.';
  if (kind) {
    if (hit.effect !== 'weapon_destroyed')
      return 'On a vehicle, only a destroyed gun can be restored.';
    if (!hit.weaponId)
      return 'This battle did not record which gun was destroyed, so it cannot be restored.';
  }
  if (!RESTORABLE.has(hit.componentType))
    return 'Only weapons, equipment, heat sinks and jump jets can be restored.';
  return hit.destroyed
    ? undefined
    : 'This hit destroyed nothing, so there is nothing to restore.';
}

const NO_SUCH_HIT = 'Choose equipment that a critical hit destroyed.';
const LOST =
  'Its location was destroyed as well, so this equipment cannot be restored.';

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

/** The critical hits a game master can take back, in recorded order. */
export function restorableHits(
  session: IGameSession,
): readonly IRestorableHit[] {
  const { units } = session.currentState;
  const taken = hitsTakenBack(session.events);
  const hits = new Map(
    session.events.flatMap(({ type, sequence, turn, payload }) => {
      if (type !== GameEventType.CriticalHitResolved || taken.has(sequence))
        return [];
      const hit = payload as ICriticalHitResolvedPayload;
      return hitRefusal(units[hit.unitId], hit)
        ? []
        : [[sequence, { ...hit, turn }] as const];
    }),
  );
  const lost = hitsInLostLocations(session, hits);
  return [...hits].flatMap(([hitSequence, hit]) => {
    const { unitId, turn, location, componentName } = hit;
    return lost.has(hitSequence)
      ? []
      : [{ hitSequence, unitId, turn, location, componentName }];
  });
}

/** What a critical hit writes on a unit, and how it reads with no hit. */
const UNHURT = {
  componentDamage: {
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
 * The correction that takes one critical hit back: the unit is worked out
 * again from the log without the hit, and what differs is set. Heat, falls,
 * wounds, spent rounds and spent Edge stay as they are.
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
  const refusal = hitRefusal(now, hit);
  if (refusal) return { refusal };
  if (hitsInLostLocations(session, new Map([[hitSequence, hit]])).size > 0)
    return { refusal: LOST };
  // Earlier corrections of this kind held values that counted this hit.
  const then = deriveState(
    session.id,
    session.events.filter(
      (kept) =>
        kept !== event &&
        !taken.has(kept.sequence) &&
        !equipmentCorrection(kept),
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
    : 'The battle has moved on since this correction was made. Choose the equipment again.';
}
