import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GamePhase, GameStatus } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { movementDecision } from '../MovementIntentComposer/movementDecision';
import type { TacticalTurnRailProps } from '../TacticalTurnRail';
import type { IBattlePanelControls, BattlePanelHost } from './useBattlePanels';

import { AttackIntentComposer } from '../AttackIntentComposer';
import { LockInSummary } from '../MovementIntentComposer/LockInSummary';
import { MOVEMENT_TYPE_LABEL } from '../movementTypeLabels';
import { PassActivation } from '../TacticalTurnRail/PassActivation';
import { PhaseAdvanceControl } from '../TacticalTurnRail/TacticalTurnRail.advance';
import { shortUnitLabels } from '../TacticalTurnRail/TacticalTurnRail.labels';
import { turnStage } from '../turnSequence/turnPresentation';
import { VolleyReview } from '../turnSequence/TurnReadout';
import { useBattleSurface } from './BattleSurface';
import { BattleTopControls } from './BattleTopControls';
import { BattleUnitChip } from './BattleUnitChip';
import styles from './CompactBattle.module.css';
import { FocusedMovementEffects } from './FocusedMovementEffects';
import { battlePanelTrigger } from './useBattlePanels';

export interface IControls extends IBattlePanelControls {
  readonly choosing: boolean;
}

type MovementDecision = ReturnType<typeof movementDecision> | null;

function OrderStep({
  view,
  decision,
}: {
  readonly view: IGameplayLayoutViewProps;
  readonly decision: MovementDecision;
}): React.ReactElement {
  const { session } = view;
  const phase = session.currentState.phase;
  if (view.shellMode === 'gm') return <>Game Master Tools</>;
  if (phase === GamePhase.PhysicalAttack) return <>Melee orders</>;
  if (!decision) return <>Orders</>;
  const { nextStep, selected, affordableBudgets } = decision;
  if (nextStep === 'plot-or-stay')
    return (
      <>
        Plot or stay<small>Tap a hex to move</small>
      </>
    );
  if (nextStep === 'recompose')
    return (
      <>
        Edit route<small>No valid mode</small>
      </>
    );
  if (nextStep === 'choose-mode') {
    const risk = affordableBudgets.some((b) => b.checks?.length);
    return <>Choose mode{risk && <small>Review rolls</small>}</>;
  }
  const checks = selected?.checks?.length;
  return (
    <>
      {selected && MOVEMENT_TYPE_LABEL[selected.mode]} · {selected?.ledgerMp} MP
      {checks ? (
        <small>
          {checks} piloting {checks === 1 ? 'roll' : 'rolls'}
        </small>
      ) : null}
    </>
  );
}

/** Whether this player gives the orders of the unit whose turn it is. */
function commandsActiveUnit({
  phaseQueueProjection: queue,
  playerSide,
  serverBattle,
  commandedBy,
}: IGameplayLayoutViewProps): boolean {
  // A teammate's unit is on this side, but its orders are not this player's.
  return (
    queue.activeUnitId != null &&
    !serverBattle?.watching &&
    queue.activeSide === playerSide &&
    !commandedBy(queue.activeUnitId)
  );
}

/**
 * Whether Pass stands in the bottom row, where the open movement tools leave
 * it room. The firing wheel owns Hold Fire and Undo. Show Pass as a fallback
 * when the actor cannot shoot, and on desktop for melee and for a unit that
 * Hold cannot keep where it is.
 */
export function passStandsInRow({
  view,
  desktop,
  choosing,
  shooting,
  passOnly,
  holds,
}: {
  readonly view: IGameplayLayoutViewProps;
  readonly desktop: boolean;
  readonly choosing: boolean;
  readonly shooting: boolean;
  readonly passOnly: boolean;
  /** The unit stays with Hold, on the board or in the movement tools. */
  readonly holds: boolean;
}): boolean {
  if (choosing || shooting || holds) return false;
  return (
    desktop ||
    (view.session.currentState.phase === GamePhase.WeaponAttack &&
      commandsActiveUnit(view) &&
      (passOnly || !!view.serverBattle?.missingProfile))
  );
}

/** The letters of a name that a narrow and a wide board have room for. */
const NAME_ROOM = { narrow: 10, wide: 28 };

/**
 * A long name cut as one text; the style sheet shows the part that only a wide
 * board has room for. The button's own name has the whole text.
 */
function ShortenedName({
  name,
}: {
  readonly name: string;
}): React.ReactElement {
  const letters = Array.from(name);
  if (letters.length <= NAME_ROOM.narrow) return <>{name}</>;
  const start = letters
    .slice(0, NAME_ROOM.narrow - 1)
    .join('')
    .trimEnd();
  const whole = letters.length <= NAME_ROOM.wide;
  const shown = whole
    ? name
    : letters
        .slice(0, NAME_ROOM.wide - 1)
        .join('')
        .trimEnd();
  return (
    <>
      {start}
      <span className={styles.wideName}>{shown.slice(start.length)}</span>
      <span className={whole ? styles.narrowCut : undefined}>…</span>
    </>
  );
}

// The roster can be looking at a different unit. Only name an active
// teammate's visible unit here, never an opposing order or hidden contact.
function HostedTurn({ view }: { readonly view: IGameplayLayoutViewProps }) {
  const { activeUnitId: id, activeSide } = view.phaseQueueProjection;
  const commander =
    id && activeSide === view.playerSide && view.commandedBy(id);
  if (!commander) {
    const opponent = view.serverBattle?.opponentName;
    return (
      <span className={styles.opponentTurn}>
        {opponent ? <ShortenedName name={opponent} /> : 'Opponent'}’s Turn
      </span>
    );
  }
  const allies = view.session.units.filter(
    (unit) =>
      unit.side === view.playerSide && !view.isHiddenFromViewer(unit.id),
  );
  const name = shortUnitLabels(allies, 'pill').get(id);
  return (
    <>
      {commander}’s Turn
      {name && <span className="block font-normal">{name}</span>}
    </>
  );
}

/** The commit and the Orders opener stay separate touch targets. */
export function BattleControls({
  view,
  choosing,
  panel,
  show,
  history,
  passOnly,
  passBeside,
  holdHost,
  passControl,
  decision,
  commitHost,
  facingHost,
  setFeedback,
  setSystems,
  stepsFolded,
}: IControls & {
  readonly history: React.ReactNode;
  /** Why the unit can only pass now, in a word or two. */
  readonly passOnly: string | undefined;
  /** Pass stands in the bottom row (`passStandsInRow`). */
  readonly passBeside: boolean;
  /** Where the movement tools put their Hold button while they are closed. */
  readonly holdHost?: BattlePanelHost;
  readonly passControl?: TacticalTurnRailProps['passControl'];
  readonly decision: MovementDecision;
  readonly facingHost: BattlePanelHost;
  readonly commitHost?: BattlePanelHost;
  readonly setFeedback: BattlePanelHost;
  readonly setSystems: BattlePanelHost;
  /** The strip of automatic steps stands folded beside the map key. */
  readonly stepsFolded: boolean;
}): React.ReactElement {
  const {
    session,
    phaseQueueProjection: queue,
    phaseAdvanceControl: advance,
  } = view;
  const state = session.currentState;
  const active = queue.activeUnitId;
  const watching = view.serverBattle?.watching;
  const surface = useBattleSurface();
  const shooting = surface?.shooting;
  const summaryId = surface?.directSummaryId;
  const shots = surface?.volley?.shots.length ?? 0;
  const closingShots = !!surface?.finished && panel === 'log';
  const reviewLabel =
    surface?.finished && shots === 1 ? '1 Shot' : `${shots} Shots`;
  const local = commandsActiveUnit(view);
  const trigger = battlePanelTrigger(panel, show);
  const firingPhase = state.phase === GamePhase.WeaponAttack;
  const gmTools = view.shellMode === 'gm';
  const moving = !!decision && !passOnly;
  const hosted = view.serverBattle?.mode === 'hosted';
  const startMove = hosted && moving && decision.nextStep === 'plot-or-stay';
  const primaryMove =
    startMove && panel !== 'orders' && panel !== 'details' && !surface?.turning;
  const checks = moving ? decision.rollCount : 0;
  const warningLabel = `Review ${checks} piloting roll${checks === 1 ? '' : 's'}`;
  const toolsOpen = panel === 'orders' && !surface?.turning;
  // One of the two lands the unit, the other keeps it in the air.
  const either = moving && passControl?.stay === 'both';
  const passNote = passOnly ?? (either ? 'Stays Up' : undefined);
  return (
    <div
      className={styles.controls}
      data-testid="compact-controls"
      data-steps-folded={stepsFolded || undefined}
    >
      <BattleTopControls
        view={view}
        history={history}
        panel={panel}
        show={show}
      />
      <div className={`${styles.row} ${styles.bottom}`}>
        <div className={styles.crew} data-testid="compact-unit-controls">
          <div
            className={styles.effectsRow}
            hidden={!!shooting || panel === 'log'}
            data-map-fit-inset
          >
            <FocusedMovementEffects
              view={view}
              unitId={surface?.focusedId ?? (local ? active : null)}
            />
            {!choosing && local && checks > 0 && (
              <button
                type="button"
                className={styles.risk}
                {...trigger('checks')}
                data-testid="movement-risk"
                data-map-fit-inset
                aria-label={warningLabel}
                title={warningLabel}
              >
                <AppIcon name="warning" className="size-5" />
              </button>
            )}
          </div>
          <div
            ref={setSystems}
            className={styles.systems}
            hidden={choosing || panel === 'log' || panel === 'team'}
            data-map-fit-inset
          />
          <BattleUnitChip view={view} panel={panel} show={show} />
        </div>
        {shots > 0 && (
          <button
            type="button"
            data-map-fit-inset
            className={styles.review}
            {...trigger('log')}
            aria-controls="compact-shot-results"
            aria-label={
              closingShots ? undefined : `Review ${reviewLabel.toLowerCase()}`
            }
          >
            {surface?.finished ? (
              closingShots ? (
                'Close Shots'
              ) : (
                reviewLabel
              )
            ) : (
              <>
                <AppIcon
                  name={panel === 'log' ? 'close' : 'list'}
                  size="inline"
                />
                {shots}
              </>
            )}
          </button>
        )}
        <div
          ref={facingHost}
          hidden={!moving || choosing}
          className={styles.facing}
          data-map-fit-inset
        />
        {holdHost && (
          <div
            data-map-fit-inset
            data-testid="compact-hold"
            className={styles.passTurn}
          >
            {either && <small>Lands</small>}
            <div ref={holdHost} />
          </div>
        )}
        {passBeside && passControl && (
          <div
            data-map-fit-inset
            data-testid="compact-pass"
            className={styles.passTurn}
          >
            {passNote && <small>{passNote}</small>}
            <PassActivation control={passControl} />
          </div>
        )}
        {watching && view.serverBattle?.detailsAction && (
          <button
            type="button"
            data-testid="compact-details-action"
            data-map-fit-inset
            className={`${styles.orders} ${styles.gmTools}`}
            {...trigger('details')}
          >
            <span>{view.serverBattle.detailsAction}</span>
            <AppIcon name="eye" size="inline" />
          </button>
        )}
        {!watching &&
          state.status !== GameStatus.Completed &&
          !choosing &&
          !shooting &&
          (gmTools || !firingPhase || (!!advance && !local)) &&
          (local || !advance ? (
            <button
              type="button"
              data-testid="compact-orders"
              data-map-fit-inset
              className={
                startMove
                  ? `${styles.moveButton} ${styles.startMove} ${primaryMove ? styles.primaryMove : ''}`
                  : moving
                    ? styles.moveButton
                    : styles.orders
              }
              data-move-step={decision?.nextStep}
              {...trigger('orders')}
              aria-expanded={
                panel === 'orders' || (moving && surface?.turning === true)
              }
              title={moving ? 'Movement' : undefined}
            >
              {summaryId && decision?.selected ? (
                <>
                  <span
                    className="sr-only"
                    aria-live="polite"
                    aria-atomic="true"
                  >
                    Edit route and facing.
                    <LockInSummary
                      id={summaryId}
                      budget={decision.selected}
                      facing={view.composerDockContext?.finalFacing}
                      placement="board"
                    />
                  </span>
                </>
              ) : (
                <span
                  className={moving ? 'sr-only' : undefined}
                  aria-live="polite"
                  aria-atomic="true"
                >
                  {passOnly ? (
                    <>
                      Pass<small>{passOnly}</small>
                    </>
                  ) : (
                    <OrderStep view={view} decision={decision} />
                  )}
                </span>
              )}
              {moving ? (
                <>
                  <AppIcon
                    name="route"
                    size={startMove ? 'control' : 'toolbar'}
                    data-route-icon=""
                  />
                  {startMove ? (
                    <span>
                      Move
                      {passControl &&
                        !passBeside &&
                        !holdHost &&
                        !toolsOpen && (
                          <span className={styles.orStay}>
                            {passControl.stay === 'pass'
                              ? ' or Pass'
                              : ' or Hold'}
                          </span>
                        )}
                    </span>
                  ) : (
                    hosted && (
                      <span data-button-word aria-hidden="true">
                        {decision.nextStep === 'choose-mode' ? 'Mode' : 'Edit'}
                      </span>
                    )
                  )}
                </>
              ) : (
                <AppIcon
                  name={
                    gmTools
                      ? 'edit'
                      : state.phase === GamePhase.PhysicalAttack
                        ? 'mech'
                        : panel === 'orders'
                          ? 'chevron-down'
                          : 'chevron-up'
                  }
                  size="inline"
                />
              )}
            </button>
          ) : (
            <div data-map-fit-inset className={styles.advance}>
              <PhaseAdvanceControl
                key={`${state.turn}-${turnStage(state)}`}
                waitingText={
                  hosted && advance.waiting ? (
                    <HostedTurn view={view} />
                  ) : undefined
                }
                control={panel ? { ...advance, hotkey: undefined } : advance}
              />
            </div>
          ))}
        {commitHost && (
          <div
            data-map-fit-inset
            data-round-commit
            className={styles.directCommit}
            ref={commitHost}
          />
        )}
      </div>
      {shots > 0 && !choosing && (
        <div
          id="compact-shot-results"
          className={styles.resultAnchor}
          hidden={panel !== 'log'}
        >
          {panel === 'log' && (
            <VolleyReview
              state={state}
              events={view.visibleEvents}
              names={view.eventActorLookup}
              weaponNames={view.eventWeaponLookup}
              compact
            />
          )}
        </div>
      )}
      {shooting && !choosing && (
        <AttackIntentComposer
          key={shooting.key}
          context={shooting.context}
          compact
        />
      )}
      <div data-map-fit-inset className={styles.moveNotice} ref={setFeedback} />
    </div>
  );
}
