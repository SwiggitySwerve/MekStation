import { Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

import { useCopyText } from './useCopyText';

/** The code a host sends to the other players, with a button that copies it. */
export function RoomCode({
  code,
  note,
  primary = false,
}: {
  readonly code: string;
  /** What the code is for, while it still matters. */
  readonly note?: React.ReactNode;
  readonly primary?: boolean;
}): React.ReactElement {
  const { text, state, copy } = useCopyText(code);
  return (
    <div data-menu-avoid>
      {note && (
        <p className="text-text-theme-secondary mb-2 max-w-sm text-sm text-pretty">
          {note}
        </p>
      )}
      <p className="text-text-theme-secondary text-sm">Room Code</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          ref={text}
          data-testid="room-code"
          className="text-text-theme-primary text-section font-mono tracking-widest select-all"
        >
          {code}
        </span>
        <Button
          variant={primary ? 'primary' : 'secondary'}
          onClick={() => void copy()}
          leftIcon={
            <AppIcon
              name={state === 'copied' ? 'check' : 'copy'}
              size="inline"
              aria-hidden="true"
            />
          }
        >
          {state === 'copied' ? 'Copied' : 'Copy Code'}
        </Button>
      </div>
      <p role="status" className="text-text-theme-secondary text-xs">
        {state === 'selected' && 'The code is selected. Copy it by hand.'}
      </p>
    </div>
  );
}
