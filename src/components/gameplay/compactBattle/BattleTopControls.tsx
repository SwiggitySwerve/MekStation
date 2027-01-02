import React from 'react';

import { SideMark } from '@/components/multiplayer/SideMark';
import { AppIcon } from '@/components/ui/AppIcon';
import { GameStatus } from '@/types/gameplay';

import type { IBattlePanelControls } from './useBattlePanels';

import { ArrivalPickPrompt } from '../ArrivalOrders';
import { isComputerBattle, viewerSideOf } from '../GameplayLayout.types';
import { boardResult } from '../post-battle/battleResultBanner';
import { SandboxResetsSign } from '../sandbox/SandboxResetsSign';
import { SandboxStart } from '../sandbox/SandboxStart';
import { PhaseAdvanceControl } from '../TacticalTurnRail/TacticalTurnRail.advance';
import { pendingUnitIds } from '../TacticalTurnRail/TacticalTurnRail.status';
import { shownBattleGoal } from '../turnSequence/shownBattleGoal';
import { turnStage, turnInstruction } from '../turnSequence/turnPresentation';
import { BattleGoal } from './BattleGoal';
import { HostedTurn } from './BattleOrderLabels';
import { battleStyles as styles } from './battleStyles';
import {
  BattleOutlet,
  COMPACT_MAP_GROUPS,
  useBattleSurface,
} from './BattleSurface';
import {
  BattleMessage,
  BattleRow,
  BattleMessages,
  BattleWindow,
  MessageToggle,
} from './BattleWindow';
import mapStyles from './MapTools.module.css';
import { commandsActiveUnit } from './OrderCorner';
import { battlePanelTrigger } from './useBattlePanels';

const toolIcons = {
  View: <AppIcon name="map" />,
  Terrain: <AppIcon name="terrain" />,
  Targeting: <AppIcon name="aim" className="size-5" />,
};

/** The menu stays on the round bar when the map tools move to a rail. */
function BattleMenuTrigger({ view, panel, show }: IBattlePanelControls) {
  const surface = useBattleSurface();
  const section = surface?.mapSection;
  const phone = surface?.phone;
  const open =
    panel === 'menu' || (phone && (panel === 'map' || panel === 'equipment'));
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
      className={styles.menuTrigger}
      role="group"
      aria-label="Battle tools"
      data-minimap-avoid
    >
      <SandboxResetsSign panel={panel} show={show} />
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
      <SandboxStart sessionId={view.session.id} menu={menu} />
    </div>
  );
}

function MapTools({ view, panel, show }: IBattlePanelControls) {
  const surface = useBattleSurface();
  const section = surface?.mapSection;
  const phone = surface?.phone;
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
              data-map-fit-inset={!phone || undefined}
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
  return phone ? (
    <BattleOutlet into="tools">{tools}</BattleOutlet>
  ) : (
    <div
      className={`${mapStyles.parents} ${styles.roundTools}`}
      role="group"
      aria-label="Map tools"
      data-minimap-avoid
    >
      {tools}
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
  const { activeUnitId: active } = queue;
  const pending =
    useBattleSurface()?.pending ??
    pendingUnitIds(
      queue,
      view.isHiddenFromViewer,
      view.session.currentState.units,
    );
  React.useEffect(() => setShown(null), [active, queue.phase, queue.round]);
  if (pending.length === 0) return null;
  const known = pending.filter((id) => controls.locatedUnitIds.has(id));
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
  children,
  scrollBody,
  passControl,
}: IBattlePanelControls & {
  readonly children?: React.ReactNode;
  readonly passControl?: import('./PlayableBattle').IPlayableBattleProps['passControl'];
  readonly scrollBody?: React.RefObject<HTMLDivElement | null>;
}): React.ReactElement {
  const { session } = view;
  const surface = useBattleSurface();
  const phone = surface?.phone;
  const state = session.currentState;
  const descriptionId = React.useId();
  const finished = state.status === GameStatus.Completed;
  const viewer = viewerSideOf(view);
  const sideNames = view.serverBattle?.sideNames;
  const instruction = turnInstruction(state, viewer);
  const result = finished
    ? (view.serverBattle?.result ??
      boardResult(session, view.shellMode === 'gm' ? null : viewer, sideNames))
    : undefined;
  const stage = result?.stage ?? turnStage(state, sideNames);
  const goal = shownBattleGoal(state, session.config.turnLimit, viewer);
  const trigger = battlePanelTrigger(panel, show);
  const advance = view.phaseAdvanceControl;
  const { activeSide } = view.phaseQueueProjection;
  const waiting = !finished && !view.serverBattle?.watching && advance?.waiting;
  const ownTurn =
    !finished &&
    !waiting &&
    view.serverBattle?.mode === 'hosted' &&
    view.isPlayerTurn &&
    commandsActiveUnit(view);
  const expanded =
    panel === 'roster' || panel === 'messages' || panel === 'goal';
  // The aircraft dialog hides the equipment panel until it returns focus.
  const toolPanel =
    panel === 'equipment' && surface?.airOrderOpen ? null : panel;
  return (
    <>
      <BattleWindow
        at="round"
        className={styles.roundWindow}
        data-inspecting={
          (phone &&
            finished &&
            (panel === 'unit' || panel === 'roster' || panel === 'details')) ||
          undefined
        }
        data-reviewing={(phone && finished && panel === 'log') || undefined}
        data-movement-list={!!surface?.movementActor || undefined}
        data-expanded={expanded || undefined}
        data-split-glass={(expanded && !finished) || undefined}
      >
        <div
          className={`${styles.row} ${styles.turnRow}`}
          data-testid={phone ? 'compact-round-bar' : undefined}
        >
          {/* Round and phase head every battle; there is no page above them. */}
          <h1
            className={styles.heading}
            aria-label={
              isComputerBattle(view)
                ? `AI vs AI · Spectator Mode Round ${state.turn} ${stage}`
                : undefined
            }
          >
            {isComputerBattle(view) && (
              <span className="sr-only">AI vs AI · Spectator Mode </span>
            )}
            <button
              type="button"
              data-testid="compact-status"
              data-map-fit-inset
              {...trigger('roster')}
              className={styles.status}
              data-minimap-avoid
              // The menu also offers this hint to touch and keyboard users.
              title={
                finished
                  ? (result?.named ?? instruction)
                  : [
                      `Round ${state.turn}`,
                      instruction,
                      `Goal: ${goal.label}`,
                      goal.standing,
                    ]
                      .filter(Boolean)
                      .join('\n')
              }
              // Keep the spoken round even when the bar draws only an R.
              aria-label={
                finished
                  ? `Round ${state.turn} ${stage} ${expanded ? 'Back to Result' : 'Inspect Units'} Turn Order`
                  : `Round ${state.turn} ${stage}, Turn Order`
              }
              aria-describedby={descriptionId}
            >
              <span className={styles.livePhase}>
                <small data-testid="turn-number" className={styles.roundNumber}>
                  {/* A narrow bar draws "R" in place of the word: WCAG 2.5.3
                      reads shown text against the button's name. */}
                  <span>
                    <span>Round</span>
                  </span>{' '}
                  <b>{state.turn}</b>
                </small>{' '}
                {result?.icon && (
                  <AppIcon
                    name={result.icon}
                    size="inline"
                    className={styles.outcome}
                  />
                )}
                <strong data-testid="phase-name" className={styles.phaseInfo}>
                  {stage}
                </strong>
              </span>
              {finished && (
                <AppIcon
                  name={expanded ? 'chevron-up' : 'chevron-down'}
                  size="inline"
                />
              )}
            </button>
            {view.serverBattle?.watching &&
              !view.serverBattle.detailsAction && (
                <span className={styles.watching} data-map-fit-inset>
                  {view.serverBattle.watching}
                </span>
              )}
          </h1>
          {!finished && <PendingUnits view={view} />}
          {ownTurn && (
            <span className={styles.waiting} data-map-fit-inset role="status">
              Your Turn
            </span>
          )}
          {waiting && (
            <div
              className={styles.waiting}
              data-map-fit-inset
              data-side={activeSide}
            >
              <SideMark side={activeSide} />
              <PhaseAdvanceControl
                control={advance}
                waitingText={
                  view.serverBattle?.mode === 'hosted' ? (
                    <HostedTurn view={view} />
                  ) : undefined
                }
              />
            </div>
          )}
          <span id={descriptionId} hidden>
            {view.phaseAdvanceControl?.disabledReason || instruction}
          </span>
          <MessageToggle
            open={panel === 'messages'}
            onClick={trigger('messages').onClick}
            onEmpty={surface?.dismissPanel}
          />
          <BattleMenuTrigger view={view} panel={toolPanel} show={show} />
        </div>
        <div
          className={
            expanded && !finished ? styles.roundFlyout : styles.roundBody
          }
          data-battle-scroll
          tabIndex={expanded ? -1 : undefined}
          ref={expanded ? scrollBody : undefined}
          id={expanded ? 'compact-battle-panel' : undefined}
          data-testid={expanded ? 'compact-panel' : undefined}
          data-battle-panel={expanded ? panel : undefined}
          data-map-label-inset
        >
          {/* The phone's order menu covers it, and asks for the hex itself. */}
          {view.controls.arrival && panel !== 'equipment' && (
            <ArrivalPickPrompt
              arrival={view.controls.arrival}
              marked={!view.controls.view3d.active}
            />
          )}
          {view.serverBattle?.notice}
          {finished && !view.serverBattle?.result && (
            <BattleRow data-battle-result="" data-testid="spectator-results">
              <span>{result?.reason ?? 'Battle complete'}</span>
            </BattleRow>
          )}
          {view.serverBattle?.missingProfile && (
            <BattleMessage priority="waiting">
              {view.serverBattle.missingProfile === 'loading' ? (
                <>
                  <AppIcon
                    name="loader"
                    size="inline"
                    className="animate-spin"
                  />
                  <span>Loading unit data</span>
                </>
              ) : (
                <span>
                  Unit data unavailable.
                  {passControl &&
                    (passControl.endsPhase
                      ? ' You can end this phase.'
                      : ' You can pass this activation.')}
                </span>
              )}
            </BattleMessage>
          )}
          <BattleMessages expanded={panel === 'messages'} />
          {panel === 'goal' && <BattleGoal view={view} />}
          {children}
        </div>
      </BattleWindow>
      <MapTools view={view} panel={toolPanel} show={show} />
    </>
  );
}
