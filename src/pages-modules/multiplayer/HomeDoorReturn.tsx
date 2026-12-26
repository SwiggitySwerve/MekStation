import { buttonClasses, Notice } from '@/components/ui';

/** A full request to the door, outside Next, for the code form or current game. */
export const HOME_DOOR_ENTRY = '/';

export function HomeDoorReturn({
  reason = 'refused',
}: {
  readonly reason?: 'ended' | 'waiting' | 'refused';
}): React.ReactElement {
  const ended = reason === 'ended';
  return (
    <div className="mx-auto max-w-2xl px-4 pt-4 md:pt-8">
      <Notice
        title={ended ? 'Lobby Ended' : 'Return to the Game'}
        asPageHeading
        tone={ended ? 'info' : 'warning'}
        action={
          <a href={HOME_DOOR_ENTRY} className={buttonClasses('primary')}>
            {ended ? 'Try Again' : 'Enter Code'}
          </a>
        }
      >
        <p>Ask the host to let you back in.</p>
        {reason === 'waiting' && <p>This page will keep trying.</p>}
      </Notice>
    </div>
  );
}
