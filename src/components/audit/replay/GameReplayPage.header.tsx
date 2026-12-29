import Link from 'next/link';

import { ReplaySpeedSelector } from '@/components/audit/replay';
import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import {
  BattleRow,
  BattleWindow,
} from '@/components/gameplay/compactBattle/BattleWindow';
import { AppIcon } from '@/components/ui/AppIcon';
import { plural } from '@/utils/formatting/plural';

import type { ReplayProjection } from './GameReplayPage.types';
import type { IReplayBattleRules } from './replayBattleRules';

interface ReplayHeaderProps {
  readonly gameId: string;
  readonly back?: React.ReactNode;
  readonly title?: string;
  readonly inResults?: boolean;
  readonly counter?: string;
  readonly replaySourceLabel: string | null;
  readonly replay: ReplayProjection;
  readonly showKeyboardHelp: boolean;
  readonly onToggleKeyboardHelp: () => void;
  /** Map details open on request. An empty desktop keeps its file picker. */
  readonly compact?: boolean;
  readonly detailsRef?: React.Ref<HTMLButtonElement>;
  readonly showingEvent?: boolean;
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
      className="border-edge-box border-t px-2"
      data-testid="replay-battle-rules"
    >
      {battleRules.kind === 'unreadable' ? (
        <BattleRow role="alert">
          The battle rules in this replay could not be read. Nothing was assumed
          in their place.
        </BattleRow>
      ) : (
        <BattleRulesSummary
          title={BATTLE_RULES_TITLE}
          compactTitle="Rules"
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
  back,
  title,
  inResults,
  counter,
  replaySourceLabel,
  replay,
  showKeyboardHelp,
  onToggleKeyboardHelp,
  onOpenDetails,
  compact,
  detailsRef,
  showingEvent,
  detailsOpen = false,
}: ReplayHeaderProps): React.ReactElement {
  const Heading = inResults ? 'h2' : 'h1';
  return (
    <BattleWindow
      at="playback"
      className="flex h-11 shrink-0 items-center justify-between sm:h-12 sm:gap-3 sm:px-2"
      data-testid="replay-header"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-4">
        {back ?? (
          <Link
            href={gameId ? `/gameplay/games/${gameId}` : '/gameplay/games'}
            className="text-text-theme-secondary hover:text-text-theme-primary touch-target rounded-control flex flex-shrink-0 items-center justify-center transition-colors"
            title="Back to Game Details"
            aria-label="Back to Game Details"
          >
            <AppIcon name="arrow-left" />
          </Link>
        )}
        <div className="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-4">
          <Heading
            className="text-text-theme-primary sm:text-card truncate text-sm leading-tight"
            data-testid="replay-title"
          >
            {title ?? 'Game Replay'}
          </Heading>
          {replaySourceLabel !== null && (
            <span
              className="bg-accent/20 text-accent hidden flex-shrink-0 rounded-full px-2 py-0.5 text-xs font-normal whitespace-nowrap sm:inline"
              data-testid="replay-loaded-source"
            >
              {replaySourceLabel}
            </span>
          )}
          {!showingEvent && (
            <span
              className="text-text-theme-muted truncate text-xs whitespace-nowrap sm:text-sm"
              data-testid="replay-event-count"
            >
              {counter ?? plural(replay.totalEvents, 'event')}
            </span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center sm:gap-3">
        <ReplaySpeedSelector
          speed={replay.speed}
          onSpeedChange={replay.setSpeed}
        />
        <button
          type="button"
          onClick={onToggleKeyboardHelp}
          className={`touch-target rounded-control flex items-center justify-center transition-colors ${
            showKeyboardHelp
              ? 'bg-accent/20 text-accent'
              : 'text-text-theme-secondary hover:text-text-theme-primary'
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
            ref={detailsRef}
            onClick={onOpenDetails}
            className={`touch-target rounded-control flex items-center justify-center transition-colors ${
              detailsOpen
                ? 'bg-accent/20 text-accent'
                : 'text-text-theme-secondary hover:text-text-theme-primary'
            }`}
            title="Replay Details"
            aria-label="Replay Details"
            aria-haspopup={compact ? 'dialog' : undefined}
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
    </BattleWindow>
  );
}
