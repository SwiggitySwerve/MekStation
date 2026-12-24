/**
 * The leg attack, the swarm and letting go: infantry gives them in the weapon
 * phase instead of its volley, one button for each target in its hex.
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
  return (
    <>
      {Object.entries(optionsByTargetId).flatMap(([targetId, options]) =>
        legalPhysicalOptions(options).map(({ attackType, toHit }) => (
          <button
            key={`${attackType}-${targetId}`}
            type="button"
            data-testid={`anti-mek-${attackType}`}
            data-target-id={targetId}
            className={buttonClassName}
            disabled={disabled}
            title={`${attackTypeLabel(attackType, undefined)}: ${targetName(targetId)}`}
            onClick={() => onOrder(targetId, attackType)}
          >
            <span>
              {attackTypeLabel(attackType, undefined)}: {targetName(targetId)}
            </span>{' '}
            {!needsNoRoll(attackType) && <strong>TN {toHit.finalToHit}</strong>}
          </button>
        )),
      )}
    </>
  );
}
