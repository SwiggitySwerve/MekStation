import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type IHexCoordinate,
  type IUnitGameState,
  type IUnitRevealedPayload,
} from '@/types/gameplay';
/**
 * What each side knows of the units of the others, folded from the battle.
 * The reveal comes in steps (docs/OWNER-DECISIONS.md, 24 December 2026).
 */
import {
  FOG_DETAILS,
  type FogAudience,
  type FogDetail,
  type IFogContact,
} from '@/types/gameplay/FogView';
import { isOffMap } from '@/utils/gameplay/aerospace/flightStatus';
import { battleSides } from '@/utils/gameplay/battleSides';
import {
  canPlayerSeeUnit,
  visibleUnitsForPlayer,
  type VisibilityState,
} from '@/utils/gameplay/visibility';

export type SideKnowledge = Readonly<Record<string, IFogContact>>;
/** One entry for each side of the battle, in seat order. */
export type FogKnowledge = Readonly<Partial<Record<GameSide, SideKnowledge>>>;

export const NO_KNOWLEDGE: FogKnowledge = {
  [GameSide.Player]: {},
  [GameSide.Opponent]: {},
};

/** Left the map for good, or an aircraft that flew over its edge for a while. */
const isAway = (unit: VisibilityState['units'][string]): boolean =>
  unit.hasRetreated === true || isOffMap(unit);

/** The state as a side looks at it: sight is the side's, not a person's. */
const asSeenBy = (side: GameSide, state: VisibilityState): VisibilityState => ({
  ...state,
  // Historical folds removed these units from the LOS board altogether.
  units: state.flightSight
    ? state.units
    : Object.fromEntries(
        Object.entries(state.units).filter(
          ([, unit]) => unit.side !== side || !(unit.destroyed || isAway(unit)),
        ),
      ),
  sideOwners: null,
  sideAssignments: null,
});

/** The unit in another hex, where it has not flown. */
function standingAt(
  unit: IUnitGameState,
  position: IHexCoordinate,
): IUnitGameState {
  const { combatState } = unit;
  if (combatState?.kind !== 'aero') return { ...unit, position };
  const { flight: _, ...state } = combatState.state;
  return { ...unit, position, combatState: { kind: 'aero', state } };
}

/** Whether a unit like `unitId` would be in the side's sight in this hex. */
export function sideSeesHex(
  side: GameSide,
  unitId: string,
  position: IHexCoordinate,
  state: VisibilityState,
): boolean {
  const unit =
    state.units[unitId] ??
    (state.passengers?.[unitId] ?? state.below?.[unitId])?.unit;
  if (!unit) return false;
  const units = {
    ...state.units,
    [unitId]: state.flightSight
      ? standingAt(unit, position)
      : { ...unit, position },
  };
  return canPlayerSeeUnit(side, unitId, asSeenBy(side, { ...state, units }));
}

const further = (one: FogDetail, other: FogDetail): FogDetail =>
  FOG_DETAILS.indexOf(one) > FOG_DETAILS.indexOf(other) ? one : other;

/** One step further, but not by looking past what the match allows. */
function nextDetail(detail: FogDetail, most: FogDetail): FogDetail {
  return further(detail, most) === detail
    ? detail
    : (FOG_DETAILS[FOG_DETAILS.indexOf(detail) + 1] ?? detail);
}

/** What the game master tells `side` of `unitId` with this event, if anything. */
function toldBy(
  event: IGameEvent,
  side: GameSide,
  unitId: string,
): FogDetail | undefined {
  if (event.type !== GameEventType.UnitRevealed) return undefined;
  const payload = event.payload as IUnitRevealedPayload;
  return payload.unitId === unitId && (payload.toSide ?? side) === side
    ? payload.detail
    : undefined;
}

function contactAfter(
  before: IFogContact | undefined,
  side: GameSide,
  unitId: string,
  event: IGameEvent,
  state: VisibilityState,
  inSight: ReadonlySet<string>,
  most: FogDetail,
  told: FogDetail | undefined,
): IFogContact | undefined {
  const unit = state.units[unitId];
  // A unit that left the map is not in sight, whatever hex it still names.
  const onMap = unit !== undefined && !isAway(unit);
  const seen = onMap && inSight.has(unitId);
  if (seen || (onMap && told)) {
    const { position, facing } = unit;
    const grows =
      before?.seen === true && event.type === GameEventType.PhaseChanged;
    const detail = further(before?.detail ?? 'contact', told ?? 'contact');
    return {
      detail: grows ? nextDetail(detail, most) : detail,
      seen,
      turn: state.turn,
      ...(seen ? {} : { told: true as const }),
      lastKnown: {
        position,
        facing,
        ...(unit.destroyed ? { destroyed: true as const } : {}),
      },
    };
  }
  if (!before) return undefined;
  const { lastKnown, ...rest } = before;
  // The old hex is in sight and the unit is not: the mark was wrong.
  const disproven =
    lastKnown !== undefined &&
    sideSeesHex(side, unitId, lastKnown.position, state);
  return {
    ...rest,
    seen: false,
    ...(lastKnown && !disproven ? { lastKnown } : {}),
  };
}

/**
 * Whoever sees a carrier sees who rides in it, as far as it knows the carrier
 * (MegaMek 48fcb2f64 TWGameManager.java:25778-25806, 26094-26112). It has no
 * place of its own then: a mark would show when it gets off out of sight. Of one
 * in a carrier out of sight the side keeps what it knew.
 */
function passengerContact(
  before: IFogContact | undefined,
  carrier: IFogContact | undefined,
  notSeen: () => IFogContact | undefined,
): IFogContact | undefined {
  if (!carrier?.seen) return notSeen();
  const { detail, seen, turn } = carrier;
  return { detail: further(before?.detail ?? 'contact', detail), seen, turn };
}

/**
 * Knowledge after `event`; `state` is the battle right after it and `most`
 * the last step the match allows. Watchers do not hear what the game master
 * `tells` one side, so their fold leaves it out.
 */
export function knowledgeAfter(
  before: FogKnowledge,
  event: IGameEvent,
  state: VisibilityState,
  most: FogDetail = 'exact',
  tells = true,
): FogKnowledge {
  const known = (side: GameSide): SideKnowledge => {
    const inSight = new Set(visibleUnitsForPlayer(side, asSeenBy(side, state)));
    const contactWith = (unitId: string) =>
      contactAfter(
        before[side]?.[unitId],
        side,
        unitId,
        event,
        state,
        inSight,
        most,
        tells ? toldBy(event, side, unitId) : undefined,
      );
    const contacts: Record<string, IFogContact> = {};
    const add = (unitId: string, contact: IFogContact | undefined) => {
      if (contact) contacts[unitId] = contact;
    };
    for (const unit of Object.values(state.units))
      if (unit.side !== side) add(unit.id, contactWith(unit.id));
    for (const { carrierId, unit } of Object.values(state.passengers ?? {}))
      if (unit.side !== side)
        add(
          unit.id,
          passengerContact(before[side]?.[unit.id], contacts[carrierId], () =>
            contactWith(unit.id),
          ),
        );
    // One in a tunnel is out of sight, and the side keeps what it knew.
    for (const { unit } of Object.values(state.below ?? {}))
      if (unit.side !== side) add(unit.id, contactWith(unit.id));
    return contacts;
  };
  return Object.fromEntries(
    battleSides(state.units).map((side) => [side, known(side)]),
  );
}

/**
 * What two sides both know of a unit: the lesser step, and a place only if both
 * hold the same one.
 */
function bothKnow(one: IFogContact, other: IFogContact): IFogContact {
  const same =
    JSON.stringify(one.lastKnown) === JSON.stringify(other.lastKnown);
  return {
    detail:
      further(one.detail, other.detail) === one.detail
        ? other.detail
        : one.detail,
    seen: one.seen && other.seen,
    turn: Math.min(one.turn, other.turn),
    ...(one.lastKnown && same ? { lastKnown: one.lastKnown } : {}),
  };
}

/**
 * The contacts of an audience. Watchers know of a unit what every side but its
 * own knows of it: a side has no contact of its own units.
 */
export function contactsOf(
  knowledge: FogKnowledge,
  audience: FogAudience,
): SideKnowledge {
  if (audience !== 'watcher') return knowledge[audience] ?? {};
  const sides = Object.values(knowledge);
  const ids = new Set(sides.flatMap((known) => Object.keys(known)));
  return Object.fromEntries(
    [...ids].flatMap((id) => {
      const known = sides.flatMap((side) => side[id] ?? []);
      return known.length === sides.length - 1
        ? [[id, known.reduce(bothKnow)]]
        : [];
    }),
  );
}
