import { buttonClasses, Notice } from '@/components/ui';
import { homeEntry } from '@/lib/multiplayer/homeDoorStatus';
import { isValidUUID } from '@/utils/uuid';

import { readLaunchedMatchId } from './multiplayerAuthTokenStore';

/** A full request to the door, outside Next, for the code form or current game. */
export function navigateHomeEntry(href: string, mode?: 'replace'): void {
  if (mode === 'replace') window.location.replace(href);
  else window.location.assign(href);
}

/**
 * What a guest can do when the door does not take this page back. The door
 * gives no reason, so the text covers a seat that moved to another device, a
 * forgotten device and a host who opened another game.
 */
export function HomeDoorReturn({
  reason = 'refused',
  matchId,
  roomCode,
}: {
  readonly reason?: 'ended' | 'waiting' | 'refused';
  readonly matchId?: string;
  /** The page's own room. A running battle goes by its match id. */
  readonly roomCode?: string;
}): React.ReactElement {
  const refused = reason === 'refused';
  const inBattle =
    !!roomCode && (isValidUUID(roomCode) || !!readLaunchedMatchId(roomCode));
  const title = {
    waiting: 'Waiting for the Host',
    refused: inBattle ? 'No Seat on This Device' : 'Join Again',
    ended: 'Lobby Ended',
  }[reason];
  return (
    <div className="mx-auto flex h-full max-w-md flex-col overflow-y-auto p-4">
      <Notice
        title={title}
        className="[&_h1]:text-text-theme-primary my-auto shrink-0 [&_h1]:text-xl"
        asPageHeading
        tone={refused ? 'warning' : 'info'}
        action={
          <a
            href={homeEntry(matchId)}
            className={`${buttonClasses(refused ? 'primary' : 'secondary')} w-full`}
          >
            {reason === 'ended'
              ? 'Retry Joining'
              : inBattle
                ? 'Ask to Join'
                : 'Back to Join Options'}
          </a>
        }
      >
        {reason === 'waiting' && (
          <>
            <p>Leave this page open to reconnect automatically.</p>
            <p className="mt-3">
              {inBattle
                ? 'Is the host back, but this page still waits? Then ask to join again.'
                : 'Got a new invitation code from the host?'}
            </p>
          </>
        )}
        {refused &&
          (inBattle ? (
            <div className="space-y-2">
              <p>Did your seat move to another device? Keep playing there.</p>
              <p>
                To play here, choose Ask to Join. The host can move your seat to
                this device once no other device uses it.
              </p>
              <p>
                An invitation code can’t restore your seat. If the battle is
                over, you can close this tab.
              </p>
            </div>
          ) : (
            <p>
              This device is no longer in the host’s game. Choose Ask to Join,
              or use a new invitation code from the host. You join as a new
              player.
            </p>
          ))}
        {reason === 'ended' && (
          <p>
            Wait for the host to open a new lobby. If you still can’t join, ask
            the host for a new link.
          </p>
        )}
      </Notice>
    </div>
  );
}
