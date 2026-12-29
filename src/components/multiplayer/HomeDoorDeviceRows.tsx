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
        const group = reveal?.current;
        if (!event.currentTarget.open || !group) return;
        // Scroll only Match Details. Leave the pause and the page in place.
        const body = group.closest<HTMLElement>(
          '[data-battle-panel="details"] [data-battle-scroll]',
        );
        if (!body) return;
        const view = body.getBoundingClientRect();
        const invitation = group.getBoundingClientRect();
        if (invitation.bottom > view.bottom)
          body.scrollTop += invitation.top - view.top;
      }}
    >
      <summary className="min-h-11 cursor-pointer px-2 py-3 text-sm font-semibold">
        {title}
      </summary>
      <div className="px-2 pb-1">{children}</div>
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
  useLayoutEffect(() => {
    const decision = confirmation.current;
    const body = decision?.closest<HTMLElement>('[data-battle-scroll]');
    if (!picked || !decision || !body) return;
    // Only scroll the list. Scrolling the page can push the pause heading off
    // screen. Include the verification and seat picker when both answers fit.
    const view = body.getBoundingClientRect();
    const { top, bottom } = decision.getBoundingClientRect();
    const rows = decision.parentElement!.querySelectorAll(
      '[data-seat-check], label',
    );
    const first = Array.from(
      rows,
      (row) => row.getBoundingClientRect().top,
    ).find((y) => bottom - y <= view.height + 1);
    body.scrollTop += (first ?? top) - view.top;
  }, [picked]);
  const decline = () => decide({ action: 'decline', requestId });
  const allow = () => {
    if (inBattle && !player) return;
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
  return (
    <div
      data-testid="home-door-request"
      role="group"
      aria-label={`Request from ${request.displayName}`}
      className={`min-w-0 [overflow-wrap:anywhere] ${inBattle ? 'flex flex-wrap items-center gap-x-2 px-2 py-1' : 'grid grid-cols-1 gap-x-3 gap-y-1 pb-2 @lg:grid-cols-[19rem_auto] @lg:justify-start'}`}
    >
      <div
        className={
          inBattle ? 'max-w-sm min-w-0 flex-1 basis-80 space-y-1' : 'contents'
        }
      >
        <div id={check} className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <div className="min-w-0">
            <h3 className="text-text-theme-primary font-semibold">
              {inBattle ? 'Move Seat' : 'Join Request'}
            </h3>
            <DeviceName {...request} />
          </div>
          <strong
            data-testid="home-door-check-word"
            className={`text-accent text-section font-mono ${inBattle ? '' : '@lg:ml-auto'}`}
          >
            {word}
          </strong>
          {!blocked && (
            <p
              data-seat-check={inBattle ? '' : undefined}
              className="basis-full"
            >
              Check both screens. Decline if the words differ.
            </p>
          )}
        </div>
        {options.length > 0 && (
          <BattleSelect
            label="Away Player"
            value={picked}
            onChange={(event) => setPicked(event.target.value)}
            options={[{ value: '', label: 'Choose Away Player' }, ...options]}
          />
        )}
        <div id={reason} className="col-span-full text-pretty">
          <p>
            {blocked
              ? 'No guest is away. Decline or wait.'
              : inBattle
                ? 'This device can join future lobbies without a code.'
                : 'This device can join this game and future lobbies without a code.'}
          </p>
        </div>
      </div>
      <div
        ref={confirmation}
        data-seat-confirmation={inBattle ? '' : undefined}
        className={
          inBattle
            ? 'flex w-full flex-col gap-1 pt-1 pb-2'
            : 'flex items-center gap-2 @lg:col-start-2 @lg:row-start-1 @lg:mt-1 @lg:self-start'
        }
      >
        {lobby ? (
          <>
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
          </>
        ) : (
          <>
            {!blocked && (
              <p id={transfer} className="text-text-theme-primary text-pretty">
                {player ? (
                  <>
                    Allow moves{' '}
                    <bdi className="font-semibold">{player.label}’s</bdi> seat
                    to {destination}.{' '}
                    <strong className="block text-amber-200">
                      The old device disconnects.
                    </strong>
                  </>
                ) : (
                  <>Choose an away player for {destination}.</>
                )}
              </p>
            )}
            <div className="ml-auto flex items-center gap-2">
              <BattleAction
                icon="close"
                label="Decline"
                aria-describedby={check}
                onClick={decline}
              />
              <BattleAction
                icon="check"
                label="Allow Seat Move"
                tone={primary ? 'primary' : undefined}
                disabled={!player}
                aria-describedby={description}
                onClick={allow}
              />
            </div>
          </>
        )}
      </div>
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
      className={`${inBattle ? 'mb-1' : 'my-2 last:mb-0'} min-w-0 space-y-2`}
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
          <p>
            {/* A friend's own MekStation that joined with a code cannot be tied
                to its device, so Forget does not promise to disconnect it. */}
            <span id={forgetEffect}>
              {inBattle
                ? `Forgotten devices may disconnect and must ask again. ${completed ? 'Close Guest Access' : 'Turn Off Network'} disconnects all.`
                : 'Forgotten devices may disconnect and must ask again or use a code. Turn Off disconnects all.'}
            </span>
          </p>
          {numbers.some(Boolean) && (
            <p>Matching devices are numbered in the order you allowed them.</p>
          )}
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
                  className="flex items-center gap-3 pt-2"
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
        </Devices>
      )}
    </fieldset>
  );
}
