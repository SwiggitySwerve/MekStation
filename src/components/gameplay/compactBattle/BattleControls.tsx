import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GameStatus } from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';
import { isSpare } from '@/utils/gameplay/spareUnits';

import type { BattlePanelHost } from './useBattlePanels';

import { ArrivalOrders } from '../ArrivalOrders';
import { AttackIntentComposer } from '../AttackIntentComposer';
import { isComputerBattle } from '../GameplayLayout.types';
import { VolleyReview } from '../turnSequence/TurnReadout';
import { UnitsBelow } from '../UnitsBelow';
import { battleStyles as styles } from './battleStyles';
import { useBattleSurface } from './BattleSurface';
import { BattleTopControls } from './BattleTopControls';
import { BattleUnitChip } from './BattleUnitChip';
import { BattleRow, BattleSection } from './BattleWindow';
import { BesideUnit } from './BesideUnit';
import { FocusedMovementEffects } from './FocusedMovementEffects';
import {
  commandsActiveUnit,
  OrderCorner,
  type IOrderCornerProps,
} from './OrderCorner';
import { battlePanelTrigger } from './useBattlePanels';
import { useOrderClearance } from './useOrderClearance';

/** What floats over the board: the turn bar, the unit and its orders. */
export function BattleControls({
  roster,
  passReason,
  setSystems,
  stepsFolded,
  ...corner
}: IOrderCornerProps & {
  readonly roster?: React.ReactNode;
  readonly passReason?: string;
  readonly setSystems: BattlePanelHost;
  /** The strip of automatic steps stands folded beside the map key. */
  readonly stepsFolded: boolean;
}): React.ReactElement {
  const { view, panels, choosing, decision, passOnly } = corner;
  const { show } = panels;
  const { panel } = panels.surface;
  const { session, phaseQueueProjection: queue } = view;
  const state = session.currentState;
  const active = queue.activeUnitId;
  const surface = useBattleSurface();
  const orderClearance = useOrderClearance();
  const shooting = surface?.shooting;
  const shots = surface?.volley?.shots.length ?? 0;
  const closingShots = panel === 'log';
  const shotCount = plural(shots, 'shot');
  const reviewLabel = closingShots ? 'Close Shots' : `Review ${shotCount}`;
  const local = commandsActiveUnit(view);
  const trigger = battlePanelTrigger(panel, show);
  const moving = !!decision && !passOnly;
  const checks = moving ? decision.rollCount : 0;
  const warningLabel = `Review ${checks} piloting roll${checks === 1 ? '' : 's'}`;
  // It ends the row of effects. A phone folds that row away, and a warning must
  // stay in view, so there it joins the orders in the bottom row.
  const risk = !choosing && local && checks > 0 && (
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
  );
  const secondary = (
    <BesideUnit>
      <div
        className={styles.effectsRow}
        hidden={!!shooting || panel === 'log'}
        data-map-fit-inset
      >
        <FocusedMovementEffects
          view={view}
          unitId={surface?.focusedId ?? (local ? active : null)}
        />
        {!surface?.phone && risk}
      </div>
      <div
        ref={setSystems}
        className={styles.systems}
        data-testid="compact-system-orders"
        hidden={choosing || panel === 'log' || panel === 'team'}
        // The menu of a phone covers the map for a moment: the camera stays.
        data-map-fit-inset={!surface?.phone || undefined}
      />
    </BesideUnit>
  );
  const review = shots > 0 && (
    <button
      type="button"
      data-map-fit-inset
      className={styles.review}
      {...trigger('log')}
      aria-controls="compact-shot-results"
      aria-label={reviewLabel}
      aria-description={closingShots ? shotCount : undefined}
      title={reviewLabel}
    >
      <AppIcon name={closingShots ? 'close' : 'list'} size="inline" />
      {!closingShots && shots}
    </button>
  );
  return (
    <div
      ref={orderClearance}
      className={styles.controls}
      data-testid="compact-controls"
      data-steps-folded={stepsFolded || undefined}
    >
      <BattleTopControls
        view={view}
        panel={panel}
        show={show}
        scrollBody={panels.scrollBody}
        passControl={corner.passControl}
      >
        <RoundRoster
          view={view}
          panel={panel}
          dismiss={panels.dismiss}
          passReason={passReason}
          roster={roster}
        />
      </BattleTopControls>
      <div className={`${styles.row} ${styles.bottom}`}>
        <div className={styles.crew} data-testid="compact-unit-controls">
          {secondary}
          {surface?.phone && (
            <div
              ref={panels.setShortcut}
              className={styles.systems}
              hidden={choosing || !!panel}
              data-map-fit-inset
            />
          )}
          <BattleUnitChip view={view} panel={panel} show={show} />
        </div>
      </div>
      <OrderCorner {...corner} review={review} risk={surface?.phone && risk} />
      {surface?.finished && shots > 0 && (
        <div
          className={styles.reviewPlace}
          data-map-fit-inset
          aria-hidden="true"
        />
      )}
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
              isHiddenFromViewer={view.isHiddenFromViewer}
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
    </div>
  );
}

export function RoundRoster({
  view,
  panel,
  dismiss,
  roster,
  passReason,
}: {
  readonly view: IOrderCornerProps['view'];
  readonly panel: IOrderCornerProps['panels']['surface']['panel'];
  readonly dismiss: () => void;
  readonly roster: React.ReactNode;
  readonly passReason?: string;
}): React.ReactElement {
  const {
    controls,
    session: { currentState },
  } = view;
  const finished = currentState.status === GameStatus.Completed;
  return (
    <BattleSection hidden={panel !== 'roster'} className={styles.roster}>
      {!finished && panel === 'roster' && passReason && (
        <BattleRow>
          <AppIcon name="info" size="inline" />
          <span>{passReason}</span>
        </BattleRow>
      )}
      {/* The rows already show each outstanding unit. Leave the long
          per-unit explanation in the phase instructions and expose other blockers here. */}
      {view.phaseAdvanceControl?.disabledReason &&
        !(
          view.phaseQueueProjection?.blockers.length &&
          view.commandGate?.available !== false
        ) && (
          <BattleRow>
            <AppIcon name="warning" size="inline" />
            <span>{view.phaseAdvanceControl.disabledReason}</span>
          </BattleRow>
        )}
      {roster}

      {isComputerBattle(view) &&
        view.session.units.map((unit) => {
          const due = currentState.reinforcements?.[unit.id];
          return due && !isSpare(due) ? (
            <BattleRow key={unit.id}>
              <AppIcon name="clock" size="inline" />
              <span>{unit.name}</span>Arrives Round {due.turn}
            </BattleRow>
          ) : null;
        })}
      <UnitsBelow
        session={view.session}
        // A battle of the computer alone hides nothing from who watches it.
        side={isComputerBattle(view) ? undefined : view.playerSide}
      />
      {view.shellMode !== 'spectator' && controls.arrival && (
        <ArrivalOrders arrival={controls.arrival} onPick={dismiss} />
      )}
    </BattleSection>
  );
}
