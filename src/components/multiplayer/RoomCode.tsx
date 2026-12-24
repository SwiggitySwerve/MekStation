import { useRef, useState } from 'react';

import { Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

const COPIED_MS = 1500;

/** The code a host sends to the other players, with a button that copies it. */
export function RoomCode({
  code,
  note,
}: {
  readonly code: string;
  /** What the code is for, while it still matters. */
  readonly note?: string;
}): React.ReactElement {
  const text = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<'idle' | 'copied' | 'selected'>('idle');

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setState('copied');
      window.setTimeout(() => setState('idle'), COPIED_MS);
    } catch {
      // Browsers offer no clipboard on a plain http address, which is how
      // others reach a game on the local network. Select it for them instead.
      if (text.current) window.getSelection()?.selectAllChildren(text.current);
      setState('selected');
    }
  };

  return (
    <div data-menu-avoid>
      <p className="text-text-theme-secondary text-sm">Room Code</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          ref={text}
          data-testid="room-code"
          className="text-text-theme-primary font-mono text-2xl font-bold tracking-widest select-all"
        >
          {code}
        </span>
        <Button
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
      {note && (
        <p className="text-text-theme-secondary mt-1 max-w-sm text-sm text-pretty">
          {note}
        </p>
      )}
      <p role="status" className="text-text-theme-secondary text-xs">
        {state === 'selected' && 'The code is selected. Copy it by hand.'}
      </p>
    </div>
  );
}
