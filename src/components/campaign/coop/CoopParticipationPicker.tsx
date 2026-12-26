/**
 * CoopParticipationPicker — the pre-launch participation choice.
 *
 * Before a co-op mission launches, each player chooses a
 * `CoopParticipationChoice` of `deploy` or `command-hq`.
 * This component presents that choice for one player and surfaces the
 * launch-blocking rule: a launch where NO player chose `deploy` has no
 * one to fight it and is blocked.
 *
 * The component is presentational — the choice is owned by the caller.
 * It renders the two options and, when given the OTHER player's choice,
 * shows whether the current selection would block the launch.
 */

import React, { useId } from 'react';

import type { CoopParticipationChoice } from '@/types/campaign/CoopCampaign';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { hidesInformation } from '@/utils/gameplay/hiddenInformation';

// =============================================================================
// Props
// =============================================================================

export interface CoopParticipationPickerProps {
  /** Display name of the player making the choice. */
  readonly playerName: string;
  /** The host's setting, empty for open play. Guests have no setting. */
  readonly hostHiddenInformation?: string;
  readonly customObjective?: boolean;
  /** The player's current participation choice. */
  readonly value: CoopParticipationChoice;
  /** Called when the player changes their choice. */
  readonly onChange: (choice: CoopParticipationChoice) => void;
  /**
   * The OTHER player's choice, when known. Used to surface the
   * launch-blocking warning: if both players are in `command-hq` the
   * mission cannot launch.
   */
  readonly otherPlayerChoice?: CoopParticipationChoice;
  /** False when there is no force to deploy with. */
  readonly canDeploy?: boolean;
  /** Why not, when there is more to say than that there is no force. */
  readonly cannotDeployReason?: React.ReactNode;
  /** What belongs to the choice, such as which force. */
  readonly children?: React.ReactNode;
}

// =============================================================================
// Option metadata
// =============================================================================

interface IOption {
  readonly choice: CoopParticipationChoice;
  readonly label: string;
}

const OPTIONS: readonly IOption[] = [
  { choice: 'deploy', label: 'Deploy on the Map' },
  { choice: 'command-hq', label: 'Remain in Command HQ' },
];

// =============================================================================
// Component
// =============================================================================

/**
 * The per-player participation picker for a co-op mission launch.
 */
export function CoopParticipationPicker({
  playerName,
  hostHiddenInformation,
  customObjective = false,
  value,
  onChange,
  otherPlayerChoice,
  canDeploy = true,
  cannotDeployReason,
  children,
}: CoopParticipationPickerProps): React.ReactElement {
  const noForceId = useId();
  const hidden = hidesInformation({ hiddenInformation: hostHiddenInformation });
  const descriptions: Record<CoopParticipationChoice, string> =
    hostHiddenInformation === undefined
      ? {
          deploy: 'Command your force on the battlefield.',
          'command-hq': 'Manage the campaign without deploying a force.',
        }
      : {
          deploy: hidden
            ? 'Command your force. The app referees.'
            : customObjective
              ? 'Command your force and decide the result.'
              : 'Command your force on the battlefield.',
          'command-hq': customObjective
            ? 'As game master, you see both sides and decide the result.'
            : 'As game master, you see both sides.',
        };
  // A launch is blocked when BOTH players chose `command-hq` — there is
  // no one to fight the mission.
  const wouldBlockLaunch =
    value === 'command-hq' && otherPlayerChoice === 'command-hq';

  return (
    <CampaignPanel
      title={`${playerName} — Mission Participation`}
      note={
        hostHiddenInformation !== undefined &&
        (customObjective
          ? hidden &&
            'For a custom objective, stay in Command HQ or turn off hidden information to deploy.'
          : 'The rules decide the result.')
      }
      level={3}
      data-testid="coop-participation-picker"
    >
      <div className="grid gap-2 xl:grid-cols-2">
        {OPTIONS.map((option) => {
          const selected = option.choice === value;
          const disabled = option.choice === 'deploy' && !canDeploy;
          return (
            <button
              key={option.choice}
              type="button"
              data-testid={`participation-${option.choice}`}
              aria-pressed={selected}
              disabled={disabled}
              aria-describedby={disabled ? noForceId : undefined}
              onClick={() => onChange(option.choice)}
              className={
                selected
                  ? 'flex w-full flex-col rounded-lg border border-sky-500/60 bg-sky-600/20 p-3 text-left'
                  : 'border-border-theme bg-surface-base/60 hover:border-border-theme flex w-full flex-col rounded-lg border p-3 text-left disabled:cursor-not-allowed disabled:opacity-60'
              }
            >
              <span
                className={`flex w-full items-center justify-between gap-2 text-sm font-semibold ${selected ? 'text-sky-200' : disabled ? 'text-text-theme-secondary' : 'text-text-theme-primary'}`}
              >
                {option.label}
                <AppIcon name={selected ? 'check' : 'circle'} />
              </span>
              <span className="text-text-theme-secondary mt-1 block text-sm">
                {descriptions[option.choice]}
              </span>
            </button>
          );
        })}
      </div>

      {!canDeploy && (
        <div id={noForceId} className="text-text-theme-secondary mt-2 text-xs">
          {cannotDeployReason ?? 'You have no force to deploy with.'}
        </div>
      )}

      {children && <div className="mt-3 empty:hidden">{children}</div>}

      {wouldBlockLaunch && (
        <Notice
          tone="warning"
          data-testid="participation-block-warning"
          className="mt-3"
        >
          Both commanders are in Command HQ — at least one must deploy or the
          mission cannot launch.
        </Notice>
      )}
    </CampaignPanel>
  );
}
