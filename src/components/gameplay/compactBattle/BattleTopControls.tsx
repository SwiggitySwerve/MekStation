import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GameStatus } from '@/types/gameplay';

import type { IBattlePanelControls } from './useBattlePanels';

import { viewerSideOf } from '../GameplayLayout.types';
import { shownBattleGoal } from '../turnSequence/shownBattleGoal';
import { turnStage, turnInstruction } from '../turnSequence/turnPresentation';
import { COMPACT_MAP_GROUPS, useBattleSurface } from './BattleSurface';
import styles from './CompactBattle.module.css';
import mapStyles from './MapTools.module.css';
import { battlePanelTrigger } from './useBattlePanels';

const toolIcons = {
  View: <AppIcon name="map" />,
  Terrain: <AppIcon name="terrain" />,
  Targeting: <AppIcon name="encounter" className="size-5" />,
};

/** Each mobile group owns the same row of actions until its next tap. */
function BattleTools({
  view,
  panel,
  show,
  history,
}: IBattlePanelControls & { readonly history: React.ReactNode }) {
  const section = useBattleSurface()?.mapSection;
  const menu = React.useRef<HTMLButtonElement>(null);
  const reading = view.layout?.eventLogCollapsed === false;
  const wasReading = React.useRef(reading);
  React.useEffect(() => {
    // The native dialog restores the list button first. Its containing row
    // has folded away, so focus the still-visible menu once it closes.
    if (wasReading.current && !reading && !panel && !view.serverBattle?.paused)
      menu.current?.focus({ preventScroll: true });
    wasReading.current = reading;
  }, [panel, reading, view.serverBattle?.paused]);
  return (
    <div
      className={`${mapStyles.parents} ${styles.roundTools}`}
      role="group"
      aria-label="Battle tools"
      data-minimap-avoid
    >
      <button
        type="button"
        ref={menu}
        data-map-fit-inset
        data-testid="compact-menu"
        {...battlePanelTrigger(panel, show)('menu')}
        title="Battle menu"
        aria-label="Battle menu"
      >
        <AppIcon name="menu" className="size-5" />
      </button>
      <div className={mapStyles.history} hidden={panel !== 'menu' && !reading}>
        {history}
      </div>
      {COMPACT_MAP_GROUPS.map(
        (name) =>
          (!view.controls.view3d.active || name === 'View') && (
            <button
              key={name}
              type="button"
              data-map-fit-inset
              data-testid={
                name === 'View'
                  ? 'compact-map'
                  : 'compact-' + name.toLowerCase()
              }
              data-map-panel-trigger={name === 'View' ? true : undefined}
              title={name === 'View' ? 'Map' : name}
              aria-label={name === 'View' ? 'Map' : name}
              aria-expanded={panel === 'map' && section === name}
              aria-controls="compact-battle-panel"
              onClick={(event) => show('map', event.currentTarget, name)}
            >
              {toolIcons[name]}
            </button>
          ),
      )}
    </div>
  );
}

/**
 * How many units still owe an action. A press centers the map on the unit that
 * acts now, further presses on those after it, as far as the viewer knows them.
 */
function PendingUnits({
  view,
}: Pick<IBattlePanelControls, 'view'>): React.ReactElement | null {
  const { phaseQueueProjection: queue, controls } = view;
  const [shown, setShown] = React.useState<string | null>(null);
  const { activeUnitId: active, unresolvedUnits: pending } = queue;
  React.useEffect(() => setShown(null), [active, queue.phase, queue.round]);
  if (pending.length === 0) return null;
  const known = [
    ...pending.filter((id) => id === active),
    ...pending.filter((id) => id !== active),
  ].filter((id) => controls.locatedUnitIds.has(id));
  const next = known[(known.indexOf(shown ?? '') + 1) % known.length];
  const label = `${pending.length} left to act`;
  return (
    <span className={styles.pendingSlot}>
      <button
        type="button"
        className={styles.pending}
        data-testid="compact-pending"
        data-map-fit-inset
        data-minimap-avoid
        disabled={!next}
        aria-label={
          next
            ? `${label}. Show ${view.isHiddenFromViewer(next) ? 'Unknown Contact' : view.eventActorLookup[next]}`
            : label
        }
        title={next ? 'Show the next unit to act' : undefined}
        onClick={() => {
          controls.centerOnUnit(next);
          setShown(next);
        }}
      >
        <strong>{pending.length}</strong>{' '}
        <span>{pending.length === 1 ? 'Unit' : 'Units'} Left</span>
      </button>
    </span>
  );
}

/** One phase pill and right-edge tool column for all player battles. */
export function BattleTopControls({
  view,
  panel,
  show,
  history,
}: IBattlePanelControls & {
  readonly history: React.ReactNode;
}): React.ReactElement {
  const { session } = view;
  const state = session.currentState;
  const descriptionId = React.useId();
  const finished = state.status === GameStatus.Completed;
  const instruction = turnInstruction(state, viewerSideOf(view));
  const stage = turnStage(state, view.serverBattle?.sideNames);
  const goal = shownBattleGoal(
    state,
    session.config.turnLimit,
    viewerSideOf(view),
  );
  const trigger = battlePanelTrigger(panel, show);
  return (
    <div className={styles.row}>
      {/* Round and phase head every battle; there is no page above them. */}
      <h1 className={styles.heading}>
        <button
          type="button"
          data-testid="compact-status"
          data-map-fit-inset
          {...trigger('roster')}
          className={styles.status}
          data-minimap-avoid
          title={instruction}
          aria-describedby={descriptionId}
        >
          <span>
            <small data-testid="turn-number">Round {state.turn}</small>{' '}
            {finished && (
              <span aria-hidden="true" className={styles.resultDot}>
                ·{' '}
              </span>
            )}
            <strong data-testid="phase-name" title={instruction}>
              {stage}
            </strong>{' '}
            {/* The open list has both in full. */}
            {finished && (
              <small>
                <span className={styles.inspectUnits}>Inspect Units</span>
                {panel === 'roster' && (
                  <span className={styles.backToResult}>Back to Result</span>
                )}
              </small>
            )}
            {!finished && panel !== 'roster' && (
              <small data-testid="battle-goal" title={goal.detail}>
                {goal.label}
              </small>
            )}
            {!finished && panel !== 'roster' && goal.standing && (
              <small data-testid="battle-standing" title={goal.standing}>
                {goal.standing}
              </small>
            )}
            <span className="sr-only"> Turn order</span>
          </span>
          <AppIcon
            name={panel === 'roster' ? 'chevron-up' : 'chevron-down'}
            size="inline"
          />
        </button>
        {view.serverBattle?.watching && !view.serverBattle.detailsAction && (
          <span className={styles.watching} data-map-fit-inset>
            {view.serverBattle.watching}
          </span>
        )}
      </h1>
      <PendingUnits view={view} />
      <span id={descriptionId} hidden>
        {view.phaseAdvanceControl?.disabledReason || instruction}
      </span>
      <BattleTools view={view} panel={panel} show={show} history={history} />
    </div>
  );
}
