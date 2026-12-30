import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GamePhase } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { BattlePanel } from './BattleSurface';

import { LockInSummary } from '../MovementIntentComposer/LockInSummary';
import { MovementSpeed } from '../MovementIntentComposer/MovementSpeed';
import { RefusedMark } from '../MovementIntentComposer/RefusedMark';
import { OrderStep, type MovementDecision } from './BattleOrderLabels';
import { battleStyles as styles } from './battleStyles';
import { useBattleSurface } from './BattleSurface';
import { battlePanelTrigger, type IBattlePanels } from './useBattlePanels';

/**
 * Says the next step of the unit's orders, and opens them. Where the orders of
 * a move already stand on the board there is nothing to open, and it is only
 * read aloud.
 */
export function OrdersOpener({
  view,
  decision,
  panel,
  show,
  stays,
}: {
  readonly view: IGameplayLayoutViewProps;
  /** The state of the move, while the unit can be moved. */
  readonly decision: MovementDecision;
  readonly panel: BattlePanel | null;
  readonly show: IBattlePanels['show'];
  /** The other way to end the move, while it is folded away. */
  readonly stays?: 'Hold' | 'Pass';
}): React.ReactElement {
  const surface = useBattleSurface();
  const open = panel === 'orders';
  // The tools of a game master close with the cross in their own heading.
  const gm = view.shellMode === 'gm';
  const closes =
    !!(surface?.phone || surface?.melee) && open && !decision && !gm;
  const summaryId = surface?.directSummaryId;
  const spoken = (
    <span className="sr-only" aria-live="polite" aria-atomic="true">
      {summaryId && decision?.selected ? (
        <>
          Edit route and facing.
          <LockInSummary
            id={summaryId}
            budget={decision.selected}
            facing={view.composerDockContext?.finalFacing}
            placement="board"
          />
        </>
      ) : closes ? (
        'Close orders'
      ) : (
        <OrderStep view={view} decision={decision} />
      )}
    </span>
  );
  if (decision && surface?.desktop)
    return (
      <div
        className={styles.spokenStep}
        data-testid="movement-step"
        data-move-step={decision.nextStep}
      >
        {spoken}
      </div>
    );
  const start =
    view.serverBattle?.mode === 'hosted' &&
    decision?.nextStep === 'plot-or-stay';
  const melee =
    view.session.currentState.phase === GamePhase.PhysicalAttack && !gm;
  const primary = !open && (melee || (start && panel !== 'details'));
  const name = closes
    ? 'Close orders'
    : gm
      ? 'Game Master Tools'
      : melee
        ? 'Melee Orders'
        : 'Orders';
  return (
    <button
      type="button"
      data-testid="compact-orders"
      data-map-fit-inset
      className={`${styles.opener} ${primary ? styles.primaryOrder : ''}`}
      data-move-step={decision?.nextStep}
      {...battlePanelTrigger(panel, show)('orders')}
      title={
        decision
          ? (decision.refusal ??
            (open ? 'Hide movement speeds' : 'Show movement speeds'))
          : name
      }
    >
      {spoken}
      {decision?.selected && !open ? (
        <MovementSpeed budget={decision.selected} />
      ) : (
        <AppIcon
          name={
            closes || (decision && open)
              ? 'close'
              : decision
                ? 'chevrons-right'
                : gm
                  ? 'edit'
                  : melee
                    ? 'swords'
                    : 'list'
          }
          size="toolbar"
        />
      )}
      {decision?.refusal && <RefusedMark />}
      {start && (
        <span className="sr-only">
          Move
          {stays && !open && <span> or {stays}</span>}
        </span>
      )}
    </button>
  );
}
