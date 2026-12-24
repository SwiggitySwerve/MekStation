import React from 'react';

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  isModeDisabled,
  getModeNotice,
} from '@/lib/multiplayer/modeAvailability';

interface ModeSelectionProps {
  onAutoResolve: () => void;
  onInteractive: () => void;
  onSpectate: () => void;
  /**
   * Per `add-p2p-game-session-sync` § 8.1: opens the Networked 1v1
   * lobby flow. Optional — when omitted, the option button is hidden
   * (e.g. on encounters that don't support multiplayer yet).
   */
  onNetworked1v1?: () => void;
  /**
   * Tooltip explaining why `onNetworked1v1` is disabled (e.g. no active
   * sync room). Per § 8.2. Ignored when `onNetworked1v1` is omitted.
   */
  networked1v1DisabledReason?: string | null;
  isResolving: boolean;
  /** A setting is still being saved: a battle would start with the old one. */
  isSaving?: boolean;
}

export function ModeSelection({
  onAutoResolve,
  onInteractive,
  onSpectate,
  onNetworked1v1,
  networked1v1DisabledReason,
  isResolving,
  isSaving = false,
}: ModeSelectionProps): React.ReactElement {
  const reasonId = React.useId();
  const modeDisabled = isModeDisabled('p2p');
  const networkedDisabled =
    modeDisabled ||
    isResolving ||
    isSaving ||
    !onNetworked1v1 ||
    (networked1v1DisabledReason !== undefined &&
      networked1v1DisabledReason !== null &&
      networked1v1DisabledReason !== '');
  // 4-up grid when the networked option is wired; 3-up otherwise so
  // legacy callers keep their layout.
  const gridCols = onNetworked1v1
    ? 'grid-cols-1 gap-4 md:grid-cols-4'
    : 'grid-cols-1 gap-4 md:grid-cols-3';
  return (
    <Card data-testid="mode-selection">
      <div className="p-6">
        <h2 className="text-text-theme-primary mb-2 text-lg font-medium">
          Choose Battle Mode
        </h2>
        <p className="text-text-theme-muted mb-6 text-sm">
          Select how you want to resolve this encounter.
        </p>

        <div className={`grid ${gridCols}`}>
          <button
            onClick={onAutoResolve}
            disabled={isResolving || isSaving}
            className="group border-border-theme-subtle hover:border-accent rounded-lg border-2 p-6 text-left transition-all hover:bg-cyan-500/5 disabled:cursor-wait disabled:opacity-60"
            data-testid="auto-resolve-btn"
          >
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-500/20">
              {isResolving ? (
                <AppIcon name="loader" className="animate-spin text-cyan-400" />
              ) : (
                <AppIcon name="quick" className="text-cyan-400" />
              )}
            </div>
            <h3 className="text-text-theme-primary mb-1 font-medium">
              {isResolving ? 'Resolving Battle...' : 'Auto-Resolve Battle'}
            </h3>
            <p className="text-text-theme-muted text-sm">
              Simulate the entire battle instantly. The engine resolves all
              combat rounds and shows you the results.
            </p>
          </button>

          <button
            onClick={onInteractive}
            disabled={isResolving || isSaving}
            className="group border-border-theme-subtle rounded-lg border-2 p-6 text-left transition-all hover:border-amber-500/50 hover:bg-amber-500/5 disabled:cursor-wait disabled:opacity-60"
            data-testid="play-manually-btn"
          >
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/20">
              <AppIcon name="gameplay" className="text-amber-400" />
            </div>
            <h3 className="text-text-theme-primary mb-1 font-medium">
              Play Manually
            </h3>
            <p className="text-text-theme-muted text-sm">
              Take command and make tactical decisions each turn. Move units,
              choose targets, and manage heat.
            </p>
          </button>

          <button
            onClick={onSpectate}
            disabled={isResolving || isSaving}
            className="group border-border-theme-subtle rounded-lg border-2 p-6 text-left transition-all hover:border-emerald-500/50 hover:bg-emerald-500/5 disabled:cursor-wait disabled:opacity-60"
            data-testid="simulate-battle-btn"
          >
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/20">
              <AppIcon name="eye" className="text-emerald-400" />
            </div>
            <h3 className="text-text-theme-primary mb-1 font-medium">
              Simulate Battle
            </h3>
            <p className="text-text-theme-muted text-sm">
              Watch AI control both sides. Playback controls let you pause,
              step, and adjust speed.
            </p>
          </button>

          {onNetworked1v1 && (
            <button
              onClick={() => {
                if (!isModeDisabled('p2p')) onNetworked1v1();
              }}
              aria-describedby={modeDisabled ? reasonId : undefined}
              disabled={networkedDisabled}
              title={
                modeDisabled
                  ? getModeNotice('p2p')?.sentence
                  : networked1v1DisabledReason
                    ? networked1v1DisabledReason
                    : 'Open a peer-to-peer 1v1 lobby'
              }
              className="group border-border-theme-subtle rounded-lg border-2 p-6 text-left transition-all hover:border-fuchsia-500/50 hover:bg-fuchsia-500/5 disabled:cursor-not-allowed disabled:opacity-60"
              data-testid="networked-1v1-btn"
              aria-disabled={networkedDisabled}
            >
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-fuchsia-500/20">
                <AppIcon name="players" className="text-fuchsia-400" />
              </div>
              <h3 className="text-text-theme-primary mb-1 font-medium">
                Networked 1v1 <ModeAvailabilityNotice mode="p2p" compact />
              </h3>
              <ModeAvailabilityNotice mode="p2p" sentenceId={reasonId} />
              <p className="text-text-theme-muted text-sm">
                {networked1v1DisabledReason ??
                  'Open a peer-to-peer lobby to choose units.'}
              </p>
            </button>
          )}
        </div>
      </div>
    </Card>
  );
}

// =============================================================================
// add-skirmish-setup-ui § 1-8: Skirmish Launcher (Unit + Pilot pickers,
// deployment preview, validated "Launch Skirmish" button).
// =============================================================================
