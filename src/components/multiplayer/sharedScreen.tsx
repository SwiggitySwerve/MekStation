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
import { useBoardSide } from '@/hooks/useBoardSide';
import { minefieldEventFor } from '@/lib/battle-session/hiddenMinefields';
import { filterSealedChoices } from '@/lib/battle-session/sealedChoices';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { battleSides } from '@/utils/gameplay/battleSides';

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
  const { heldSides, turnOf, side } = useBoardSide(
    session,
    seats,
    spectator ? null : playerId,
  );
  const several = heldSides.length > 1;
  const [atScreen, setAtScreen] = useState<GameSide | null>(null);
  const [waitingFor, setWaitingFor] = useState<GameSide | null>(null);

  const view = useMemo(
    () =>
      several ? viewOf({ session, events }, side) : { session: null, events },
    [several, session, events, side],
  );
  if (!several) return null;

  const state = session?.currentState;
  // The first seat is only a fallback while the battle is loading.
  const changingHands =
    atScreen !== side && state?.status === GameStatus.Active;
  // A teammate can pass from another computer. Ending the last activation
  // does not answer a handoff still waiting for Continue on this screen.
  const covered =
    changingHands &&
    ((turnOf === null ? waitingFor === side : ordersAreSealed(state)) ||
      holdsSecrets(view));
  const nextWaitingFor = covered ? side : null;
  if (waitingFor !== nextWaitingFor) setWaitingFor(nextWaitingFor);
  // In the open phases the screen changes hands without a word.
  if (changingHands && !covered) setAtScreen(side);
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
  duringPause = false,
}: {
  readonly side: GameSide;
  readonly onTakeOver: () => void;
  readonly duringPause?: boolean;
}): ReactElement {
  const name = freeForAllName(side);
  return (
    <div
      role={duringPause ? 'group' : 'dialog'}
      aria-modal={duringPause ? undefined : true}
      aria-labelledby="pass-screen-title"
      data-testid="pass-screen"
      className={
        duringPause
          ? 'mt-3 w-full max-w-sm'
          : 'bg-surface-deep absolute inset-0 z-10 grid place-items-center p-4'
      }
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
