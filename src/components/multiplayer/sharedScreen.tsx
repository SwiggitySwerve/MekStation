/**
 * One player with several sides: friends who share the host's computer. The
 * board follows the side whose turn it is and holds only what that side may
 * know. Where orders stay sealed until everyone has given theirs, the screen
 * is covered until the next side has taken over.
 */
import { useMemo, useState, type ReactElement } from 'react';

import type { IGameEvent, IGameSession } from '@/types/gameplay';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { freeForAllName } from '@/components/gameplay/sideLook';
import { Button } from '@/components/ui';
import { minefieldEventFor } from '@/lib/battle-session/hiddenMinefields';
import { filterSealedChoices } from '@/lib/battle-session/sealedChoices';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import {
  activeSideFromSession,
  localSidesFromSeats,
} from '@/lib/multiplayer/turnOwnership';
import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { battleSides, sidesStanding } from '@/utils/gameplay/battleSides';

import { sideInk, SideMark } from './SidePanel';

interface IBattleView {
  readonly session: IGameSession | null;
  readonly events: readonly IGameEvent[];
}

export interface ISharedScreen {
  readonly heldSides: readonly GameSide[];
  /** The side the board belongs to now: the last one here to have a turn. */
  readonly side: GameSide;
  readonly view: IBattleView;
  /** The side whose turn it is, here or elsewhere; null between turns. */
  readonly turnOf: GameSide | null;
  /** Set while the side's player still has to come to the screen. */
  readonly onTakeOver: (() => void) | null;
}

/** The battle as the server would send it to a player with this side alone. */
function viewOf({ session, events }: IBattleView, side: GameSide): IBattleView {
  if (!session) return { session, events };
  const own = new Set(
    session.units.flatMap((unit) => (unit.side === side ? [unit.id] : [])),
  );
  const reader = { audience: side, sides: battleSides(session.units) };
  const visible = filterSealedChoices({ events }, own).flatMap(
    (event) => minefieldEventFor(event, reader) ?? [],
  );
  if (
    visible.length === events.length &&
    visible.every((event, index) => event === events[index])
  )
    return { session, events };
  const gate = buildMirrorSessionGated(visible);
  return gate.kind === 'session'
    ? { session: gate.session, events: gate.events }
    : { session: null, events: [] };
}

/** Whether the board of a side shows orders that the others may not see. */
const holdsSecrets = ({ events }: IBattleView): boolean =>
  filterSealedChoices({ events }, new Set()).length < events.length;

/** Whether the orders of this phase are opened together at its end. */
const ordersAreSealed = ({ phase }: IGameSession['currentState']): boolean =>
  phase === GamePhase.WeaponAttack || phase === GamePhase.PhysicalAttack;

/** Null for a player with one side at most, whose battle needs none of this. */
export function useSharedScreen({
  session,
  events,
  seats,
  playerId,
  spectator,
}: {
  readonly session: IGameSession | null;
  readonly events: readonly IGameEvent[];
  readonly seats: readonly IMatchSeat[];
  readonly playerId: string;
  readonly spectator: boolean;
}): ISharedScreen | null {
  const heldSides = useMemo(
    () => (spectator ? [] : localSidesFromSeats(seats, playerId)),
    [spectator, seats, playerId],
  );
  const [first] = heldSides;
  const several = heldSides.length > 1;
  const turnOf = several ? activeSideFromSession(session) : null;
  const [lastSide, setLastSide] = useState<GameSide | null>(null);
  const [atScreen, setAtScreen] = useState<GameSide | null>(null);
  // Between turns the board stays where it was, unless that side is out.
  const side = useMemo(() => {
    const standing = session ? sidesStanding(session.currentState) : [];
    const fighting = heldSides.filter((held) => standing.includes(held));
    return (
      [turnOf, lastSide].find((s) => s !== null && fighting.includes(s)) ??
      fighting[0] ??
      lastSide ??
      first ??
      GameSide.Player
    );
  }, [session, heldSides, turnOf, lastSide, first]);
  if (several && lastSide !== side) setLastSide(side);

  const view = useMemo(
    () =>
      several ? viewOf({ session, events }, side) : { session: null, events },
    [several, session, events, side],
  );
  if (!several) return null;

  const state = session?.currentState;
  const covered =
    atScreen !== side &&
    state?.status === GameStatus.Active &&
    ((turnOf !== null && ordersAreSealed(state)) || holdsSecrets(view));
  // In the open phases the screen changes hands without a word.
  if (!covered && atScreen !== side) setAtScreen(side);
  return {
    heldSides,
    side,
    view,
    turnOf,
    onTakeOver: covered ? () => setAtScreen(side) : null,
  };
}

/** Whose turn it is, by name and colour, for everyone around the screen. */
export function SharedTurn({
  side,
}: {
  readonly side: GameSide;
}): ReactElement {
  return (
    <p
      role="status"
      data-testid="shared-turn"
      data-side={side}
      className="bg-tactical-surface text-tactical-text mx-auto flex w-fit items-center gap-2 rounded-full border-2 px-3 py-1 text-sm font-semibold"
      style={{ borderColor: sideInk(side) }}
    >
      <SideMark side={side} />
      {freeForAllName(side)}&apos;s Turn
    </p>
  );
}

/** Hides the board while the screen goes from one side to the next. */
export function PassScreen({
  side,
  onTakeOver,
}: {
  readonly side: GameSide;
  readonly onTakeOver: () => void;
}): ReactElement {
  const name = freeForAllName(side);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pass-screen-title"
      data-testid="pass-screen"
      className="bg-surface-deep absolute inset-0 z-10 grid place-items-center p-4"
    >
      <div
        className="bg-surface-base text-text-theme-primary flex w-full max-w-sm flex-col items-center gap-3 rounded-lg border-2 p-6 text-center"
        style={{ borderColor: sideInk(side) }}
      >
        <h2
          id="pass-screen-title"
          className="flex items-center gap-3 text-2xl font-semibold"
        >
          <SideMark side={side} />
          Pass to {name}
        </h2>
        <p className="text-text-theme-secondary text-sm">
          Orders stay secret until every side has given theirs.
        </p>
        <Button variant="primary" fullWidth onClick={onTakeOver}>
          Continue as {name}
        </Button>
      </div>
    </div>
  );
}
