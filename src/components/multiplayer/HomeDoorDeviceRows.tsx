/** The host checks the word with the friend before allowing their device. */
import { useId, useLayoutEffect, useRef, useState } from 'react';

import type {
  HomeDoorDeviceAction,
  IHomeDoorAwayPlayer,
  IHomeDoorDevice,
  IHomeDoorRequest,
  IHomeDoorStatus,
} from '@/lib/multiplayer/homeDoorStatus';

import { duplicateNumbers } from '@/lib/multiplayer/homeDoorStatus';
import { playerLabel } from '@/lib/multiplayer/playerLabel';

import { BattleSelect } from '../gameplay/compactBattle/BattleFields';
import {
  BattleAction,
  BattleSection,
} from '../gameplay/compactBattle/BattleWindow';

type OpenDoor = Extract<IHomeDoorStatus, { open: true }>;

function awayOptions(players: readonly IHomeDoorAwayPlayer[]) {
  const names = players.map(playerLabel);
  const numbers = duplicateNumbers(names);
  return players.map(({ playerId, seat }, i) => {
    const name = names[i]!;
    if (!numbers[i]) return { value: playerId, label: name };
    // Put the seat first so it stays visible even when a long name is clipped.
    const prefix = seat
      ? `${seat.side} ${seat.seatNumber}`
      : `Player ${numbers[i]}`;
    return {
      value: playerId,
      label: `${prefix} · ${name}`,
    };
  });
}

function deviceKind(kind: IHomeDoorDevice['kind'], number?: number) {
  const label = kind === 'mekstation' ? 'MekStation' : 'Browser';
  return number ? `${label} ${number}` : label;
}

function DeviceName({
  displayName,
  kind,
  number,
}: Pick<IHomeDoorDevice, 'displayName' | 'kind'> & { number?: number }) {
  return (
    <span className="min-w-0 [overflow-wrap:anywhere]">
      <bdi className="text-text-theme-primary font-semibold">{displayName}</bdi>
      {' · '}
      {deviceKind(kind, number)}
    </span>
  );
}

interface ILobbyDeviceControls {
  readonly Button: typeof import('@/components/ui/Button').Button;
  readonly Disclosure: typeof import('@/components/ui/Disclosure').Disclosure;
}

export function DoorDetails({
  title,
  children,
  reveal,
}: React.PropsWithChildren<{
  title: React.ReactNode;
  reveal?: React.RefObject<HTMLDivElement | null>;
}>): React.ReactElement {
  return (
    <details
      className="border-edge-box min-w-0 border-b"
      onToggle={(event) => {
        if (!event.currentTarget.open) return;
        const group =
          reveal?.current ??
          event.currentTarget.querySelector('[data-testid="home-door-device"]');
        if (!group) return;
        // Scroll only Match Details. Leave the pause and the page in place.
        const body = group.closest<HTMLElement>(
          '[data-battle-panel="details"] [data-battle-scroll]',
        );
        if (!body) return;
        const view = body.getBoundingClientRect();
        const row = group.getBoundingClientRect();
        if (row.bottom <= view.bottom) return;
        // Leave room for the advice after an invitation. For devices, show
        // the first whole row and keep its heading whenever both fit.
        const start = row.top - view.top;
        body.scrollTop += reveal
          ? start
          : Math.min(start, row.bottom - view.bottom);
      }}
    >
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">
        {title}
      </summary>
      <div className="pb-1">{children}</div>
    </details>
  );
}

function DeviceRequest({
  request,
  lobby,
  awayPlayers = [],
  primary,
  decide,
}: {
  readonly request: IHomeDoorRequest;
  readonly lobby?: ILobbyDeviceControls;
  readonly awayPlayers: OpenDoor['awayPlayers'];
  readonly primary: boolean;
  readonly decide: (decision: HomeDoorDeviceAction) => void;
}) {
  const inBattle = !lobby;
  const { requestId, word } = request;
  const reason = useId();
  const check = useId();
  const transfer = useId();
  const confirmation = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState('');
  // Only the server knows which guest seats can move. Clear a choice on
  // return, even if that player goes away again during the same request.
  const options = inBattle ? awayOptions(awayPlayers) : [];
  const player = options.find(({ value }) => value === picked);
  const blocked = inBattle && !options.length;
  if (picked && !player) setPicked('');
  const description =
    inBattle && !blocked
      ? `${check} ${reason} ${transfer}`
      : `${check} ${reason}`;
  const wordRef = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const wordVisible = () => {
    const node = wordRef.current;
    if (!node || node.checkVisibility?.({ visibilityProperty: true }) === false)
      return false;
    const rect = node.getBoundingClientRect();
    const view = node.closest('[data-battle-scroll]')?.getBoundingClientRect();
    return (
      rect.top >= Math.max(view?.top ?? 0, 0) &&
      rect.bottom <= Math.min(view?.bottom ?? innerHeight, innerHeight) &&
      rect.left >= Math.max(view?.left ?? 0, 0) &&
      rect.right <= Math.min(view?.right ?? innerWidth, innerWidth)
    );
  };
  useLayoutEffect(() => {
    const row = confirmation.current;
    if (!row || !picked) return;
    const body = row.closest('[data-battle-scroll]');
    if (body) {
      const view = body.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      if (box.top < view.top || box.bottom > view.bottom)
        body.scrollTop += box.top - view.top;
    }
    const update = () => setVisible(wordVisible());
    update();
    document.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(update, { threshold: 1 });
    if (wordRef.current) observer?.observe(wordRef.current);
    return () => {
      document.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
      observer?.disconnect();
    };
  }, [picked, word]);
  const decline = () => decide({ action: 'decline', requestId });
  const allow = () => {
    if (inBattle && (!player || !wordVisible())) return;
    decide({
      action: 'allow',
      requestId,
      ...(player && { playerId: player.value }),
    });
  };
  const destination = (
    <>
      <bdi>{request.displayName}’s</bdi>{' '}
      {request.kind === 'browser' ? 'browser' : 'MekStation'}
    </>
  );
  const identity = (
    <>
      <DeviceName {...request} />{' '}
      <strong
        ref={wordRef}
        data-testid="home-door-check-word"
        className="text-accent font-mono"
      >
        {word}
      </strong>
    </>
  );
  const group = {
    'data-testid': 'home-door-request',
    role: 'group',
    'aria-label': `Request from ${request.displayName}`,
  };
  if (lobby)
    return (
      <div
        {...group}
        className="grid min-w-0 grid-cols-1 gap-x-3 gap-y-1 pb-2 [overflow-wrap:anywhere] @lg:grid-cols-[19rem_auto] @lg:justify-start"
      >
        <div id={check} className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <div className="min-w-0">
            <h3 className="text-text-theme-primary font-semibold">
              Join Request
            </h3>
            <DeviceName {...request} />
          </div>
          <strong
            data-testid="home-door-check-word"
            className="text-accent text-section font-mono @lg:ml-auto"
          >
            {word}
          </strong>
          <p className="basis-full">
            Check both screens. Decline if the words differ.
          </p>
        </div>
        <div id={reason} className="col-span-full text-pretty">
          <p>
            This device can join this game and future lobbies without a code.
          </p>
        </div>
        <div className="flex items-center gap-2 @lg:col-start-2 @lg:row-start-1 @lg:mt-1 @lg:self-start">
          <lobby.Button
            variant="ghost"
            aria-describedby={check}
            onClick={decline}
          >
            Decline
          </lobby.Button>
          <lobby.Button
            variant={primary ? 'primary' : 'secondary'}
            className="min-w-24 max-sm:grow"
            aria-describedby={description}
            onClick={allow}
          >
            Allow
          </lobby.Button>
        </div>
      </div>
    );
  return (
    <div
      {...group}
      ref={confirmation}
      data-seat-confirmation=""
      className="min-w-0 px-2 text-sm leading-4 [overflow-wrap:anywhere]"
    >
      <h3 className="sr-only">Move Seat</h3>
      <div className="flex items-center gap-1">
        <div id={check} className="min-w-0 flex-1">
          {identity}
          {!blocked && <span className="block">Match both screens</span>}
        </div>
        <BattleAction
          icon="unavailable"
          label="Decline"
          tone="danger"
          aria-describedby={check}
          onClick={decline}
        />
        <BattleAction
          icon="check"
          label="Allow Seat Move"
          tone={primary ? 'primary' : undefined}
          disabled={!player || !visible}
          aria-describedby={description}
          onClick={allow}
        />
      </div>
      {options.length > 0 && (
        <BattleSelect
          label="Away Player"
          value={picked}
          onChange={(event) => setPicked(event.target.value)}
          options={[{ value: '', label: 'Choose Away Player' }, ...options]}
        />
      )}
      <p id={reason}>
        {blocked
          ? 'No guest is away. Decline or wait.'
          : 'Joins future lobbies without a code.'}
      </p>
      {!blocked && (
        <p id={transfer}>
          <span className="sr-only">
            {player ? (
              <>
                Allow moves <bdi>{player.label}’s</bdi> seat to {destination}
                .{' '}
              </>
            ) : (
              <>Choose an away player for {destination}.</>
            )}
          </span>
          {player && (
            <strong className="text-amber-200">
              The old device disconnects.
            </strong>
          )}
        </p>
      )}
    </div>
  );
}

export function HomeDoorDeviceRows({
  status: { requests = [], devices = [], awayPlayers },
  lobby,
  completed,
  onDecide,
}: {
  readonly status: OpenDoor;
  readonly lobby?: ILobbyDeviceControls;
  readonly completed?: boolean;
  readonly onDecide: (decision: HomeDoorDeviceAction) => Promise<unknown>;
}): React.ReactElement | null {
  const inBattle = !lobby;
  const [busy, setBusy] = useState(false);
  const forgetEffect = useId();
  if (!requests.length && !devices.length) return null;
  const numbers = duplicateNumbers(
    devices.map(({ kind, displayName }) => `${kind}:${displayName}`),
  );
  const decide = (decision: HomeDoorDeviceAction) => {
    setBusy(true);
    void onDecide(decision).finally(() => setBusy(false));
  };

  const primary = requests.length === 1;
  const Devices = lobby?.Disclosure ?? DoorDetails;
  const Group = inBattle ? BattleSection : 'div';
  return (
    <fieldset
      disabled={busy}
      className={`${inBattle ? '' : 'my-2 last:mb-0'} min-w-0 space-y-2`}
    >
      {requests.length > 0 && (
        <Group className="border-edge-box divide-edge-box @container divide-y border-b">
          {requests.map((request) => (
            <DeviceRequest
              key={request.requestId}
              request={request}
              lobby={lobby}
              awayPlayers={awayPlayers}
              primary={primary}
              decide={decide}
            />
          ))}
        </Group>
      )}
      {devices.length > 0 && (
        <Devices
          title="Remembered Devices"
          {...(lobby && {
            frame: 'line' as const,
            className: 'max-md:[&>summary]:min-h-11',
          })}
        >
          <ol>
            {devices.map((device, i) => {
              const number = numbers[i];
              const identity = `${forgetEffect}-device-${i}`;
              const label = `${device.displayName} · ${deviceKind(device.kind, number)}`;
              const describes = `${identity} ${forgetEffect}`;
              const forget = () =>
                decide({ action: 'forget', deviceId: device.deviceId });
              return (
                <li
                  data-testid="home-door-device"
                  key={device.deviceId}
                  aria-label={label}
                  className={`flex items-center gap-3 ${lobby ? 'pt-2' : ''}`}
                >
                  <div id={identity} className="min-w-0">
                    <DeviceName {...device} number={number} />
                    <p>Approved for future lobbies.</p>
                  </div>
                  {lobby ? (
                    <lobby.Button
                      variant="danger"
                      aria-describedby={describes}
                      aria-label={number ? `Forget ${label}` : undefined}
                      onClick={forget}
                    >
                      Forget
                    </lobby.Button>
                  ) : (
                    <BattleAction
                      icon="trash"
                      label={number ? `Forget ${label}` : 'Forget'}
                      tone="danger"
                      className="ml-auto"
                      aria-describedby={describes}
                      onClick={forget}
                    />
                  )}
                </li>
              );
            })}
          </ol>
          <p>
            {/* A friend's own MekStation that joined with a code cannot be tied
                to its device, so Forget does not promise to disconnect it. */}
            <span id={forgetEffect}>
              {inBattle
                ? `Forgotten devices may disconnect and must ask again. ${completed ? 'Close Guest Access' : 'Turn Off Network'} disconnects all.`
                : 'Forgotten devices may disconnect and must ask again or use a code. Turn Off Network disconnects all.'}
            </span>
          </p>
          {numbers.some(Boolean) && (
            <p>Matching devices are numbered in the order you allowed them.</p>
          )}
        </Devices>
      )}
    </fieldset>
  );
}
