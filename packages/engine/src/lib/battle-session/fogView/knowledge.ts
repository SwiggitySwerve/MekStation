import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type IHexCoordinate,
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
import {
  canPlayerSeeUnit,
  type VisibilityState,
} from '@/utils/gameplay/visibility';

export type SideKnowledge = Readonly<Record<string, IFogContact>>;
const SIDES = [GameSide.Player, GameSide.Opponent] as const;
/** Only a battle of two sides hides information (`canHideInformation`). */
type FogSide = (typeof SIDES)[number];
export type FogKnowledge = Readonly<
  Record<FogSide, SideKnowledge> & Partial<Record<GameSide, SideKnowledge>>
>;

export const NO_KNOWLEDGE: FogKnowledge = {
  [GameSide.Player]: {},
  [GameSide.Opponent]: {},
};

/** Left the map for good, or an aircraft that flew over its edge for a while. */
const isAway = (unit: VisibilityState['units'][string]): boolean =>
  unit.hasRetreated === true || isOffMap(unit);

/**
 * The state as `side` looks at it: sight belongs to the side, not to a person,
 * and its own wrecks and units that left the map see nothing.
 */
function asSeenBy(side: GameSide, state: VisibilityState): VisibilityState {
  const units = Object.fromEntries(
    Object.entries(state.units).filter(
      ([, unit]) => unit.side !== side || !(unit.destroyed || isAway(unit)),
    ),
  );
  return { ...state, units, sideOwners: null, sideAssignments: null };
}

/** Whether a unit like `unitId` would be in the side's sight in this hex. */
export function sideSeesHex(
  side: GameSide,
  unitId: string,
  position: IHexCoordinate,
  state: VisibilityState,
): boolean {
  const unit = state.units[unitId];
  if (!unit) return false;
  const units = { ...state.units, [unitId]: { ...unit, position } };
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

/** What the game master tells of `unitId` with this event, if anything. */
function toldBy(event: IGameEvent, unitId: string): FogDetail | undefined {
  if (event.type !== GameEventType.UnitRevealed) return undefined;
  const payload = event.payload as IUnitRevealedPayload;
  return payload.unitId === unitId ? payload.detail : undefined;
}

function contactAfter(
  before: IFogContact | undefined,
  side: GameSide,
  unitId: string,
  event: IGameEvent,
  state: VisibilityState,
  most: FogDetail,
  told: FogDetail | undefined,
): IFogContact | undefined {
  const unit = state.units[unitId];
  // A unit that left the map is not in sight, whatever hex it still names.
  const onMap = unit !== undefined && !isAway(unit);
  const seen = onMap && canPlayerSeeUnit(side, unitId, asSeenBy(side, state));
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
  const known = (side: FogSide): SideKnowledge =>
    Object.fromEntries(
      Object.values(state.units).flatMap((unit) => {
        if (unit.side === side) return [];
        const contact = contactAfter(
          before[side][unit.id],
          side,
          unit.id,
          event,
          state,
          most,
          tells ? toldBy(event, unit.id) : undefined,
        );
        return contact ? [[unit.id, contact]] : [];
      }),
    );
  return {
    [GameSide.Player]: known(GameSide.Player),
    [GameSide.Opponent]: known(GameSide.Opponent),
  };
}

/**
 * The contacts of an audience. A side always knows its own units, so what
 * both sides know of a unit is what the other side knows of it.
 */
export function contactsOf(
  knowledge: FogKnowledge,
  audience: FogAudience,
): SideKnowledge {
  return audience === 'watcher'
    ? Object.assign({}, ...SIDES.map((side) => knowledge[side]))
    : (knowledge[audience] ?? {});
}
