import { useEffect, useId, useRef, useState } from 'react';

import type {
  HomeDoorDeviceAction,
  IHomeDoorGuestStatus,
} from '@/lib/multiplayer/homeDoorStatus';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { isAtHomeDoor } from '@/utils/browserPage';

import { homeAddress } from './homeNetworkChoices';
import {
  type IDoorState,
  type IForgetNotice,
  useForgetNotice,
  useHomeDoor,
} from './useHomeDoor';

export interface IHomeDoorControlProps {
  readonly matchId: string;
  readonly forgetNotice?: IForgetNotice;
  readonly onPendingChange?: (pending: boolean) => void;
  /**
   * The viewer's own sign-in. Only the host's is shown the control, and in a
   * battle also the first host's.
   */
  readonly auth: {
    readonly wireToken: string;
    readonly token: { readonly playerId: string };
  };
  readonly session: {
    readonly lobbyState: {
      readonly hostPlayerId: string;
      readonly firstHostPlayerId?: string;
      readonly status: string;
      readonly away?: { readonly marked: readonly string[] };
      readonly seats: readonly Pick<IMatchSeat, 'occupant' | 'kind'>[];
    } | null;
  };
  /** A player of the running battle is not connected. */
  readonly friendAway?: boolean;
  readonly completed?: boolean;
  /** The board is paused for a player, rather than running with a substitute. */
  readonly waiting?: boolean;
}

/** Somebody can use the code and still get no seat; nobody waits for them. */
function guestList(
  guests: readonly IHomeDoorGuestStatus[],
  playerIds?: readonly string[],
  marked?: readonly string[],
): string {
  const away: string[] = [];
  const others: string[] = [];
  for (const { displayName, playerId, connected } of guests) {
    if (playerIds && !playerIds.includes(playerId))
      others.push(`${displayName} (not in this battle)`);
    else if (connected && !marked?.includes(playerId))
      others.push(`${displayName} (connected)`);
    else away.push(`${displayName} is away.`);
  }
  return [...away, others.join(', ')].join(' ').trim();
}

export interface IHomeDoorPanelProps {
  readonly matchId: string;
  readonly forgetNotice?: IForgetNotice;
  readonly onPendingChange?: IHomeDoorControlProps['onPendingChange'];
  readonly auth: Pick<IHomeDoorControlProps['auth'], 'wireToken'>;
  /** Nothing while the door is shut and nobody is away. */
  readonly inBattle?: boolean;
  /** A box of a campaign's Shared Access, beside Players. */
  readonly inCampaign?: boolean;
  readonly seatsFull?: boolean;
  readonly friendAway?: boolean;
  readonly completed?: boolean;
  readonly waiting?: boolean;
  /** Who has a seat in the running battle. */
  readonly playerIds?: readonly string[];
  readonly marked?: readonly string[];
}

export function homeDoorProps({
  matchId,
  auth,
  session,
  onPendingChange,
  forgetNotice,
  friendAway,
  completed,
  waiting,
}: IHomeDoorControlProps): IHomeDoorPanelProps | null {
  const lobby = session.lobbyState;
  if (!lobby) return null;
  const inBattle = lobby.status !== 'lobby';
  // In a battle the host role can move to a friend, but not this computer's
  // home network: it stays with whoever hosted first.
  const { playerId } = auth.token;
  const mayOpen =
    lobby.hostPlayerId === playerId ||
    (inBattle && lobby.firstHostPlayerId === playerId);
  if (!mayOpen || isAtHomeDoor()) return null;

  return {
    matchId,
    auth,
    onPendingChange,
    forgetNotice,
    inBattle,
    seatsFull: !lobby.seats.some(
      (seat) => seat.kind === 'human' && !seat.occupant,
    ),
    completed: completed || lobby.status === 'completed',
    friendAway: friendAway && lobby.status === 'active',
    marked: lobby.away?.marked,
    waiting: waiting && friendAway && lobby.status === 'active',
    playerIds: inBattle
      ? lobby.seats.flatMap(({ occupant }) => occupant?.playerId ?? [])
      : undefined,
  };
}

interface IHomeDoorPanel extends IDoorState {
  readonly open: Extract<IDoorState['status'], { open: true }> | undefined;
  readonly elsewhere: boolean;
  readonly pending: boolean;
  readonly guests: React.ReactNode;
  readonly invitation: React.ReactNode;
  readonly designWarning: React.ReactNode;
  readonly designs: number;
  readonly designsId: string;
  readonly connectionId: string;
  readonly reasonId: string;
  readonly address: string;
  readonly picked: string;
  readonly setPicked: (address: string) => void;
  readonly error: string | undefined;
  readonly forgotten: IForgetNotice;
  readonly post: (
    action: { address: string } | HomeDoorDeviceAction,
  ) => Promise<unknown>;
  readonly stop: () => void;
}

/** The lobby and map share one poll, one decision path and the same public explanations. */
export function useHomeDoorPanel({
  matchId,
  auth,
  inBattle = false,
  seatsFull = false,
  waiting = false,
  playerIds,
  marked,
  onPendingChange,
  forgetNotice,
}: IHomeDoorPanelProps): IHomeDoorPanel | null {
  const { state, error, ask } = useHomeDoor();
  const reasonId = useId();
  const connectionId = useId();
  const designsId = useId();
  const [picked, setPicked] = useState('');
  // A guest who takes the last seat is listed at once, not at the next poll.
  const wasFull = useRef(seatsFull);
  useEffect(() => {
    if (seatsFull && !wasFull.current) void ask();
    wasFull.current = seatsFull;
  }, [seatsFull, ask]);
  const localNotice = useForgetNotice(matchId, waiting);
  const forgotten = forgetNotice ?? localNotice;
  const pending = Boolean(
    state?.status.open &&
    state.status.matchId === matchId &&
    state.status.requests?.length,
  );
  useEffect(() => {
    onPendingChange?.(pending);
    return () => onPendingChange?.(false);
  }, [pending, onPendingChange]);
  if (!state) return null;
  const { addresses, status } = state;
  // Open for designs only is shut as far as a game goes, and the address and
  // code of another game are of no use here.
  const isOpen = status.open && status.matchId === matchId;
  const elsewhere = status.open && !isOpen && status.matchId !== '';
  const designs = status.open ? status.designs.length : 0;
  const post = async (action: { address: string } | HomeDoorDeviceAction) => {
    const confirmForget = forgotten.begin();
    const response = await ask({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.wireToken}`,
      },
      body: JSON.stringify({ ...action, matchId }),
    });
    if (
      response &&
      isOpen &&
      'action' in action &&
      action.action === 'forget'
    ) {
      const device = status.devices?.find(
        ({ deviceId }) => deviceId === action.deviceId,
      );
      if (device) confirmForget(device.displayName);
    }
    return response;
  };
  const designWarning = designs > 0 && (
    <span id={designsId}>
      {`Turning off also ends ${designs === 1 ? 'the link' : 'the links'} to ${designs} shared ${designs === 1 ? 'design' : 'designs'}.`}
    </span>
  );
  const guests = isOpen && (
    <span className="block min-w-0 [overflow-wrap:anywhere]">
      {guestList(status.guests, playerIds, marked) || 'No home network guests'}
    </span>
  );
  // Each value stands below its label. The lobby has room to show the code
  // large enough to read aloud.
  const invitation = isOpen && (
    <>
      <span className="block min-w-0 [overflow-wrap:anywhere]">
        {inBattle ? <span className="sr-only">Address</span> : 'Address'}{' '}
        <span
          className={`text-text-theme-primary block font-mono select-all ${inBattle ? 'max-w-full text-xs leading-5' : ''}`}
        >
          {status.url}
        </span>
      </span>
      <span className={inBattle ? undefined : 'mt-2 block'}>
        {inBattle ? (
          <span className="sr-only">Invitation Code</span>
        ) : (
          'Invitation Code'
        )}{' '}
        <span
          className={`text-text-theme-primary block font-mono select-all ${inBattle ? 'text-sm leading-5 font-semibold' : 'text-section tracking-widest'}`}
        >
          {`${status.code.slice(0, 4)} ${status.code.slice(4)}`}
        </span>
      </span>
    </>
  );

  return {
    addresses,
    status,
    open: isOpen ? status : undefined,
    elsewhere,
    pending,
    guests,
    invitation,
    designWarning,
    designs,
    designsId,
    connectionId,
    reasonId,
    address: homeAddress(addresses, picked),
    picked,
    setPicked,
    error: error ?? (status.open ? undefined : status.closedBecause),
    forgotten,
    post,
    stop: (): void => void ask({ method: 'DELETE' }),
  };
}
