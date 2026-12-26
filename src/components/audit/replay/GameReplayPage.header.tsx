import Link from 'next/link';

import { ReplaySpeedSelector } from '@/components/audit/replay';
import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { plural } from '@/utils/formatting/plural';

import type { ReplayProjection } from './GameReplayPage.types';
import type { IReplayBattleRules } from './replayBattleRules';

interface ReplayHeaderProps {
  readonly gameId: string;
  readonly replaySourceLabel: string | null;
  readonly replay: ReplayProjection;
  readonly showKeyboardHelp: boolean;
  readonly onToggleKeyboardHelp: () => void;
  /** Opens the compact details surface. The button renders only when supplied. */
  readonly onOpenDetails?: () => void;
  /** Whether the details surface is open; drives aria-expanded. */
  readonly detailsOpen?: boolean;
}

const BATTLE_RULES_TITLE = 'Rules Used in This Battle';

export function ReplayBattleRules({
  battleRules,
}: {
  readonly battleRules: IReplayBattleRules;
}): React.ReactElement {
  return (
    <div
      className="border-border-theme-subtle bg-surface-base border-b px-4 py-2"
      data-testid="replay-battle-rules"
    >
      {battleRules.kind === 'unreadable' ? (
        <Notice>
          The battle rules in this replay could not be read. Nothing was assumed
          in their place.
        </Notice>
      ) : (
        <BattleRulesSummary
          title={BATTLE_RULES_TITLE}
          chosen={
            battleRules.kind === 'recorded' ? battleRules.chosen : undefined
          }
          rules={
            battleRules.kind === 'recorded' ? battleRules.rules : undefined
          }
        />
      )}
    </div>
  );
}

export function ReplayHeader({
  gameId,
  replaySourceLabel,
  replay,
  showKeyboardHelp,
  onToggleKeyboardHelp,
  onOpenDetails,
  detailsOpen = false,
}: ReplayHeaderProps): React.ReactElement {
  return (
    <div
      className="bg-surface-base/85 lg:bg-surface-base border-border-theme-subtle flex h-12 flex-shrink-0 items-center justify-between gap-1 border-b pr-[max(0.5rem,env(safe-area-inset-right))] pl-[max(0.25rem,env(safe-area-inset-left))] backdrop-blur-sm sm:gap-3 sm:pr-[max(1rem,env(safe-area-inset-right))] sm:pl-[max(1rem,env(safe-area-inset-left))] lg:h-14"
      data-testid="replay-header"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-4">
        <Link
          href={gameId ? `/gameplay/games/${gameId}` : '/gameplay/games'}
          className="text-text-theme-secondary hover:text-text-theme-primary touch-target flex flex-shrink-0 items-center justify-center rounded-lg transition-colors"
          aria-label="Back to Game Details"
        >
          <AppIcon name="arrow-left" />
        </Link>
        <div className="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-4">
          <h1
            className="text-text-theme-primary truncate text-base leading-tight font-semibold sm:text-lg"
            data-testid="replay-title"
          >
            Game Replay
          </h1>
          {replaySourceLabel !== null && (
            <span
              className="bg-accent/20 text-accent hidden flex-shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap sm:inline"
              data-testid="replay-loaded-source"
            >
              {replaySourceLabel}
            </span>
          )}
          <span
            className="text-text-theme-muted truncate text-xs whitespace-nowrap sm:text-sm"
            data-testid="replay-event-count"
          >
            {plural(replay.totalEvents, 'event')}
          </span>
        </div>
      </div>

      <div className="flex flex-shrink-0 items-center gap-1 sm:gap-3">
        <ReplaySpeedSelector
          speed={replay.speed}
          onSpeedChange={replay.setSpeed}
          menuDirection="down"
          compact
        />
        <button
          type="button"
          onClick={onToggleKeyboardHelp}
          className={`touch-target flex items-center justify-center rounded-lg transition-colors ${
            showKeyboardHelp
              ? 'bg-accent/20 text-accent'
              : 'text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised'
          }`}
          title="Keyboard Shortcuts (?)"
          aria-label="Show Keyboard Shortcuts"
          aria-expanded={showKeyboardHelp}
        >
          <AppIcon name="help" />
        </button>
        {onOpenDetails && (
          <button
            type="button"
            onClick={onOpenDetails}
            className={`touch-target flex items-center justify-center rounded-lg transition-colors ${
              detailsOpen
                ? 'bg-accent/20 text-accent'
                : 'text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised'
            }`}
            title="Replay Details"
            aria-label="Replay Details"
            aria-haspopup="dialog"
            aria-expanded={detailsOpen}
            data-testid="replay-details-toggle"
          >
            <AppIcon
              name={detailsOpen ? 'panel-right-close' : 'panel-right-open'}
              size="control"
              aria-hidden="true"
            />
          </button>
        )}
      </div>
    </div>
  );
}
