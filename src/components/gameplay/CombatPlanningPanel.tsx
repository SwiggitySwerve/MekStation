import React from 'react';

import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import {
  useGameplaySelector,
  useSelectedUnit,
} from '@/stores/useGameplayStore';
import { GamePhase } from '@/types/gameplay';

import type { PhysicalAttackIntent } from './PhysicalAttackPanel';

import { PhysicalAttackPlanningSection } from './CombatPlanningPanel.sections';

export interface CombatPlanningPanelProps {
  /**
   * Weapons mounted on the currently selected unit (provided by
   * parent). Sourced from the unit's catalog data.
   */
  weapons?: readonly IWeapon[];
  /**
   * Forwarded straight to the nested `PhysicalAttackPanel` during
   * `GamePhase.PhysicalAttack`. Emits the hovered row's intent arrow config so
   * the parent can mount a `PhysicalAttackIntentArrow` overlay on the hex map.
   * `null` clears the overlay. Unused outside the physical phase.
   */
  onPhysicalAttackIntentChange?: (intent: PhysicalAttackIntent | null) => void;
  /** Optional className */
  className?: string;
}

export function CombatPlanningPanel({
  weapons = [],
  onPhysicalAttackIntentChange,
  className = '',
}: CombatPlanningPanelProps): React.ReactElement | null {
  const phase = useGameplaySelector((s) => s.session?.currentState.phase);
  const attackPlan = useGameplaySelector((s) => s.attackPlan);
  const selected = useSelectedUnit();
  if (!selected || phase !== GamePhase.PhysicalAttack) return null;
  return (
    <PhysicalAttackPlanningSection
      attackPlan={attackPlan}
      className={className}
      onIntentChange={onPhysicalAttackIntentChange}
      selected={selected}
      weapons={weapons}
    />
  );
}
