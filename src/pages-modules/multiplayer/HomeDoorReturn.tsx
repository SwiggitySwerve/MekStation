import { buttonClasses, Notice } from '@/components/ui';
import { homeEntry } from '@/lib/multiplayer/homeDoorStatus';

/** A full request to the door, outside Next, for the code form or current game. */
export const HOME_DOOR_ENTRY = '/';

const titles = {
  waiting: 'Waiting for the Host',
  refused: 'Invitation Needed',
  ended: 'Lobby Ended',
};

export function HomeDoorReturn({
  reason = 'refused',
  matchId,
}: {
  readonly reason?: 'ended' | 'waiting' | 'refused';
  readonly matchId?: string;
}): React.ReactElement {
  const waiting = reason === 'waiting';
  return (
    <div className="mx-auto flex h-full max-w-md flex-col overflow-y-auto p-4">
      <Notice
        title={titles[reason]}
        className="my-auto shrink-0"
        asPageHeading
        tone={reason === 'refused' ? 'warning' : 'info'}
        action={
          <a
            href={homeEntry(matchId)}
            className={`${buttonClasses(waiting ? 'secondary' : 'primary')} w-full`}
          >
            {reason === 'ended' ? 'Try Again' : 'Enter Code'}
          </a>
        }
      >
        {waiting && (
          <p>
            Keep this page open. It will keep trying to reconnect. Only enter a
            code if the host gives you one.
          </p>
        )}
        {reason === 'refused' && (
          <>
            <p>Ask the host to let you back in.</p>
            <p>Enter the code under Home Network on their screen.</p>
          </>
        )}
        {reason === 'ended' && (
          <p>
            Try again when the host opens a new lobby. If you can’t join, ask
            the host for a new link.
          </p>
        )}
      </Notice>
    </div>
  );
}
