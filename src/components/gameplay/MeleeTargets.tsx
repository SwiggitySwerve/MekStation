import React from 'react';

import type { IHexCoordinate, IINarcPodState } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';

import { BattleAction } from './compactBattle/BattleWindow';
export interface MeleeTarget {
  id: string;
  carrierUnitId: string;
  name: string;
  position: IHexCoordinate;
  selectedINarcPod?: IINarcPodState;
}

interface TargetListProps {
  readonly eligibleCount: number;
  meleeTargets: readonly MeleeTarget[];
  selectedTargetId?: string;
  onSelectTarget: (target: MeleeTarget) => void;
}

export function PhysicalAttackTargetList({
  eligibleCount,
  meleeTargets,
  selectedTargetId,
  onSelectTarget,
}: TargetListProps): React.ReactElement {
  const [choosing, setChoosing] = React.useState(false);
  const selected = meleeTargets.find(({ id }) => id === selectedTargetId);
  const visible = selected && !choosing ? [selected] : meleeTargets;
  if (meleeTargets.length === 0) {
    return (
      <p className="px-2 py-1 text-sm" data-testid="physical-attack-empty">
        No valid melee targets in reach
      </p>
    );
  }

  return (
    <ul
      className="flex flex-col"
      data-testid="physical-attack-target-list"
      role="radiogroup"
      aria-label="Melee target"
    >
      {visible.map((target) => {
        const isSelected = selectedTargetId === target.id;
        return (
          <li key={target.id} className="flex items-center">
            <button
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => {
                setChoosing(false);
                onSelectTarget(target);
              }}
              className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-1 px-2 text-left font-semibold"
              data-testid={`physical-attack-target-${target.id}`}
            >
              <AppIcon name={isSelected ? 'check' : 'aim'} size="inline" />
              <span className="min-w-0 flex-1 wrap-anywhere">
                {target.name}
              </span>
              {isSelected && eligibleCount > 0 && (
                <span aria-hidden="true" className="shrink-0 text-xs">
                  {eligibleCount} {eligibleCount === 1 ? 'attack' : 'attacks'}
                </span>
              )}
            </button>
            {isSelected && meleeTargets.length > 1 && (
              <BattleAction
                icon={choosing ? 'chevron-up' : 'chevron-down'}
                label="Change melee target"
                aria-expanded={choosing}
                onClick={() => setChoosing(!choosing)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
