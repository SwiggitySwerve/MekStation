import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GameStatus } from '@/types/gameplay';

import type { IBattlePanelControls } from './useBattlePanels';

import { viewerSideOf } from '../GameplayLayout.types';
import { shownBattleGoal } from '../turnSequence/shownBattleGoal';
import { turnStage, turnInstruction } from '../turnSequence/turnPresentation';
import { battleStyles as styles } from './battleStyles';
import {
  BattleOutlet,
  COMPACT_MAP_GROUPS,
  useBattleSurface,
} from './BattleSurface';
import mapStyles from './MapTools.module.css';
import { battlePanelTrigger } from './useBattlePanels';

const toolIcons = {
  View: <AppIcon name="map" />,
  Terrain: <AppIcon name="terrain" />,
  Targeting: <AppIcon name="aim" className="size-5" />,
};

/** Each mobile group owns the same row of actions until its next tap. */
function BattleTools({ view, panel, show }: IBattlePanelControls) {
  const surface = useBattleSurface();
  const section = surface?.mapSection;
  const phone = surface?.phone;
  const open =
    panel === 'menu' ||
    (phone && (panel === 'map' || panel === 'equipment' || panel === 'volley'));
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
  const tools = (
    <>
      {phone && (
        <button
          type="button"
          data-testid="battle-equipment"
          title="Unit actions"
          aria-label="Unit actions"
          {...battlePanelTrigger(panel, show)('equipment')}
        >
          <AppIcon name="settings" className="size-5" />
        </button>
      )}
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
              data-map-panel-trigger={
                !phone && name === 'View' ? true : undefined
              }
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
    </>
  );
  return (
    <div
      className={
        !phone
          ? `${mapStyles.parents} ${styles.roundTools}`
          : surface?.finished
            ? // Beside the result, on glass of its own: there is no bar.
              `${styles.phoneMenu} ${styles.pill}`
            : styles.phoneMenu
      }
      role="group"
      aria-label="Battle tools"
      data-minimap-avoid
    >
      <button
        type="button"
        ref={menu}
        data-map-fit-inset
        data-testid="compact-menu"
        data-map-panel-trigger={phone || undefined}
        aria-controls="compact-battle-panel"
        aria-expanded={!!open}
        onClick={(event) =>
          show(open && panel ? panel : 'menu', event.currentTarget, section)
        }
        title="Battle menu"
        aria-label="Battle menu"
      >
        <AppIcon name="menu" className="size-5" />
      </button>
      {phone ? <BattleOutlet into="tools">{tools}</BattleOutlet> : tools}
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
        {/* One short word at every size: the line covers the board. */}
        <span>Left</span>
      </button>
    </span>
  );
}

/** Round, phase and right-edge tools for every player battle. */
export function BattleTopControls({
  view,
  panel,
  show,
}: IBattlePanelControls): React.ReactElement {
  const { session } = view;
  const phone = useBattleSurface()?.phone;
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
    <div
      className={finished ? styles.row : `${styles.row} ${styles.turnRow}`}
      data-testid={phone ? 'compact-round-bar' : undefined}
    >
      {/* The one painted line behind the parts of the bar. */}
      {!finished && <span className={styles.plate} aria-hidden="true" />}
      {/* Round and phase head every battle; there is no page above them. */}
      <h1 className={styles.heading}>
        <button
          type="button"
          data-testid="compact-status"
          data-map-fit-inset
          {...trigger('roster')}
          className={
            finished ? `${styles.status} ${styles.pill}` : styles.status
          }
          data-minimap-avoid
          // The goal takes no room on the bar: it is here and in the open list.
          title={
            finished
              ? instruction
              : [instruction, `Goal: ${goal.label}`, goal.standing]
                  .filter(Boolean)
                  .join('\n')
          }
          // A result is read from its own words.
          aria-label={
            finished ? undefined : `Round ${state.turn} ${stage}, Turn Order`
          }
          aria-describedby={descriptionId}
        >
          <span className={finished ? undefined : styles.livePhase}>
            <small data-testid="turn-number" className={styles.roundNumber}>
              Round <b>{state.turn}</b>
            </small>{' '}
            {finished && (
              <span aria-hidden="true" className={styles.resultDot}>
                ·{' '}
              </span>
            )}
            <span className={finished ? undefined : styles.phaseInfo}>
              <strong data-testid="phase-name">{stage}</strong>{' '}
              {/* The open list has both in full. */}
              {finished && (
                <small>
                  <span className={styles.inspectUnits}>Inspect Units</span>
                  {panel === 'roster' && (
                    <span className={styles.backToResult}>Back to Result</span>
                  )}
                </small>
              )}
            </span>
            {finished && <span className="sr-only"> Turn Order</span>}
          </span>
          {/* The line of a battle in play has no room for an arrow: the open
              list shows in the colour of its button. */}
          {finished && (
            <AppIcon
              name={panel === 'roster' ? 'chevron-up' : 'chevron-down'}
              size="inline"
            />
          )}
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
      <BattleTools view={view} panel={panel} show={show} />
    </div>
  );
}
