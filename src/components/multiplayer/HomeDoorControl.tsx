/**
 * The host's control for letting a friend on another computer at home join
 * this battle or co-op campaign: the address and code to read out or scan, who
 * is connected, and Turn Off. It talks to `/api/multiplayer/home-door`, which
 * only answers this computer.
 */
import { Fragment, useRef } from 'react';

import { Button, Notice } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { scanLink } from '@/lib/multiplayer/homeDoorStatus';

import { BattleHomeDoorPanel } from './BattleHomeDoor';
import { HomeDoorDevices } from './HomeDoorDevices';
import { HomeNetworkSelect } from './HomeNetworkSelect';
import { PictureCode } from './PictureCode';
import {
  homeDoorProps,
  useHomeDoorPanel,
  type IHomeDoorControlProps,
  type IHomeDoorPanelProps,
} from './useHomeDoorPanel';

export type { IHomeDoorControlProps } from './useHomeDoorPanel';

export function HomeDoorControl(
  props: IHomeDoorControlProps,
): React.ReactElement | null {
  const panel = homeDoorProps(props);
  return panel && <HomeDoorPanel {...panel} />;
}

export function HomeDoorPanel(
  props: IHomeDoorPanelProps,
): React.ReactElement | null {
  return props.inBattle ? (
    <BattleHomeDoorPanel {...props} />
  ) : (
    <LobbyHomeDoor {...props} />
  );
}

function LobbyHomeDoor(props: IHomeDoorPanelProps): React.ReactElement | null {
  const panel = useRef<HTMLElement>(null);
  const door = useHomeDoorPanel(props);
  if (!door) return null;
  const {
    addresses,
    status,
    open,
    elsewhere,
    pending,
    invitation,
    guests,
    designWarning,
    reasonId,
    address,
    picked,
    setPicked,
    error,
    forgotten,
    post,
  } = door;
  const { seatsFull, inCampaign } = props;
  const folded = seatsFull && !status.open && !error;
  const title = 'Home Network';
  // Shut or open, it looks like the campaign panels around it.
  const Heading = inCampaign ? 'h3' : 'h2';
  const box = folded
    ? 'bg-surface-deep rounded-control max-w-full shrink-0'
    : inCampaign
      ? 'bg-surface-base/50 rounded-box min-w-0 flex-1 basis-80 p-4'
      : 'bg-surface-deep rounded-box w-full shrink-0 p-4';
  const stop = (
    <Button variant="secondary" className="shrink-0" onClick={door.stop}>
      Turn Off
    </Button>
  );
  const devices = open && (
    <HomeDoorDevices
      key="devices"
      status={open}
      inBattle={false}
      onDecide={post}
    />
  );
  const content = (
    <Fragment key="sharing">
      {open && forgotten.name && (
        <Notice tone="success" className="my-2">
          Forgot a device for {forgotten.name}. It must ask again or use a code.
        </Notice>
      )}
      <p className={inCampaign ? 'mt-1 mb-3' : 'mb-1'}>
        {open && open.requests
          ? 'Guests on this network can ask to join or use a code.'
          : 'Only people on your home network can join.'}
      </p>
      {open ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-left">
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
                {!seatsFull && open.guests.length === 0 && (
                  <Disclosure
                    title="Network Help"
                    className="open:basis-full [&>div]:px-0 [&>summary]:px-1"
                  >
                    If the address does not open on the other device, let
                    MekStation (port {open.port}) through this computer’s
                    firewall.
                  </Disclosure>
                )}
              </div>
            </div>
            <figure className="flex shrink-0 flex-col items-center gap-1">
              <PictureCode
                text={scanLink(open.url, open.code, open.matchId)}
                label="Picture code with the address and the code"
              />
              <figcaption className="text-xs">Scan to join.</figcaption>
            </figure>
          </div>

          {designWarning}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {elsewhere && (
            <span className="basis-full">
              Your home network connection is still open for another game.
              Letting a friend join here closes it there.
            </span>
          )}
          <HomeNetworkSelect
            addresses={addresses}
            picked={picked}
            onPick={setPicked}
            inRow
            unavailableId={reasonId}
          />
          <Button
            variant="secondary"
            className={inCampaign ? 'max-sm:w-full' : ''}
            disabled={address === ''}
            aria-describedby={!address ? reasonId : undefined}
            onClick={() => void post({ address })}
          >
            Let a Friend Join
          </Button>
          {addresses.length > 1 && !address && (
            <span id={reasonId}>Choose a home network to get a new code.</span>
          )}
        </div>
      )}
    </Fragment>
  );
  return (
    <section
      ref={panel}
      data-testid="home-door-control"
      aria-label={title}
      className={`border-edge-box text-text-theme-secondary border text-sm ${box}`}
    >
      <div className="min-w-0">
        {!folded && (
          <Heading
            className={`text-text-theme-primary ${inCampaign ? 'text-card' : 'font-semibold'}`}
          >
            {title}
          </Heading>
        )}
        {folded ? (
          <Disclosure
            title={title}
            className="rounded-control"
            onOpenChange={(open) => {
              if (open) panel.current?.scrollIntoView?.({ block: 'center' });
            }}
          >
            {content}
          </Disclosure>
        ) : pending ? (
          [devices, content]
        ) : (
          [content, devices]
        )}
        <Notice className="mt-2">{error}</Notice>
      </div>
    </section>
  );
}
