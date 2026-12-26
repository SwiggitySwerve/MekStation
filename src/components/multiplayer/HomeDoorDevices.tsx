/** The host checks the word with the friend before allowing their device. */
import { useId, useState } from 'react';

import type {
  HomeDoorDeviceAction,
  IHomeDoorAwayPlayer,
  IHomeDoorDevice,
  IHomeDoorRequest,
  IHomeDoorStatus,
} from '@/lib/multiplayer/homeDoorStatus';

import { Button, Disclosure, Select } from '@/components/ui';
import { duplicateNumbers } from '@/lib/multiplayer/homeDoorStatus';
import { playerLabel } from '@/lib/multiplayer/playerLabel';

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

function DeviceRequest({
  request,
  inBattle,
  awayPlayers = [],
  primary,
  decide,
}: {
  readonly request: IHomeDoorRequest;
  readonly inBattle: boolean;
  readonly awayPlayers: OpenDoor['awayPlayers'];
  readonly primary: boolean;
  readonly decide: (decision: HomeDoorDeviceAction) => void;
}) {
  const { requestId, word } = request;
  const reason = useId();
  const check = useId();
  const [picked, setPicked] = useState('');
  // Only the server knows which guest seats can move. Clear a choice on
  // return, even if that player goes away again during the same request.
  const options = inBattle ? awayOptions(awayPlayers) : [];
  const player = options.find(({ value }) => value === picked);
  const blocked = inBattle && !options.length;
  if (picked && !player) setPicked('');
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
      className={`min-w-0 [overflow-wrap:anywhere] ${inBattle ? 'flex flex-wrap items-center gap-2 py-2 first:pt-0' : 'grid grid-cols-1 gap-x-3 gap-y-1 pb-2 @lg:grid-cols-[19rem_auto] @lg:justify-start'}`}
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
            className={`text-accent font-mono text-2xl ${inBattle ? '' : '@lg:ml-auto'}`}
          >
            {word}
          </strong>
          {!blocked && (
            <p className="basis-full">
              Check both screens. Decline if the words differ.
            </p>
          )}
        </div>
        {options.length > 0 && (
          <Select
            label="Away Player"
            variant="compact"
            placeholder="Choose Away Player"
            value={picked}
            onChange={(event) => setPicked(event.target.value)}
            options={options}
          />
        )}
        <div id={reason} className="col-span-full space-y-1 text-pretty">
          {blocked ? (
            <p>No guest is away. Decline or wait.</p>
          ) : (
            <>
              <p>
                {inBattle
                  ? 'This device can join future lobbies without a code.'
                  : 'This device can join this game and future lobbies without a code.'}
              </p>
              {inBattle && (
                <p className="text-text-theme-primary">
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
            </>
          )}
        </div>
      </div>
      <div
        className={`flex items-center gap-2 ${inBattle ? 'ml-auto max-sm:w-full' : '@lg:col-start-2 @lg:row-start-1 @lg:mt-1 @lg:self-start'}`}
      >
        <Button
          variant={blocked ? 'secondary' : 'ghost'}
          aria-describedby={check}
          onClick={() => decide({ action: 'decline', requestId })}
        >
          Decline
        </Button>
        <Button
          variant={primary ? 'primary' : 'secondary'}
          className="min-w-24 max-sm:grow"
          disabled={inBattle && !player}
          aria-describedby={`${check} ${reason}`}
          onClick={() => {
            if (inBattle && !player) return;
            decide({
              action: 'allow',
              requestId,
              ...(player && { playerId: player.value }),
            });
          }}
        >
          {inBattle ? 'Allow Seat Move' : 'Allow'}
        </Button>
      </div>
    </div>
  );
}

export function HomeDoorDevices({
  status: { requests = [], devices = [], awayPlayers },
  inBattle,
  onDecide,
}: {
  readonly status: OpenDoor;
  readonly inBattle: boolean;
  readonly onDecide: (decision: HomeDoorDeviceAction) => Promise<unknown>;
}): React.ReactElement | null {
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
  return (
    <fieldset
      disabled={busy}
      className={`${inBattle ? 'mb-1' : 'my-2 last:mb-0'} min-w-0 space-y-2 max-md:[&_button]:scroll-mb-36`}
    >
      {requests.length > 0 && (
        <div className="border-border-theme divide-border-theme @container divide-y border-b">
          {requests.map((request) => (
            <DeviceRequest
              key={request.requestId}
              request={request}
              inBattle={inBattle}
              awayPlayers={awayPlayers}
              primary={primary}
              decide={decide}
            />
          ))}
        </div>
      )}
      {devices.length > 0 && (
        <Disclosure
          title="Remembered Devices"
          className="border-border-theme-subtle rounded border max-md:[&>summary]:min-h-11"
        >
          <p>
            {/* The status has no link from a device to a player, and a name is
                not proof of one. */}
            <span>
              This list shows approvals. Home Network shows who is connected.
            </span>{' '}
            <span id={forgetEffect}>
              Forget disconnects this device if in use.{' '}
              {inBattle
                ? 'It needs your approval to rejoin this battle.'
                : 'It needs approval or a code to join again.'}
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
              return (
                <li
                  data-testid="home-door-device"
                  key={device.deviceId}
                  aria-label={label}
                  className="flex items-center gap-3 pt-2 max-md:scroll-mb-44"
                >
                  <div id={identity} className="min-w-0">
                    <DeviceName {...device} number={number} />
                    <p>Approved for future lobbies.</p>
                  </div>
                  <Button
                    variant="danger"
                    aria-describedby={`${identity} ${forgetEffect}`}
                    aria-label={number ? `Forget ${label}` : undefined}
                    onClick={() =>
                      decide({ action: 'forget', deviceId: device.deviceId })
                    }
                  >
                    Forget
                  </Button>
                </li>
              );
            })}
          </ol>
        </Disclosure>
      )}
    </fieldset>
  );
}
