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
  decide,
}: {
  readonly request: IHomeDoorRequest;
  readonly inBattle: boolean;
  readonly awayPlayers: OpenDoor['awayPlayers'];
  readonly decide: (decision: HomeDoorDeviceAction) => void;
}) {
  const { requestId, word } = request;
  const reason = useId();
  const [picked, setPicked] = useState('');
  // Only the server knows which guest seats can move. Clear a choice on
  // return, even if that player goes away again during the same request.
  const player =
    inBattle && awayPlayers.find(({ playerId }) => playerId === picked);
  if (picked && !player) setPicked('');
  return (
    <div
      data-testid="home-door-request"
      role="group"
      aria-label={`Request from ${request.displayName}`}
      className="flex flex-wrap items-center gap-2 py-1"
    >
      <div className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-x-3">
        <DeviceName {...request} />
        <strong
          data-testid="home-door-check-word"
          className="text-text-theme-primary font-mono text-base"
        >
          {word}
        </strong>
      </div>
      {inBattle &&
        (awayPlayers.length ? (
          <div className="w-48 max-w-full">
            <Select
              id={reason}
              variant="compact"
              aria-label="Away Player"
              placeholder="Choose Away Player"
              value={picked}
              onChange={(event) => setPicked(event.target.value)}
              options={awayOptions(awayPlayers)}
            />
          </div>
        ) : (
          <span id={reason}>No guest is away.</span>
        ))}
      <div className="ml-auto flex items-center gap-2">
        <Button
          variant="ghost"
          onClick={() => decide({ action: 'decline', requestId })}
        >
          Decline
        </Button>
        <Button
          disabled={inBattle && !player}
          aria-describedby={inBattle && !player ? reason : undefined}
          onClick={() => {
            if (inBattle && !player) return;
            decide({
              action: 'allow',
              requestId,
              ...(player && { playerId: player.playerId }),
            });
          }}
        >
          Allow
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
  if (!requests.length && !devices.length) return null;
  const numbers = duplicateNumbers(
    devices.map(({ kind, displayName }) => `${kind}:${displayName}`),
  );
  const decide = (decision: HomeDoorDeviceAction) => {
    setBusy(true);
    void onDecide(decision).finally(() => setBusy(false));
  };

  return (
    <fieldset disabled={busy} className="mt-2 min-w-0 space-y-1">
      {requests.length > 0 && (
        <div className="border-border-theme border-t pt-2">
          <p>
            Check that both screens show the same word. Allow remembers this
            device.
            {inBattle && ' Moving a seat disconnects the old device.'}
          </p>
          <div className="divide-border-theme divide-y">
            {requests.map((request) => (
              <DeviceRequest
                key={request.requestId}
                request={request}
                inBattle={inBattle}
                awayPlayers={awayPlayers}
                decide={decide}
              />
            ))}
          </div>
        </div>
      )}
      {devices.length > 0 && (
        <Disclosure title="Remembered Devices">
          <p>
            Forget disconnects the device. It will need permission to join
            again.
          </p>
          {numbers.some(Boolean) && (
            <p>Matching devices are numbered in the order you allowed them.</p>
          )}
          <ol>
            {devices.map((device, i) => {
              const number = numbers[i];
              const label = `${device.displayName} · ${deviceKind(device.kind, number)}`;
              return (
                <li
                  data-testid="home-door-device"
                  key={device.deviceId}
                  aria-label={label}
                  className="flex items-center justify-between gap-2 pt-2"
                >
                  <DeviceName {...device} number={number} />
                  <Button
                    variant="danger"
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
