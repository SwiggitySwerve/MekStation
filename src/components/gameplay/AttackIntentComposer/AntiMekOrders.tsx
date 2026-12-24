/**
 * The leg attack, the swarm and letting go: infantry gives them in the weapon
 * phase instead of its volley, one button for each target in its hex. The name
 * of a lone target is left to the button's title and spoken label.
 */
import React from 'react';

import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { legalPhysicalOptions } from '@/lib/battle-session/planning/physicalAttackOptions';

import { attackTypeLabel, needsNoRoll } from '../PhysicalAttackPanel.helpers';

export interface IAntiMekOrdersProps {
  readonly optionsByTargetId:
    | Readonly<Record<string, readonly IPhysicalAttackOption[]>>
    | undefined;
  readonly targetName: (unitId: string) => string;
  readonly disabled: boolean;
  readonly onOrder: (
    targetId: string,
    attackType: IPhysicalAttackOption['attackType'],
  ) => void;
  /** Absent on the floating controls, which style their own buttons. */
  readonly buttonClassName?: string;
}

export function AntiMekOrders({
  optionsByTargetId = {},
  targetName,
  disabled,
  onOrder,
  buttonClassName,
}: IAntiMekOrdersProps): React.ReactElement {
  const targets = Object.entries(optionsByTargetId)
    .map(([targetId, all]) => ({
      targetId,
      options: legalPhysicalOptions(all),
    }))
    .filter(({ options }) => options.length > 0);
  return (
    <>
      {targets.flatMap(({ targetId, options }) =>
        options.map(({ attackType, toHit }) => {
          const label = attackTypeLabel(attackType, undefined);
          const full = `${label}: ${targetName(targetId)}`;
          const roll = needsNoRoll(attackType) ? '' : `TN ${toHit.finalToHit}`;
          return (
            <button
              key={`${attackType}-${targetId}`}
              type="button"
              data-testid={`anti-mek-${attackType}`}
              data-target-id={targetId}
              className={buttonClassName}
              disabled={disabled}
              title={full}
              aria-label={`${full} ${roll}`.trim()}
              onClick={() => onOrder(targetId, attackType)}
            >
              <span>{targets.length > 1 ? full : label}</span>{' '}
              {roll && <strong>{roll}</strong>}
            </button>
          );
        }),
      )}
    </>
  );
}
