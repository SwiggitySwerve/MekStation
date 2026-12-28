import React from 'react';

import { BattleAction } from '@/components/gameplay/compactBattle/BattleWindow';
import {
  SHAKE_OFF_SWARM_LABEL,
  type IShakeOffSwarmOffer,
} from '@/utils/gameplay/battlearmor/swarmShakeOff';

/**
 * The driver's order for a swarmed vehicle, with what it costs and needs.
 * Renders nothing when the order cannot be given.
 */
export function ShakeOffSwarmOrder({
  offer,
  disabled,
  onOrder,
}: {
  readonly offer: IShakeOffSwarmOffer | null;
  readonly disabled?: boolean;
  readonly onOrder: () => void;
}): React.ReactElement | null {
  if (!offer) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <BattleAction
        icon="shake-off"
        label={SHAKE_OFF_SWARM_LABEL}
        type="button"
        disabled={disabled}
        onClick={onOrder}
        data-testid="shake-off-swarm-button"
      />
      <p className="text-text-theme-secondary text-xs">
        {`Needs a driving roll of ${offer.targetNumber}+. Moves at flank speed to the chosen hex, or stays put`}
        {offer.driveMp === undefined
          ? '.'
          : `, with ${offer.driveMp} MP to drive.`}
      </p>
    </div>
  );
}
