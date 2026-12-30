import type { IReplayEventLine } from '@/components/gameplay/battleLog/replayEventLines';
import type { IGameEvent } from '@/types/gameplay';

import { JsonlFileLoader } from '@/components/audit/replay';
import {
  BattleAction,
  BattleDialog,
  BattleSection,
  BattleWindow,
} from '@/components/gameplay/compactBattle/BattleWindow';
import { AppIcon } from '@/components/ui/AppIcon';

import type { ReplayViewTab, ReplayProjection } from './GameReplayPage.types';
import type { IReplayBattleRules } from './replayBattleRules';

import { ReplayBattleRules } from './GameReplayPage.header';
import { ReplayCurrentEvent } from './ReplayCurrentEvent';
import { ReplayEventList } from './ReplayEventList';
import { SaveReplayButton } from './SaveReplayButton';

interface IReplayDetailsProps {
  readonly compact: boolean;
  readonly onMap?: boolean;
  readonly detailsOpen: boolean;
  readonly onCloseDetails: () => void;
  readonly battleRules?: IReplayBattleRules;
}

interface ReplaySidebarProps {
  readonly gameId: string;
  readonly activeTab: ReplayViewTab;
  readonly events: readonly IGameEvent[];
  /** The same events with each unit named by its design, for the log. */
  readonly namedEvents: readonly IGameEvent[];
  readonly currentLine: IReplayEventLine | null;
  readonly source: 'upload' | 'demo' | 'match' | null;
  readonly replay: ReplayProjection;
  readonly uploadSummary: {
    readonly minTurn: number | undefined;
    readonly maxTurn: number | undefined;
  };
  readonly uploadedFilename: string | null;
  readonly onClearUpload: () => void;
  readonly onEventsLoaded: (
    events: readonly IGameEvent[],
    filename: string,
  ) => void;
  readonly onTabChange: (tab: ReplayViewTab) => void;
}

// The floating desktop panel precedes its trigger in the tab order.
function focusDetails(panel: HTMLDivElement | null): void {
  panel?.focus({ preventScroll: true });
}

export function ReplaySidebar({
  compact,
  onMap,
  detailsOpen,
  onCloseDetails,
  battleRules,
  ...sidebar
}: ReplaySidebarProps & IReplayDetailsProps): React.ReactElement | null {
  const dismissible = compact || sidebar.source !== null;
  if (dismissible && !detailsOpen) return null;
  const content = (
    <ReplayDetails
      {...sidebar}
      battleRules={battleRules}
      onClose={dismissible ? onCloseDetails : undefined}
    />
  );
  if (!compact)
    return (
      <BattleWindow
        at="playback"
        role="region"
        ref={dismissible ? focusDetails : undefined}
        tabIndex={dismissible ? -1 : undefined}
        aria-label="Replay Details"
        onKeyDown={(event) => {
          if (dismissible && event.key === 'Escape') {
            event.stopPropagation();
            onCloseDetails();
          }
        }}
        className={
          onMap
            ? 'absolute top-14 bottom-auto left-2 z-30 flex max-h-[calc(100%-9rem)] w-72 flex-col'
            : 'flex w-80 shrink-0 flex-col'
        }
      >
        {content}
      </BattleWindow>
    );
  return (
    <BattleDialog
      label="Replay Details"
      at="playback"
      onCancel={onCloseDetails}
    >
      {content}
    </BattleDialog>
  );
}

function ReplayDetails({
  onClose,
  gameId,
  battleRules,
  activeTab,
  events,
  namedEvents,
  currentLine,
  source,
  replay,
  uploadSummary,
  uploadedFilename,
  onClearUpload,
  onEventsLoaded,
  onTabChange,
}: ReplaySidebarProps &
  Pick<IReplayDetailsProps, 'battleRules'> & {
    readonly onClose?: () => void;
  }): React.ReactElement {
  return (
    <div className="flex min-h-0 flex-col">
      <ReplayTabs
        activeTab={activeTab}
        onTabChange={onTabChange}
        onClose={onClose}
      />
      <div
        data-battle-scroll=""
        className="min-h-0 overflow-y-auto overscroll-contain"
      >
        <BattleSection className="p-2">
          {activeTab === 'timeline' ? (
            <section aria-label="Current Event">
              {currentLine ? (
                <ReplayCurrentEvent
                  event={events[replay.currentIndex]}
                  line={currentLine}
                  index={replay.currentIndex}
                  total={replay.totalEvents}
                />
              ) : (
                <div className="text-text-theme-muted py-8 text-center">
                  <p>No event at current position</p>
                  <p className="mt-1 text-sm">Use controls to navigate</p>
                </div>
              )}
            </section>
          ) : (
            <ReplayEventList
              events={namedEvents}
              currentIndex={replay.currentIndex}
              onSelect={replay.jumpToIndex}
            />
          )}
        </BattleSection>
        <BattleSection className="flex items-center gap-1 px-2">
          <div className="min-w-0 flex-1">
            <JsonlFileLoader
              onEventsLoaded={onEventsLoaded}
              onClearUpload={onClearUpload}
              uploadedFilename={uploadedFilename}
              nameInHeader={source === 'demo'}
              loadedLabel={
                source === 'match' ? 'Loaded from match log' : 'Loaded'
              }
              clearLabel={source === 'upload' ? 'Clear Upload' : 'Clear Replay'}
              clearAriaLabel={
                source === 'upload'
                  ? 'Clear Uploaded File'
                  : source === 'demo'
                    ? 'Clear Demo Replay'
                    : 'Clear Match-Log Replay'
              }
              minTurn={uploadSummary.minTurn}
              maxTurn={uploadSummary.maxTurn}
            />
          </div>
          {events.length > 0 && (
            <SaveReplayButton gameId={gameId} events={events} />
          )}
        </BattleSection>
        {battleRules && <ReplayBattleRules battleRules={battleRules} />}
      </div>
    </div>
  );
}

function ReplayTabs({
  activeTab,
  onTabChange,
  onClose,
}: {
  readonly onClose?: () => void;
  readonly activeTab: ReplayViewTab;
  readonly onTabChange: (tab: ReplayViewTab) => void;
}): React.ReactElement {
  return (
    <div className="border-edge-box flex shrink-0 border-b">
      <ReplayTabButton
        isActive={activeTab === 'timeline'}
        onClick={() => onTabChange('timeline')}
      >
        Current Event
      </ReplayTabButton>
      <ReplayTabButton
        isActive={activeTab === 'events'}
        onClick={() => onTabChange('events')}
      >
        Battle Log
      </ReplayTabButton>
      {onClose && (
        <BattleAction
          icon="close"
          label="Close Replay Details"
          onClick={onClose}
        />
      )}
    </div>
  );
}

function ReplayTabButton({
  children,
  isActive,
  onClick,
}: {
  readonly children: string;
  readonly isActive: boolean;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      title={children}
      aria-label={children}
      aria-pressed={isActive}
      onClick={onClick}
      className={`touch-target flex-1 px-3 py-2 text-sm font-normal transition-colors ${
        isActive
          ? 'text-tactical-text-strong border-b-2 border-current'
          : 'text-text-theme-secondary hover:text-text-theme-primary'
      }`}
    >
      <AppIcon
        name={children === 'Battle Log' ? 'notebook' : 'info'}
        size="control"
      />
    </button>
  );
}
