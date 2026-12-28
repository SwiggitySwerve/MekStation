import React from 'react';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { IBattlePanels } from './useBattlePanels';

import { battleStyles as styles } from './battleStyles';
import move from './MoveTools.module.css';

/**
 * The postures and speeds of a move, or the piloting rolls it risks. They are
 * mounted for the whole move, so a draft survives while another panel is open,
 * and are the battle's open panel only while they show.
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
  const panel = surface.panel ?? (surface.standing ? 'orders' : null);
  const orders = panel === 'orders';
  const checks = panel === 'checks';
  const shown = orders || checks;
  return (
    <section
      hidden={!shown || (surface.phone && orders && panels.asking)}
      aria-label={checks ? 'Piloting rolls' : 'Movement'}
      className={
        checks
          ? `${styles.panel} ${move.checksPanel}`
          : `${styles.roundTools} ${move.strip}`
      }
      id={shown ? 'compact-battle-panel' : undefined}
      data-testid={shown ? 'compact-panel' : undefined}
      data-battle-panel={shown ? panel : undefined}
      data-map-label-inset={orders ? 'group' : undefined}
    >
      <div ref={shown ? panels.scrollBody : undefined} className={styles.body}>
        <div hidden={!orders} className={styles.orderBody}>
          {view.planningPanel}
          {dock}
        </div>
        <div ref={panels.setChecks} hidden={!checks} className={move.checks} />
        <div
          ref={panels.setPosture}
          hidden={!orders}
          className={move.postures}
        />
      </div>
    </section>
  );
}
