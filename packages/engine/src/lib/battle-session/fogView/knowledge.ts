import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type IHexCoordinate,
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
import {
  canPlayerSeeUnit,
  type VisibilityState,
} from '@/utils/gameplay/visibility';

export type SideKnowledge = Readonly<Record<string, IFogContact>>;
export type FogKnowledge = Readonly<Record<GameSide, SideKnowledge>>;

export const NO_KNOWLEDGE: FogKnowledge = {
  [GameSide.Player]: {},
  [GameSide.Opponent]: {},
};

const SIDES = [GameSide.Player, GameSide.Opponent] as const;

/**
 * The state as `side` looks at it: sight belongs to the side, not to a person,
 * and its own wrecks and units that left the map see nothing.
 */
function asSeenBy(side: GameSide, state: VisibilityState): VisibilityState {
  const units = Object.fromEntries(
    Object.entries(state.units).filter(
      ([, unit]) =>
        unit.side !== side || !(unit.destroyed || unit.hasRetreated),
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

/** One step further, but never past what the match allows. */
function nextDetail(detail: FogDetail, most: FogDetail): FogDetail {
  return detail === most
    ? detail
    : (FOG_DETAILS[FOG_DETAILS.indexOf(detail) + 1] ?? detail);
}

function contactAfter(
  before: IFogContact | undefined,
  side: GameSide,
  unitId: string,
  event: IGameEvent,
  state: VisibilityState,
  most: FogDetail,
): IFogContact | undefined {
  const unit = state.units[unitId];
  // A unit that left the map is not in sight, whatever hex it still names.
  const onMap = unit !== undefined && !unit.hasRetreated;
  if (onMap && canPlayerSeeUnit(side, unitId, asSeenBy(side, state))) {
    const { position, facing } = unit;
    const grows =
      before?.seen === true && event.type === GameEventType.PhaseChanged;
    const detail = before?.detail ?? 'contact';
    return {
      detail: grows ? nextDetail(detail, most) : detail,
      seen: true,
      turn: state.turn,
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
 * the last step the match allows.
 */
export function knowledgeAfter(
  before: FogKnowledge,
  event: IGameEvent,
  state: VisibilityState,
  most: FogDetail = 'exact',
): FogKnowledge {
  const known = (side: GameSide): SideKnowledge =>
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
    : knowledge[audience];
}
