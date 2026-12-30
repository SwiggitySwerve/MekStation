import React from 'react';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

interface IPlaybackAction {
  readonly label: string;
  readonly run: () => void;
  readonly title?: string;
  readonly id?: string;
  readonly shortcut?: string;
  readonly disabled?: boolean;
  /** The guided step keeps focus even when reaching an endpoint. */
  readonly keepFocus?: boolean;
}

interface IBattlePlayback {
  readonly playing: boolean;
  readonly toggle: IPlaybackAction;
  readonly start?: IPlaybackAction;
  readonly previous?: IPlaybackAction;
  readonly stop?: IPlaybackAction;
  readonly next: IPlaybackAction;
  readonly end?: IPlaybackAction;
  readonly testId?: string;
  readonly children?: React.ReactNode;
}

/** One set of keys in time order. A live spectator cannot seek or rewind. */
export function BattlePlayback({
  playing,
  toggle,
  start,
  previous,
  stop,
  next,
  end,
  testId,
  children,
}: IBattlePlayback): React.ReactElement {
  function key(icon: AppIconName, action?: IPlaybackAction) {
    if (!action) return null;
    return (
      <button
        type="button"
        aria-label={action.label}
        title={action.title ?? action.label}
        aria-keyshortcuts={action.shortcut}
        data-testid={action.id}
        disabled={!action.keepFocus && action.disabled}
        aria-disabled={(action.keepFocus && action.disabled) || undefined}
        className="grid size-[44px] shrink-0 place-items-center p-0! disabled:opacity-40 aria-disabled:opacity-40"
        onClick={() => {
          if (!action.disabled) action.run();
        }}
      >
        <AppIcon
          name={icon}
          size="toolbar"
          className={action === toggle ? 'text-tactical-primary' : undefined}
        />
      </button>
    );
  }
  return (
    <div
      data-battle-playback=""
      data-testid={testId}
      className="flex shrink-0 items-center justify-center"
    >
      {key('skip-back', start)}
      {key('step-back', previous)}
      {key(playing ? 'pause' : 'play', toggle)}
      {key('stop', stop)}
      {key('step-forward', next)}
      {key('skip-forward', end)}
      {children}
    </div>
  );
}
