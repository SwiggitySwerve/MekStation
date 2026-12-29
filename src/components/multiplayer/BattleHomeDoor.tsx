/** Home access on a running board. The lobby retains its own invitation and QR code. */
import { useContext, useId, useRef } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { HOME_DOOR_LINGER_MINUTES } from '@/lib/multiplayer/homeDoorStatus';

import { BattleSelect } from '../gameplay/compactBattle/BattleFields';
import {
  BattleAction,
  BattleMessage,
  BattleRow,
  BattleSection,
  BattleWindow,
} from '../gameplay/compactBattle/BattleWindow';
import { BattleCopy } from './BattleCopy';
import { DoorDetails, HomeDoorDeviceRows } from './HomeDoorDeviceRows';
import { homeNetworkChoices } from './homeNetworkChoices';
import { MenuOutlet, PauseRecoveryHost } from './NetworkedMenuOutlet';
import {
  homeDoorProps,
  useHomeDoorPanel,
  type IHomeDoorControlProps,
  type IHomeDoorPanelProps,
} from './useHomeDoorPanel';

interface IDoorPlacement {
  /** Keep listening for seat requests while the substitute plays with Details closed. */
  readonly detailsHost?: HTMLElement | null;
}

export function BattleHomeDoor({
  detailsHost,
  ...props
}: IHomeDoorControlProps & IDoorPlacement): React.ReactElement | null {
  const panel = homeDoorProps(props);
  return panel && <BattleHomeDoorPanel {...panel} detailsHost={detailsHost} />;
}

export function BattleHomeDoorPanel(
  props: IHomeDoorPanelProps & IDoorPlacement,
): React.ReactElement | null {
  const door = useHomeDoorPanel(props);
  const recovery = useContext(PauseRecoveryHost);
  const choiceId = useId();
  const invitationBlock = useRef<HTMLDivElement>(null);
  if (!door) return null;
  const { friendAway, completed, waiting, detailsHost } = props;
  const {
    open,
    elsewhere,
    addresses,
    address,
    setPicked,
    error,
    forgotten,
    reasonId,
    connectionId,
    designsId,
    designWarning,
    designs,
    post,
    pending,
    guests,
    invitation,
  } = door;
  const message = error ? (
    <BattleMessage priority="recovery" role="alert">
      <AppIcon name="warning" size="inline" />
      <span>{error}</span>
    </BattleMessage>
  ) : null;
  if (!open && (!friendAway || completed)) return message;
  const title = open ? 'Home Network' : 'Help Friends Rejoin';
  const stop = (
    <BattleAction
      label={completed ? 'Close Guest Access' : 'Turn Off Network'}
      icon="power"
      tone="danger"
      aria-describedby={[
        connectionId,
        !completed && reasonId,
        designs > 0 && designsId,
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={door.stop}
    />
  );
  const needsChoice = waiting && addresses.length > 1 && !address;
  const description =
    [
      waiting && elsewhere && connectionId,
      needsChoice && choiceId,
      (waiting || !address) && reasonId,
    ]
      .filter(Boolean)
      .join(' ') || undefined;
  const advice = (!friendAway || waiting) && (
    <p>Friends rejoin in the same browser.</p>
  );
  const closedStatus = (
    <span className="font-normal text-amber-200">
      {elsewhere ? 'Closed for This Game' : 'Home Network Closed'}
    </span>
  );
  const statusLine = (
    <MenuOutlet host={recovery?.status}>{closedStatus}</MenuOutlet>
  );
  const reopen = (
    <>
      {elsewhere && (
        <BattleRow>
          <span id={connectionId}>
            Your home network connection is still open for another game. Letting
            a friend join here closes it there.
          </span>
        </BattleRow>
      )}
      {waiting && addresses.length > 0 && (
        <span className="sr-only">Reopen the network for other devices.</span>
      )}
      <BattleRow>
        {addresses.length === 0 ? (
          <span id={reasonId}>This computer has no home network address.</span>
        ) : addresses.length > 1 ? (
          <BattleSelect
            label="Network"
            hideLabel
            value={address}
            onChange={(event) => setPicked(event.target.value)}
            options={[
              { value: '', label: 'Choose Network' },
              ...homeNetworkChoices(addresses),
            ]}
          />
        ) : waiting ? (
          <span className="leading-4">
            {statusLine}
            <span className="block">
              Network Address <strong>{address}</strong>
            </span>
          </span>
        ) : (
          <span>{address}</span>
        )}
        <BattleAction
          label="Let Friends Back In"
          icon="network"
          tone={waiting ? 'primary' : undefined}
          disabled={!address}
          aria-describedby={description}
          onClick={() => void post({ address })}
        />
      </BattleRow>
      {needsChoice && (
        <BattleRow id={choiceId}>
          Choose the network your friends use.
        </BattleRow>
      )}
      {waiting && addresses.length > 0 ? (
        <div className="pt-2">
          <DoorDetails title="Network Help">
            <p id={reasonId}>
              {address && 'Check that your friends use this network. '}
              You’ll get a new code if they need one.
            </p>
            {advice}
          </DoorDetails>
        </div>
      ) : (
        addresses.length > 1 &&
        !address && (
          <BattleRow id={reasonId}>
            Choose a home network to get a new code.
          </BattleRow>
        )
      )}
    </>
  );
  const requestOnly = pending && recovery?.attention != null;
  const devices = open && (
    <HomeDoorDeviceRows
      status={
        completed
          ? { ...open, requests: [] }
          : requestOnly
            ? { ...open, devices: [] }
            : open
      }
      completed={completed}
      onDecide={post}
    />
  );
  const content = (
    <BattleSection
      role="region"
      ref={pending ? recovery?.setRequestPanel : undefined}
      data-testid="home-door-control"
      data-whole-actions={open && (!waiting || pending) ? '' : undefined}
      data-network-recovery={waiting && (!open || pending) ? '' : undefined}
      data-match-actions=""
      aria-label={title}
      className="w-full text-left text-sm [overflow-wrap:anywhere]"
    >
      {recovery && (
        <MenuOutlet host={recovery.attention}>
          {pending && !completed && (
            <span className="sr-only">Seat Request</span>
          )}
          {error && <span>Network error</span>}
        </MenuOutlet>
      )}
      {open && forgotten.name && (
        <BattleRow role="status">
          <AppIcon name="check-circle" size="inline" />
          <span>Forgot a device for {forgotten.name}. It must ask again.</span>
        </BattleRow>
      )}
      {open ? (
        completed ? (
          <>
            <BattleRow>
              <span id={connectionId}>
                <strong className="text-emerald-300">
                  Guest access <span className="sr-only">is </span>open.
                </strong>{' '}
                {designs ? 'Battle access closes' : 'Closes'}{' '}
                <span className="sr-only">automatically </span>about{' '}
                {HOME_DOOR_LINGER_MINUTES} minutes after battle.{' '}
                {designs > 0 && 'Shared designs stay available.'}
              </span>
              {stop}
            </BattleRow>
            {designWarning && <BattleRow>{designWarning}</BattleRow>}
            {devices}
          </>
        ) : (
          <>
            {pending && devices}
            {!requestOnly && (
              <>
                <BattleRow className="flex-wrap">
                  <div id={connectionId} className="flex items-baseline gap-2">
                    <h2 className="font-semibold">{title}</h2>
                    <span className="text-emerald-300">Open</span>
                  </div>
                  {guests}
                </BattleRow>
                {friendAway && advice && <BattleRow>{advice}</BattleRow>}
                <DoorDetails
                  title="Invitation for Other Devices"
                  reveal={invitationBlock}
                >
                  <div
                    ref={invitationBlock}
                    data-home-invitation=""
                    className="flex flex-wrap items-center"
                  >
                    <BattleCopy
                      label="Copy Invitation"
                      value={open.url + '\n' + open.code}
                    >
                      {invitation}
                    </BattleCopy>
                  </div>
                  {!friendAway && advice}
                  <p>
                    {pending
                      ? 'A code opens a lobby. Only the host can move a seat.'
                      : 'Share the address and code only if asked.'}
                  </p>
                </DoorDetails>
                {!pending && devices}
                <BattleRow>
                  <span>
                    <span id={reasonId}>Disconnects home network guests.</span>{' '}
                    {designWarning}
                  </span>
                  {stop}
                </BattleRow>
              </>
            )}
          </>
        )
      ) : waiting ? (
        <>
          <h2 className="sr-only">{title}</h2>
          {addresses.length !== 1 && <BattleRow>{statusLine}</BattleRow>}
          {reopen}
        </>
      ) : (
        <DoorDetails
          title={
            <>
              {title} {closedStatus}
            </>
          }
        >
          {reopen}
        </DoorDetails>
      )}
      {message}
    </BattleSection>
  );
  // A request or failure still needs the host's attention during play.
  // Otherwise rejoin help belongs in the existing Match Details pane.
  if (detailsHost !== undefined && (detailsHost || (!pending && !error)))
    return <MenuOutlet host={detailsHost}>{content}</MenuOutlet>;
  // A paused match or an open menu already owns the outer glass and scroll.
  if (waiting || (!friendAway && !completed))
    return (
      <MenuOutlet
        host={
          waiting && pending
            ? recovery?.request
            : waiting && !open
              ? recovery?.tools
              : undefined
        }
      >
        {content}
      </MenuOutlet>
    );
  return (
    <BattleWindow
      at="round"
      data-battle-scroll
      className="max-h-[25dvh] shrink-0 overflow-y-auto overscroll-contain"
    >
      {content}
    </BattleWindow>
  );
}
