import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GamePhase, GameStatus } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { TacticalTurnRailProps } from '../TacticalTurnRail';
import type { IBattlePanels } from './useBattlePanels';

import { SandboxFinishedActions } from '../sandbox/SandboxFinishedActions';
import { PassActivation } from '../TacticalTurnRail/PassActivation';
import { PhaseAdvanceControl } from '../TacticalTurnRail/TacticalTurnRail.advance';
import { turnStage } from '../turnSequence/turnPresentation';
import { type MovementDecision } from './BattleOrderLabels';
import { battleStyles as styles } from './battleStyles';
import { useBattleSurface } from './BattleSurface';
import { MoveOrders } from './MoveOrders';
import { OrdersOpener } from './OrdersOpener';
import { battlePanelTrigger } from './useBattlePanels';
import { useTakeBackOrder } from './useTakeBackOrder';

/** Whether this player gives the orders of the unit whose turn it is. */
export function commandsActiveUnit({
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

export interface IOrderCornerProps {
  readonly view: IGameplayLayoutViewProps;
  readonly panels: IBattlePanels;
  /** The orders of the unit, which the move shows here. */
  readonly dock: React.ReactNode;
  readonly choosing: boolean;
  readonly decision: MovementDecision;
  /** The move is paid for and can be locked in. */
  readonly direct: boolean;
  /** Why the unit can only pass now, in a word or two. */
  readonly passOnly: string | undefined;
  readonly passControl?: TacticalTurnRailProps['passControl'];
}

/**
 * A phone folds movement choices into Orders. The melee pass always fits
 * beside the swords, even before the attack list opens.
 */
function endingOrders({
  view,
  decision,
  direct,
  choosing,
  passOnly,
  passControl,
  open,
  wide,
  shooting,
}: Pick<
  IOrderCornerProps,
  'view' | 'decision' | 'direct' | 'choosing' | 'passOnly' | 'passControl'
> & {
  readonly open: boolean;
  readonly wide: boolean;
  readonly shooting: boolean;
}) {
  const stay = decision ? passControl?.stay : undefined;
  const staying = decision?.nextStep === 'plot-or-stay';
  const seen = wide || open || view.controls.view3d.active;
  const holds = !choosing && staying && seen && stay !== 'pass';
  const firing = view.session.currentState.phase === GamePhase.WeaponAttack;
  const melee = view.session.currentState.phase === GamePhase.PhysicalAttack;
  // The firing wheel owns Hold Fire. Pass stands in for it when the unit
  // cannot shoot at all.
  const passes =
    !!passControl &&
    !choosing &&
    !shooting &&
    (decision
      ? seen && stay !== 'hold' && (staying || (wide && stay === 'pass'))
      : wide ||
        open ||
        (melee && !passControl.endsPhase) ||
        (commandsActiveUnit(view) &&
          (!!passOnly || (firing && !!view.serverBattle?.missingProfile))));
  const both = stay === 'both' && staying;
  return {
    commit: direct ? 'lock' : holds ? 'hold' : null,
    passes,
    melee,
    holdNote: both ? 'Lands' : undefined,
    passNote:
      passOnly ??
      (both ? 'Stays Up' : stay === 'pass' ? 'Cannot Move' : undefined),
  } as const;
}

/** Every order button of the battle, in one grid at the bottom right. */
export function OrderCorner({
  view,
  panels,
  dock,
  choosing,
  decision,
  direct,
  passOnly,
  passControl,
  review,
  risk,
}: IOrderCornerProps & {
  readonly review: React.ReactNode;
  readonly risk: React.ReactNode;
}): React.ReactElement {
  const surface = useBattleSurface();
  const takeBack = useTakeBackOrder(view);
  const { panel } = panels.surface;
  const { show, setCommit, setFacing } = panels;
  const { serverBattle, phaseAdvanceControl: advance } = view;
  const state = view.session.currentState;
  const local = commandsActiveUnit(view);
  const watching = view.shellMode === 'spectator' || serverBattle?.watching;
  const wide = !!surface?.desktop;
  const shooting = !!surface?.shooting;
  const move = passOnly ? null : decision;
  const orders = !!move && local && !choosing;
  const { commit, passes, melee, holdNote, passNote } = endingOrders({
    view,
    decision,
    direct,
    choosing,
    passOnly,
    passControl,
    open: panel === 'orders',
    wide,
    shooting,
  });
  // A wide board has Hold where Lock In comes, so that nothing moves.
  const settles = commit === 'lock' || (commit === 'hold' && wide);
  const padInPlace = !!move && !choosing && surface?.padInPlace;
  const advances =
    !watching &&
    state.status !== GameStatus.Completed &&
    !choosing &&
    !shooting &&
    !!advance &&
    !local;
  const opens =
    !watching &&
    state.status !== GameStatus.Completed &&
    !choosing &&
    !shooting &&
    !advances &&
    (view.shellMode === 'gm' || state.phase !== GamePhase.WeaponAttack);
  return (
    <div
      className={styles.corner}
      data-testid="order-corner"
      data-wide={wide || undefined}
      data-steady={(wide && orders) || undefined}
      data-settled={orders || settles || undefined}
      data-moving={!!move || undefined}
      data-pad={padInPlace || undefined}
      // The draft stays while another panel has a phone's attention.
      data-away={
        (surface?.phone &&
          !!move &&
          !!panel &&
          panel !== 'orders' &&
          panel !== 'checks') ||
        undefined
      }
    >
      {review}
      {state.status === GameStatus.Completed && surface?.fullscreen && (
        <SandboxFinishedActions fullscreenExit={surface.fullscreen.exit} />
      )}
      {decision && <MoveOrders view={view} dock={dock} panels={panels} />}
      {risk}
      <div
        ref={setFacing}
        hidden={!move || choosing}
        className={styles.facing}
        data-pad={padInPlace || undefined}
        data-map-fit-inset
      />
      {orders && takeBack && (
        <button
          type="button"
          data-testid="undo-step"
          className={styles.takeBack}
          aria-label="Undo last step"
          title="Undo last step"
          onClick={takeBack}
        >
          <AppIcon name="undo" size="toolbar" />
        </button>
      )}
      {passes && passControl && (
        <div
          data-map-fit-inset={!decision || wide || undefined}
          data-testid="compact-pass"
          className={styles.passTurn}
        >
          {passNote && <small className={styles.orderNote}>{passNote}</small>}
          <PassActivation control={passControl} melee={melee} />
        </div>
      )}
      {watching && serverBattle?.detailsAction && (
        <button
          type="button"
          data-testid="compact-details-action"
          data-map-fit-inset
          className={styles.opener}
          title="Game Master Tools"
          {...battlePanelTrigger(panel, show)('details')}
        >
          <span className="sr-only">{serverBattle.detailsAction}</span>
          <AppIcon name="edit" size="toolbar" />
        </button>
      )}
      {(surface?.gmTools ||
        (!decision && state.phase === GamePhase.PhysicalAttack)) &&
        panel === 'orders' && (
          <div className={styles.approval} ref={setCommit} data-map-fit-inset />
        )}
      {opens && (
        <OrdersOpener
          view={view}
          decision={move}
          panel={panel}
          show={show}
          stays={
            passControl && !passes && commit !== 'hold'
              ? passControl.stay === 'pass'
                ? 'Pass'
                : 'Hold'
              : undefined
          }
        />
      )}
      {advances && !advance.waiting && (
        <div data-map-fit-inset className={styles.advance}>
          <PhaseAdvanceControl
            key={`${state.turn}-${turnStage(state)}`}
            control={panel ? { ...advance, hotkey: undefined } : advance}
          />
        </div>
      )}
      {decision && !surface?.gmTools && (
        <div
          hidden={!commit}
          data-orbit-view={
            (view.controls.view3d.active && panel === 'map') || undefined
          }
          data-map-fit-inset={settles || undefined}
          data-testid={commit === 'hold' ? 'compact-hold' : undefined}
          className={`${styles.commitSlot} ${commit === 'hold' ? styles.holdSlot : ''}`}
        >
          {commit === 'hold' && holdNote && (
            <small className={styles.orderNote}>{holdNote}</small>
          )}
          <div ref={setCommit} />
        </div>
      )}
    </div>
  );
}
