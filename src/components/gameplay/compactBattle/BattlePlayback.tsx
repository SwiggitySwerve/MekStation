import React from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';

import { BattleAction } from './BattleWindow';

/** An AI battle supplies its transport to the same grid that owns the camera. */
export const SpectatorControls = React.createContext<React.ReactNode>(null);

export function BattleStep({
  direction,
  ...props
}: Omit<React.ComponentProps<typeof BattleAction>, 'icon' | 'compass'> & {
  readonly direction: 'previous' | 'next';
}): React.ReactElement {
  return (
    <BattleAction
      {...props}
      data-battle-step={direction}
      icon={direction === 'previous' ? 'chevron-left' : 'chevron-right'}
    />
  );
}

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
    const props = {
      iconSize: 'toolbar' as const,
      label: action.label,
      title: action.title ?? action.label,
      'aria-keyshortcuts': action.shortcut,
      'data-testid': action.id,
      disabled: !action.keepFocus && action.disabled,
      'aria-disabled': (action.keepFocus && action.disabled) || undefined,
      className: 'aria-disabled:opacity-40',
      onClick: () => {
        if (!action.disabled) action.run();
      },
    };
    if (icon === 'step-back' || icon === 'step-forward') {
      return (
        <BattleStep
          direction={icon === 'step-back' ? 'previous' : 'next'}
          {...props}
        />
      );
    }
    return (
      <BattleAction
        icon={icon}
        tone={action === toggle ? 'primary' : undefined}
        {...props}
      />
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
