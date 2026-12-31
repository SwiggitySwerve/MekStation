import React from 'react';

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { AreaTile, PressCard } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  isModeDisabled,
  getModeNotice,
} from '@/lib/multiplayer/modeAvailability';

import type { BattleMode } from './preBattleLaunchCommit';

import { BATTLE_STARTING, CHANGE_BEING_SAVED } from './battleStartHold';

interface ModeSelectionProps {
  onAutoResolve: () => void;
  onInteractive: () => void;
  onSpectate: () => void;
  /** Per `add-p2p-game-session-sync` § 8.1: opens the Networked 1v1 lobby. */
  onNetworked1v1: () => void;
  /**
   * Tooltip explaining why `onNetworked1v1` is disabled (e.g. no active
   * sync room). Per § 8.2.
   */
  networked1v1DisabledReason?: string | null;
  isResolving: boolean;
  /** The battle of this page that is starting; its card shows the progress. */
  startingMode?: BattleMode | null;
  /** A setting is still being saved: a battle would start with the old one. */
  isSaving?: boolean;
  /** The page is already starting a battle another way. */
  isLocked?: boolean;
  /** Why the encounter's own forces cannot fight now, if they cannot. */
  forcesUnavailable?: string | null;
}

/** What a mode is: its sign and name in one line, or its progress. */
function ModeTitle({
  area,
  progress,
  children,
}: {
  readonly area: React.ComponentProps<typeof AreaTile>['area'];
  readonly progress?: string | false;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="mb-2 flex items-center gap-3">
      {progress ? (
        <span className="inline-flex shrink-0 p-2">
          <AppIcon name="loader" className="animate-spin" />
        </span>
      ) : (
        <AreaTile area={area} />
      )}
      <h3 className="text-text-theme-primary min-w-0 font-semibold">
        {progress || children}
      </h3>
    </div>
  );
}

export function ModeSelection({
  onAutoResolve,
  onInteractive,
  onSpectate,
  onNetworked1v1,
  networked1v1DisabledReason,
  isResolving,
  startingMode = null,
  isSaving = false,
  isLocked = false,
  forcesUnavailable = null,
}: ModeSelectionProps): React.ReactElement {
  const headingId = React.useId();
  const holdId = React.useId();
  const reasonId = React.useId();
  const modeDisabled = isModeDisabled('p2p');
  const hold =
    isResolving || isLocked
      ? BATTLE_STARTING
      : (forcesUnavailable ?? (isSaving ? CHANGE_BEING_SAVED : null));
  const start = {
    disabled: !!hold,
    'aria-describedby': hold ? holdId : undefined,
    // Only what ends by itself is worth waiting for.
    className: forcesUnavailable
      ? 'disabled:cursor-not-allowed disabled:opacity-60'
      : 'disabled:cursor-wait disabled:opacity-60',
  };
  const networkedDisabled =
    modeDisabled || !!hold || !!networked1v1DisabledReason;
  return (
    <section aria-labelledby={headingId} data-testid="mode-selection">
      <h2 id={headingId} className="text-text-theme-primary text-card mb-1">
        Choose Battle Mode
      </h2>
      {/* One line for both, so that the cards stay where they are pressed. */}
      <p id={holdId} className="text-text-theme-muted mb-3 text-sm">
        {hold ?? 'Fight this encounter with its own forces.'}
      </p>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <PressCard
          {...start}
          onClick={onAutoResolve}
          data-testid="auto-resolve-btn"
        >
          <ModeTitle
            area="quick"
            progress={startingMode === 'auto' && 'Resolving Battle...'}
          >
            Auto-Resolve Battle
          </ModeTitle>
          <p className="text-text-theme-muted text-sm">
            The computer fights every round at once and shows you the results.
          </p>
        </PressCard>

        <PressCard
          {...start}
          onClick={onInteractive}
          data-testid="play-manually-btn"
        >
          <ModeTitle
            area="gameplay"
            progress={startingMode === 'interactive' && 'Starting Battle...'}
          >
            Play Manually
          </ModeTitle>
          <p className="text-text-theme-muted text-sm">
            You command each turn: move units, choose targets and manage heat.
          </p>
        </PressCard>

        <PressCard
          {...start}
          onClick={onSpectate}
          data-testid="simulate-battle-btn"
        >
          <ModeTitle
            area="spectate"
            progress={startingMode === 'spectator' && 'Starting Battle...'}
          >
            Simulate Battle
          </ModeTitle>
          <p className="text-text-theme-muted text-sm">
            Watch AI control both sides. Pause, step or change the speed.
          </p>
        </PressCard>

        <PressCard
          onClick={onNetworked1v1}
          aria-describedby={modeDisabled ? reasonId : start['aria-describedby']}
          disabled={networkedDisabled}
          title={
            modeDisabled
              ? getModeNotice('p2p')?.sentence
              : networked1v1DisabledReason
                ? networked1v1DisabledReason
                : 'Open a peer-to-peer 1v1 lobby'
          }
          className="disabled:cursor-not-allowed disabled:opacity-60"
          data-testid="networked-1v1-btn"
          aria-disabled={networkedDisabled}
        >
          <ModeTitle area="multiplayer">
            Networked 1v1 <ModeAvailabilityNotice mode="p2p" compact />
          </ModeTitle>
          <p className="text-text-theme-muted text-sm">
            {networked1v1DisabledReason ??
              'Open a peer-to-peer lobby to choose units.'}
          </p>
          <ModeAvailabilityNotice
            mode="p2p"
            sentenceId={reasonId}
            sentenceOnly
          />
        </PressCard>
      </div>
    </section>
  );
}
