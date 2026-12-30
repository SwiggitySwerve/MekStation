import React from 'react';

import scrollStyles from '../compactBattle/BattleScroll.module.css';
import { BattleScrollRim } from '../compactBattle/BattleScrollRim';

/** Only the editable rows scroll, in both loading and steering. */
export function FlightOptions({
  children,
}: React.PropsWithChildren): React.ReactElement {
  return (
    <div data-flight-list="">
      <BattleScrollRim className={scrollStyles.rim} />
      <div data-flight-options="">
        <div>{children}</div>
      </div>
    </div>
  );
}
