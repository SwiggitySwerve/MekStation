import React from 'react';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { IBattlePanels } from './useBattlePanels';

import { battleStyles as styles } from './battleStyles';
import move from './MoveTools.module.css';

/**
 * The postures and speeds stay mounted for the whole move. A wide board
 * keeps them visible beside other windows, including the piloting rolls.
 * Only the current window owns the trigger target and scroll ref.
 */
export function MoveOrders({
  view,
  dock,
  panels,
}: {
  readonly view: IGameplayLayoutViewProps;
  readonly dock: React.ReactNode;
  readonly panels: IBattlePanels;
}): React.ReactElement {
  const { surface } = panels;
  const { panel, standing } = surface;
  const orders = panel === 'orders' || (standing && !panel);
  const checks = panel === 'checks';
  const shown = standing || orders;
  const target = { id: 'compact-battle-panel', 'data-testid': 'compact-panel' };
  return (
    <>
      <section
        hidden={!shown || (surface.phone && panels.asking)}
        aria-label="Movement"
        className={`${styles.roundTools} ${move.strip}`}
        {...(orders && target)}
        data-battle-panel={orders ? 'orders' : undefined}
        data-map-label-inset={shown ? 'group' : undefined}
      >
        <div
          ref={orders ? panels.scrollBody : undefined}
          className={styles.body}
        >
          <div className={styles.orderBody}>
            {view.planningPanel}
            {dock}
          </div>
          <div ref={panels.setPosture} className={move.postures} />
        </div>
      </section>
      <section
        hidden={!checks}
        aria-label="Piloting rolls"
        className={`${styles.panel} ${move.checksPanel}`}
        {...(checks && target)}
        data-battle-panel={checks ? 'checks' : undefined}
      >
        <div
          ref={checks ? panels.scrollBody : undefined}
          className={styles.body}
        >
          <div ref={panels.setChecks} className={move.checks} />
        </div>
      </section>
    </>
  );
}
