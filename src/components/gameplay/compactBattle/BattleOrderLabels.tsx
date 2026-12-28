import React from 'react';

import { GamePhase } from '@/types/gameplay';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { movementDecision } from '../MovementIntentComposer/movementDecision';

import { MOVEMENT_TYPE_LABEL } from '../movementTypeLabels';
import { shortUnitLabels } from '../TacticalTurnRail/TacticalTurnRail.labels';
import { battleStyles as styles } from './battleStyles';

export type MovementDecision = ReturnType<typeof movementDecision> | null;

export function OrderStep({
  view,
  decision,
}: {
  readonly view: IGameplayLayoutViewProps;
  readonly decision: MovementDecision;
}): React.ReactElement {
  const { session } = view;
  const phase = session.currentState.phase;
  if (view.shellMode === 'gm') return <>Game Master Tools</>;
  if (phase === GamePhase.PhysicalAttack) return <>Melee Orders</>;
  if (!decision) return <>Orders</>;
  const { nextStep, selected, affordableBudgets } = decision;
  if (nextStep === 'plot-or-stay')
    return (
      <>
        Plot or stay <small>Tap a hex to move</small>
      </>
    );
  if (nextStep === 'recompose')
    return (
      <>
        Edit route <small>No valid mode</small>
      </>
    );
  if (nextStep === 'choose-mode') {
    const risk = affordableBudgets.some((b) => b.checks?.length);
    return <>Choose mode{risk && <small> Review rolls</small>}</>;
  }
  const checks = selected?.checks?.length;
  return (
    <>
      {selected && MOVEMENT_TYPE_LABEL[selected.mode]} · {selected?.ledgerMp} MP
      {checks ? (
        <small>
          {' '}
          {checks} piloting {checks === 1 ? 'roll' : 'rolls'}
        </small>
      ) : null}
    </>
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
export function HostedTurn({
  view,
}: {
  readonly view: IGameplayLayoutViewProps;
}): React.ReactElement {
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
