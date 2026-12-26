/**
 * The host's control for letting a friend on another computer at home join
 * this battle or co-op campaign: the address and code to read out or scan, who
 * is connected, and Turn Off. It talks to `/api/multiplayer/home-door`, which
 * only answers this computer.
 */
import {
  Fragment,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { Button, Notice } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import {
  HOME_DOOR_LINGER_MINUTES,
  scanLink,
  type HomeDoorDeviceAction,
  type IHomeDoorGuestStatus,
} from '@/lib/multiplayer/homeDoorStatus';
import { isAtHomeDoor } from '@/utils/browserPage';

import { HomeDoorDevices } from './HomeDoorDevices';
import { HomeNetworkSelect, homeAddress } from './HomeNetworkSelect';
import { MenuOutlet, PauseRecoveryHost } from './NetworkedMenuOutlet';
import { PictureCode } from './PictureCode';
import {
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

export function HomeDoorPanel({
  matchId,
  auth,
  inBattle = false,
  seatsFull = false,
  friendAway = false,
  completed = false,
  waiting = false,
  playerIds,
  marked,
  onPendingChange,
  forgetNotice,
}: {
  readonly matchId: string;
  readonly forgetNotice?: IForgetNotice;
  readonly onPendingChange?: IHomeDoorControlProps['onPendingChange'];
  readonly auth: Pick<IHomeDoorControlProps['auth'], 'wireToken'>;
  /** Nothing while the door is shut and nobody is away. */
  readonly inBattle?: boolean;
  readonly seatsFull?: boolean;
  readonly friendAway?: boolean;
  readonly completed?: boolean;
  readonly waiting?: boolean;
  /** Who has a seat in the running battle. */
  readonly playerIds?: readonly string[];
  readonly marked?: readonly string[];
}): React.ReactElement | null {
  const { state, error, ask } = useHomeDoor();
  const recovery = useContext(PauseRecoveryHost);
  const reasonId = useId();
  const choiceId = useId();
  const connectionId = useId();
  const designsId = useId();
  const panel = useRef<HTMLElement>(null);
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
  if (inBattle && !isOpen && !friendAway) {
    // Nothing to offer here, but a door that closed itself still says why.
    return !status.open && status.closedBecause ? (
      <Notice tone="warning" className="shrink-0">
        {status.closedBecause}
      </Notice>
    ) : null;
  }
  const designWarning = designs > 0 && (
    <span id={designsId}>
      {`Turning off also ends ${designs === 1 ? 'the link' : 'the links'} to ${designs} shared ${designs === 1 ? 'design' : 'designs'}.`}
    </span>
  );
  const describesConnection = completed
    ? connectionId
    : `${connectionId} ${reasonId}`;
  const stop = (
    <Button
      variant={inBattle ? 'danger' : 'secondary'}
      className="shrink-0"
      aria-describedby={
        inBattle
          ? designs
            ? `${describesConnection} ${designsId}`
            : describesConnection
          : undefined
      }
      onClick={() => void ask({ method: 'DELETE' })}
    >
      {completed
        ? 'Close Guest Access'
        : inBattle
          ? 'Turn Off Network'
          : 'Turn Off'}
    </Button>
  );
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
  if (completed)
    return isOpen ? (
      <section
        data-testid="home-door-control"
        aria-label="Home Network"
        className="border-border-theme bg-surface-deep text-text-theme-secondary shrink-0 border-b px-2 py-1 text-sm"
      >
        <div className="flex items-center justify-center gap-2 leading-tight">
          <div className="min-w-0">
            <span id={connectionId}>
              <strong className="text-emerald-300">
                Guest access <span className="sr-only">is </span>open.
              </strong>{' '}
              {designs ? 'Battle access closes' : 'Closes'}{' '}
              <span className="sr-only">automatically </span>about{' '}
              {HOME_DOOR_LINGER_MINUTES} minutes after battle.{' '}
              {designs > 0 && 'Shared designs stay available.'}
            </span>{' '}
            {designWarning}
          </div>
          {stop}
        </div>
        <HomeDoorDevices
          status={{ ...status, requests: [] }}
          inBattle
          completed
          onDecide={post}
        />
        <Notice>{error}</Notice>
      </section>
    ) : null;
  // While a substitute plays the control stays compact above the board.
  const showGuidance = inBattle && !completed && (!friendAway || waiting);
  const address = homeAddress(addresses, picked);
  const needsChoice = waiting && addresses.length > 1 && !address;
  const reopenDescription =
    [
      waiting && elsewhere && connectionId,
      needsChoice && choiceId,
      (waiting || !address) && reasonId,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  // The paused host needs the reopening action even on a narrow screen.
  const rejoining = inBattle && !isOpen;
  const folded = inBattle
    ? rejoining && !waiting
    : seatsFull && !status.open && !status.closedBecause && !error;
  const title = rejoining ? 'Help Friends Rejoin' : 'Home Network';
  const closedStatus = rejoining && (
    <span className="ml-auto font-medium text-amber-200">
      {elsewhere ? 'Closed for This Game' : 'Home Network Closed'}
    </span>
  );
  const guests = isOpen && (
    <span className="block min-w-0 [overflow-wrap:anywhere]">
      {guestList(status.guests, playerIds, marked) || 'Nobody connected'}
    </span>
  );
  const layout = waiting
    ? 'mt-3 w-full max-w-sm rounded-lg p-2 text-left [overflow-wrap:anywhere]'
    : inBattle
      ? 'max-h-[45dvh] overflow-y-auto overscroll-contain px-2 py-1'
      : folded
        ? 'max-w-full rounded-lg'
        : 'w-full rounded-lg p-3';
  const advice = showGuidance && <p>Friends rejoin in the same browser.</p>;
  const invitation = isOpen && (
    <>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        Address{' '}
        <span className="text-text-theme-primary font-mono select-all">
          {status.url}
        </span>
      </span>
      <span>
        Invitation Code{' '}
        <span
          className={`text-text-theme-primary font-mono text-base select-all ${inBattle ? 'font-semibold' : ''}`}
        >
          {`${status.code.slice(0, 4)} ${status.code.slice(4)}`}
        </span>
      </span>
    </>
  );
  // Keep an expanded device list mounted when a request moves it ahead of sharing.
  const devices = isOpen && (
    <HomeDoorDevices
      key="devices"
      status={status}
      inBattle={inBattle}
      onDecide={post}
    />
  );
  const content = (
    <Fragment key="sharing">
      {isOpen && forgotten.name && (
        <Notice tone="success" className="my-2">
          Forgot a device for {forgotten.name}. It must ask again
          {inBattle ? '' : ' or use a code'}.
        </Notice>
      )}
      {!inBattle && (
        <p className="mb-1">
          {isOpen && status.requests
            ? 'Guests on this network can ask to join or use a code.'
            : 'Only people on your home network can join.'}
        </p>
      )}
      {isOpen ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-left">
          {inBattle ? (
            <div className="grid min-w-0 grow grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2">
              <div className="text-text-theme-primary col-span-full flex flex-wrap items-baseline justify-between gap-x-2 [&>p]:basis-full">
                <div id={connectionId} className="flex items-baseline gap-2">
                  <h2 className="font-semibold">{title}</h2>
                  <span className="text-emerald-300">Open</span>
                </div>
                <div className="min-w-0">{guests}</div>
                {friendAway && advice}
              </div>
              <Disclosure
                title="Invitation for Other Devices"
                className="border-border-theme-subtle [&>summary]:text-text-theme-primary col-span-full min-w-0 border-b [&>div]:px-0 [&>div]:pb-1 [&>summary]:px-0 [&>summary]:py-0 [&>summary]:leading-tight [&>summary]:font-semibold"
              >
                {!friendAway && advice}
                <p>
                  {pending
                    ? 'A code opens a lobby. Only the host can move a seat.'
                    : 'Share the address and code only if asked.'}
                </p>
                <div className="grid">{invitation}</div>
              </Disclosure>
              <span id={reasonId} className="pr-2 leading-tight">
                Disconnects home network guests.
              </span>
              {stop}
            </div>
          ) : (
            <div
              role="group"
              aria-label="Lobby Invitation"
              className="flex w-full items-start gap-2"
            >
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                {invitation}
                <div
                  role="group"
                  aria-label="Network Controls"
                  className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1 pt-1"
                >
                  {stop}
                  {guests}
                  {!seatsFull && status.guests.length === 0 && (
                    <Disclosure
                      title="Network Help"
                      className="open:basis-full [&>div]:px-0 [&>summary]:px-1"
                    >
                      If the address does not open on the other device, let
                      MekStation (port {status.port}) through this computer’s
                      firewall.
                    </Disclosure>
                  )}
                </div>
              </div>
              <figure className="flex shrink-0 flex-col items-center gap-1">
                <PictureCode
                  text={scanLink(status.url, status.code, status.matchId)}
                  label="Picture code with the address and the code"
                />
                <figcaption className="text-xs">Scan to join.</figcaption>
              </figure>
            </div>
          )}
          {designWarning}
        </div>
      ) : (
        <div
          className={
            waiting
              ? 'grid grid-cols-1 gap-2 [&>div]:w-full'
              : 'flex flex-wrap items-center gap-2'
          }
        >
          {waiting && (
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h2 className="text-text-theme-primary font-semibold">{title}</h2>
              {closedStatus}
            </div>
          )}
          {elsewhere && (
            <span id={connectionId} className="basis-full">
              Your home network connection is still open for another game.
              Letting a friend join here closes it there.
            </span>
          )}
          {waiting && addresses.length > 0 && (
            <p className="text-text-theme-primary">
              Reopen the network for other devices.
              {addresses.length === 1 && (
                <span className="block">
                  Network Address{' '}
                  <strong className="font-mono">{address}</strong>
                </span>
              )}
            </p>
          )}
          <HomeNetworkSelect
            addresses={addresses}
            picked={picked}
            onPick={setPicked}
            inRow
            unavailableId={reasonId}
          />
          {needsChoice && (
            <p id={choiceId}>Choose the network your friends use.</p>
          )}
          <Button
            variant={waiting ? 'primary' : 'secondary'}
            disabled={address === ''}
            aria-describedby={reopenDescription}
            onClick={() => void post({ address })}
          >
            {inBattle ? 'Let Friends Back In' : 'Let a Friend Join'}
          </Button>
          {waiting && addresses.length > 0 ? (
            <Disclosure title="Network Help" className="rounded-lg">
              <p id={reasonId}>
                {address && 'Check that your friends use this network. '}
                You’ll get a new code if they need one.
              </p>
              {advice}
            </Disclosure>
          ) : (
            addresses.length > 1 &&
            !address && (
              <span id={reasonId}>
                Choose a home network to get a new code.
              </span>
            )
          )}
        </div>
      )}
    </Fragment>
  );

  return (
    <MenuOutlet host={waiting && (rejoining || pending) ? recovery : undefined}>
      <section
        ref={panel}
        data-testid="home-door-control"
        data-match-actions={inBattle || undefined}
        aria-label={title}
        className={`border-border-theme bg-surface-deep text-text-theme-secondary shrink-0 border text-sm ${layout}`}
      >
        <div className={inBattle && folded ? 'mx-auto max-w-3xl' : 'min-w-0'}>
          {!folded && !inBattle && (
            <h2 className="text-text-theme-primary font-semibold">{title}</h2>
          )}
          {folded ? (
            <Disclosure
              title={
                <>
                  {title}
                  {closedStatus}
                </>
              }
              className="rounded-lg"
              onOpenChange={(open) => {
                // Keep the invitation above the lobby's sticky launch bar.
                if (open && !inBattle)
                  panel.current?.scrollIntoView?.({ block: 'center' });
              }}
            >
              {content}
            </Disclosure>
          ) : inBattle || pending ? (
            [devices, content]
          ) : (
            [content, devices]
          )}
          <Notice className="mt-2">
            {error ?? (status.open ? undefined : status.closedBecause)}
          </Notice>
        </div>
      </section>
    </MenuOutlet>
  );
}

export function HomeDoorControl({
  matchId,
  auth,
  session,
  onPendingChange,
  forgetNotice,
  friendAway,
  completed,
  waiting,
}: IHomeDoorControlProps): React.ReactElement | null {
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
  return (
    <HomeDoorPanel
      matchId={matchId}
      auth={auth}
      onPendingChange={onPendingChange}
      forgetNotice={forgetNotice}
      inBattle={inBattle}
      seatsFull={
        !lobby.seats.some((seat) => seat.kind === 'human' && !seat.occupant)
      }
      completed={completed || lobby.status === 'completed'}
      friendAway={friendAway && lobby.status === 'active'}
      marked={lobby.away?.marked}
      waiting={waiting && friendAway && lobby.status === 'active'}
      playerIds={
        inBattle
          ? lobby.seats.flatMap(({ occupant }) => occupant?.playerId ?? [])
          : undefined
      }
    />
  );
}
