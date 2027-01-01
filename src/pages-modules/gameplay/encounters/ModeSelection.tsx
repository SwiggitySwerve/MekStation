import React from 'react';

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { areaIcon, Badge, PressCard, type Area } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { isModeDisabled } from '@/lib/multiplayer/modeAvailability';

import type { BattleMode } from './preBattleLaunchCommit';

import { BATTLE_STARTING, MODE_NAMES } from './battleStartHold';

interface ModeSelectionProps {
  onAutoResolve: () => void;
  onInteractive: () => void;
  onSpectate: () => void;
  /** Opens the Networked 1v1 lobby. */
  onNetworked1v1: () => void;
  /** Why the lobby could not be opened, once that failed. */
  networked1v1DisabledReason?: string | null;
  isResolving: boolean;
  /** The battle of this page that is starting; its card shows the progress. */
  startingMode?: BattleMode | null;
  /** What a battle has to wait for, in words: a save, or the map. */
  waitsFor?: string;
  /**
   * Why the battle the player fights cannot start. Its card says so, unless
   * the line over the cards speaks.
   */
  cannotPlay?: string;
  /** How the battle opens, where the player may know it. */
  opening?: string;
  /** The page is already starting a battle another way. */
  isLocked?: boolean;
  /** Why the encounter's battle cannot start until the player acts, if so. */
  unavailable?: string | null;
  /** The button or link that ends `unavailable`, beside its words. */
  remedy?: React.ReactNode;
}

const MODES: readonly {
  readonly mode: BattleMode;
  readonly testId: string;
  readonly area: Area;
  readonly does: string;
  readonly progress: string;
}[] = [
  {
    mode: 'interactive',
    testId: 'play-manually-btn',
    area: 'gameplay',
    does: 'You command each turn: move units, choose targets and manage heat.',
    progress: 'Starting Battle...',
  },
  {
    mode: 'spectator',
    testId: 'simulate-battle-btn',
    area: 'spectate',
    does: 'Watch AI control both sides. Pause, step or change the speed.',
    progress: 'Starting Battle...',
  },
  {
    mode: 'auto',
    testId: 'auto-resolve-btn',
    area: 'quick',
    does: 'The computer fights every round at once and shows you the results.',
    progress: 'Resolving Battle...',
  },
];

/** One way to fight: its sign, its name, and what it does or its progress. */
function ModeCard({
  area,
  name,
  progress,
  children,
  className = '',
  ...button
}: {
  readonly area: Area;
  readonly name: React.ReactNode;
  /** Said instead of what the card does, while its battle starts. */
  readonly progress?: string;
} & Omit<React.ComponentProps<'button'>, 'name'>): React.ReactElement {
  const running = progress !== undefined;
  return (
    <PressCard
      {...button}
      // The card that runs stays bright among those that have to wait.
      className={`max-md:!p-3 ${running ? '' : 'disabled:opacity-60'} ${className}`}
    >
      <div className="mb-1 flex items-center gap-2 pr-4">
        <AppIcon
          name={running ? 'loader' : areaIcon(area)}
          className={
            running ? 'text-accent animate-spin' : 'text-text-theme-secondary'
          }
        />
        <h3 className="text-text-theme-primary flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
          {name}
        </h3>
      </div>
      {/* Both take the same place, so that a card that runs keeps its height. */}
      <p className="grid pr-4 text-sm">
        <span
          aria-hidden={running || undefined}
          className={`text-text-theme-muted col-start-1 row-start-1 ${running ? 'invisible' : ''}`}
        >
          {children}
        </span>
        {running && (
          <span className="text-text-theme-primary col-start-1 row-start-1">
            {progress}
          </span>
        )}
      </p>
    </PressCard>
  );
}

/** The ways to fight the encounter with its own forces. */
export function ModeSelection({
  onAutoResolve,
  onInteractive,
  onSpectate,
  onNetworked1v1,
  networked1v1DisabledReason,
  isResolving,
  startingMode = null,
  waitsFor,
  cannotPlay,
  opening,
  isLocked = false,
  unavailable = null,
  remedy,
}: ModeSelectionProps): React.ReactElement {
  const headingId = React.useId();
  const holdId = React.useId();
  const hold =
    isResolving || isLocked
      ? BATTLE_STARTING
      : (unavailable ?? waitsFor ?? null);
  const describedBy = hold ? holdId : undefined;
  // Only what ends by itself is worth waiting for.
  const waits =
    hold === null || hold === unavailable
      ? 'disabled:cursor-not-allowed'
      : 'disabled:cursor-wait';
  const starts = {
    interactive: onInteractive,
    spectator: onSpectate,
    auto: onAutoResolve,
  };
  const networkedAvailable = !isModeDisabled('p2p');
  return (
    <section aria-labelledby={headingId} data-testid="mode-selection">
      <h2 id={headingId} className="text-text-theme-primary text-card mb-1">
        Choose Battle Mode
      </h2>
      {/* One line for both, so that the cards stay where they are pressed. */}
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <p id={holdId} className="text-text-theme-muted text-sm">
          {hold ?? 'Fight this encounter with its own forces.'}
        </p>
        {!hold && opening && (
          <p
            className="text-text-theme-secondary text-sm"
            data-testid="opening-figures"
          >
            {opening}
          </p>
        )}
        {hold !== null && hold === unavailable && remedy}
      </div>

      <div
        className={`grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4 ${networkedAvailable ? 'xl:grid-cols-4' : ''}`}
      >
        {MODES.map(({ mode, testId, area, does, progress }) => (
          <ModeCard
            key={mode}
            area={area}
            name={
              <>
                {MODE_NAMES[mode]}
                {mode === 'interactive' && <Badge>Usual Choice</Badge>}
              </>
            }
            progress={startingMode === mode ? progress : undefined}
            onClick={starts[mode]}
            disabled={!!hold || (mode === 'interactive' && !!cannotPlay)}
            aria-describedby={describedBy}
            className={waits}
            data-testid={testId}
          >
            {/* Not beside the same words in the line above. */}
            {(!hold && mode === 'interactive' && cannotPlay) || does}
          </ModeCard>
        ))}
        {networkedAvailable && (
          <ModeCard
            area="multiplayer"
            name={
              <>
                Networked 1v1 <ModeAvailabilityNotice mode="p2p" compact />
              </>
            }
            onClick={onNetworked1v1}
            disabled={!!hold || !!networked1v1DisabledReason}
            aria-describedby={describedBy}
            className="disabled:cursor-not-allowed"
            data-testid="networked-1v1-btn"
          >
            {networked1v1DisabledReason ??
              'Open a peer-to-peer lobby to choose units.'}
          </ModeCard>
        )}
      </div>
      {/* Nothing to press while no lobby can be opened: only why. */}
      {!networkedAvailable && (
        <div
          className="text-text-theme-primary mt-2 flex flex-wrap items-baseline gap-x-2 text-sm"
          data-testid="networked-1v1-unavailable"
        >
          Networked 1v1
          <ModeAvailabilityNotice mode="p2p" />
        </div>
      )}
    </section>
  );
}
