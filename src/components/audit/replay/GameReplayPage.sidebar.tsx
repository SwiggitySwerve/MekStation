// @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
import { useId } from 'react';

import type { IBaseEvent } from '@/types/events';
import type { IGameEvent } from '@/types/gameplay';

import { JsonlFileLoader, ReplayEventOverlay } from '@/components/audit/replay';
import { EventTimeline } from '@/components/audit/timeline';
import { ModalOverlay } from '@/components/customizer/dialogs/ModalOverlay';
import { AppIcon } from '@/components/ui/AppIcon';

import type { ReplayViewTab, ReplayProjection } from './GameReplayPage.types';
import type { IReplayBattleRules } from './replayBattleRules';

import { ReplayBattleRules } from './GameReplayPage.header';
import styles from './GameReplayPage.module.css';

interface IReplayDetailsProps {
  readonly compact: boolean;
  readonly detailsOpen: boolean;
  readonly onCloseDetails: () => void;
  readonly battleRules?: IReplayBattleRules;
}

interface ReplaySidebarProps {
  readonly activeTab: ReplayViewTab;
  readonly activeEvents: readonly IBaseEvent[];
  readonly currentDescription?: string;
  readonly source: 'upload' | 'demo' | 'match' | null;
  readonly replay: ReplayProjection;
  readonly uploadSummary: {
    readonly count: number;
    readonly minTurn: number | undefined;
    readonly maxTurn: number | undefined;
  };
  readonly uploadedFilename: string | null;
  readonly onClearUpload: () => void;
  readonly onEventsLoaded: (
    events: readonly IGameEvent[],
    filename: string,
  ) => void;
  readonly onEventClick: (event: IBaseEvent) => void;
  readonly onTabChange: (tab: ReplayViewTab) => void;
}

export function ReplaySidebar({
  compact,
  detailsOpen,
  onCloseDetails,
  battleRules,
  ...sidebar
}: ReplaySidebarProps & IReplayDetailsProps): React.ReactElement {
  const heading = useId();
  if (!compact) return <ReplayDetails {...sidebar} battleRules={battleRules} />;
  return (
    <ModalOverlay
      isOpen={detailsOpen}
      onClose={onCloseDetails}
      ariaLabelledBy={heading}
      topLayer
      className={styles.details}
    >
      <div className="border-border-theme-subtle flex shrink-0 items-center justify-between border-b px-3">
        <h2 id={heading} className="text-text-theme-primary font-semibold">
          Replay details
        </h2>
        <button
          type="button"
          className="text-text-theme-secondary hover:text-text-theme-primary touch-target grid place-items-center rounded"
          aria-label="Close replay details"
          onClick={onCloseDetails}
        >
          <AppIcon name="close" size="control" aria-hidden="true" />
        </button>
      </div>
      <ReplayDetails {...sidebar} battleRules={battleRules} />
    </ModalOverlay>
  );
}

function ReplayDetails({
  battleRules,
  activeTab,
  activeEvents,
  currentDescription,
  source,
  replay,
  uploadSummary,
  uploadedFilename,
  onClearUpload,
  onEventsLoaded,
  onEventClick,
  onTabChange,
}: ReplaySidebarProps &
  Pick<IReplayDetailsProps, 'battleRules'>): React.ReactElement {
  return (
    <div className="border-border-theme-subtle bg-surface-deep flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain lg:w-80 lg:flex-none lg:border-r">
      <div
        className={`border-border-theme-subtle shrink-0 p-2 lg:border-b lg:p-3 ${uploadedFilename ? 'order-last mt-auto border-t lg:order-none lg:mt-0 lg:border-t-0' : 'border-b'}`}
      >
        <JsonlFileLoader
          onEventsLoaded={onEventsLoaded}
          onClearUpload={onClearUpload}
          uploadedFilename={uploadedFilename}
          loadedLabel={source === 'match' ? 'loaded from match log' : 'loaded'}
          clearLabel={source === 'upload' ? 'clear upload' : 'clear replay'}
          clearAriaLabel={
            source === 'upload'
              ? 'Clear uploaded file'
              : source === 'demo'
                ? 'Clear demo replay'
                : 'Clear match-log replay'
          }
          eventCount={uploadSummary.count}
          minTurn={uploadSummary.minTurn}
          maxTurn={uploadSummary.maxTurn}
        />
      </div>
      <ReplayTabs activeTab={activeTab} onTabChange={onTabChange} />
      <div className="shrink-0 p-2 lg:p-3">
        {activeTab === 'timeline' ? (
          <section aria-label="Current event">
            <CurrentReplayEvent
              replay={replay}
              description={currentDescription}
            />
          </section>
        ) : (
          <EventTimeline
            events={activeEvents}
            onEventClick={onEventClick}
            selectedEventId={replay.currentEvent?.id}
            maxHeight="none"
          />
        )}
      </div>
      {battleRules && <ReplayBattleRules battleRules={battleRules} />}
    </div>
  );
}

function ReplayTabs({
  activeTab,
  onTabChange,
}: {
  readonly activeTab: ReplayViewTab;
  readonly onTabChange: (tab: ReplayViewTab) => void;
}): React.ReactElement {
  return (
    <div className="border-border-theme-subtle bg-surface-deep sticky top-0 z-20 flex shrink-0 border-b">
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
        All Events
      </ReplayTabButton>
    </div>
  );
}

function ReplayTabButton({
  children,
  isActive,
  onClick,
}: {
  readonly children: React.ReactNode;
  readonly isActive: boolean;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      onClick={onClick}
      className={`touch-target flex-1 px-3 py-2 text-sm font-medium transition-colors ${
        isActive
          ? 'text-accent border-accent bg-surface-base/50 border-b-2'
          : 'text-text-theme-secondary hover:text-text-theme-primary'
      }`}
    >
      {children}
    </button>
  );
}

function CurrentReplayEvent({
  replay,
  description,
}: {
  readonly replay: ReplayProjection;
  readonly description?: string;
}): React.ReactElement {
  if (replay.currentEvent) {
    return (
      <ReplayEventOverlay
        event={replay.currentEvent}
        description={description}
        eventIndex={replay.currentIndex}
        totalEvents={replay.totalEvents}
        position="inline"
      />
    );
  }

  return (
    <div className="text-text-theme-muted py-8 text-center">
      <p>No event at current position</p>
      <p className="mt-1 text-sm">Use controls to navigate</p>
    </div>
  );
}
