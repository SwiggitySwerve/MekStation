import React from 'react';

import { BattleOutlet, useBattleSurface } from './BattleSurface';

/**
 * Unit orders and movement effects stand beside the unit on a wide board.
 * On phones they fold into the equipment menu. A change of place
 * draws them anew, which closes a question that was open.
 */
export function BesideUnit({
  children,
}: {
  readonly children: React.ReactNode;
}): React.ReactElement {
  return useBattleSurface()?.phone ? (
    <BattleOutlet into="equipment">{children}</BattleOutlet>
  ) : (
    <>{children}</>
  );
}
