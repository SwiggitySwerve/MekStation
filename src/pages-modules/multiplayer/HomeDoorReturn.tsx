import { buttonClasses, Notice } from '@/components/ui';
import { homeEntry } from '@/lib/multiplayer/homeDoorStatus';

/** A full request to the door, outside Next, for the code form or current game. */
export function navigateHomeEntry(href: string, mode?: 'replace'): void {
  if (mode === 'replace') window.location.replace(href);
  else window.location.assign(href);
}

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
        className="[&_h1]:text-text-theme-primary my-auto shrink-0 [&_h1]:text-xl"
        asPageHeading
        tone={reason === 'refused' ? 'warning' : 'info'}
        action={
          <a
            href={homeEntry(matchId)}
            className={`${buttonClasses(reason === 'refused' ? 'primary' : 'secondary')} w-full`}
          >
            {reason === 'ended' ? 'Retry Joining' : 'Enter Code'}
          </a>
        }
      >
        {waiting && (
          <>
            <p>Leave this page open to reconnect automatically.</p>
            <p className="mt-3">Got a new code from the host?</p>
          </>
        )}
        {reason === 'refused' && (
          <>
            <p>Ask the host to let you back in.</p>
            <p>Use the code under Home Network.</p>
          </>
        )}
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
