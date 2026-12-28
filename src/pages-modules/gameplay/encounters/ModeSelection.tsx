import React from 'react';

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { AreaTile, Card, PressCard } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  isModeDisabled,
  getModeNotice,
} from '@/lib/multiplayer/modeAvailability';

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
    (networked1v1DisabledReason !== undefined &&
      networked1v1DisabledReason !== null &&
      networked1v1DisabledReason !== '');
  return (
    <Card data-testid="mode-selection">
      <div>
        <h2 className="text-text-theme-primary text-card mb-2">
          Choose Battle Mode
        </h2>
        <p className="text-text-theme-muted mb-6 text-sm">
          Select how you want to resolve this encounter.
        </p>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <PressCard
            onClick={onAutoResolve}
            disabled={isResolving || isSaving}
            className="disabled:cursor-wait disabled:opacity-60"
            data-testid="auto-resolve-btn"
          >
            {isResolving ? (
              <div className="mb-3 p-2">
                <AppIcon name="loader" className="animate-spin" />
              </div>
            ) : (
              <AreaTile area="quick" className="mb-3" />
            )}
            <h3 className="text-text-theme-primary mb-1 font-semibold">
              {isResolving ? 'Resolving Battle...' : 'Auto-Resolve Battle'}
            </h3>
            <p className="text-text-theme-muted text-sm">
              Simulate the entire battle instantly. The engine resolves all
              combat rounds and shows you the results.
            </p>
          </PressCard>

          <PressCard
            onClick={onInteractive}
            disabled={isResolving || isSaving}
            className="disabled:cursor-wait disabled:opacity-60"
            data-testid="play-manually-btn"
          >
            <AreaTile area="gameplay" className="mb-3" />
            <h3 className="text-text-theme-primary mb-1 font-semibold">
              Play Manually
            </h3>
            <p className="text-text-theme-muted text-sm">
              Take command and make tactical decisions each turn. Move units,
              choose targets, and manage heat.
            </p>
          </PressCard>

          <PressCard
            onClick={onSpectate}
            disabled={isResolving || isSaving}
            className="disabled:cursor-wait disabled:opacity-60"
            data-testid="simulate-battle-btn"
          >
            <AreaTile area="spectate" className="mb-3" />
            <h3 className="text-text-theme-primary mb-1 font-semibold">
              Simulate Battle
            </h3>
            <p className="text-text-theme-muted text-sm">
              Watch AI control both sides. Playback controls let you pause,
              step, and adjust speed.
            </p>
          </PressCard>

          <PressCard
            onClick={onNetworked1v1}
            aria-describedby={modeDisabled ? reasonId : undefined}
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
            <AreaTile area="multiplayer" className="mb-3" />
            <h3 className="text-text-theme-primary mb-1 font-semibold">
              Networked 1v1 <ModeAvailabilityNotice mode="p2p" compact />
            </h3>
            <ModeAvailabilityNotice mode="p2p" sentenceId={reasonId} />
            <p className="text-text-theme-muted text-sm">
              {networked1v1DisabledReason ??
                'Open a peer-to-peer lobby to choose units.'}
            </p>
          </PressCard>
        </div>
      </div>
    </Card>
  );
}

// =============================================================================
// add-skirmish-setup-ui § 1-8: Skirmish Launcher (Unit + Pilot pickers,
// deployment preview, validated "Launch Skirmish" button).
// =============================================================================
