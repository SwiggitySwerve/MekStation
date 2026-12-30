import React from 'react';

import {
  useGameplaySelector,
  useSelectedUnit,
} from '@/stores/useGameplayStore';
import { GamePhase } from '@/types/gameplay';

import { BattleSection } from './compactBattle/BattleWindow';
import {
  PhysicalAttackPanel,
  type PhysicalAttackIntent,
} from './PhysicalAttackPanel';

export interface CombatPlanningPanelProps {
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
  onPhysicalAttackIntentChange,
  className = '',
}: CombatPlanningPanelProps): React.ReactElement | null {
  const phase = useGameplaySelector((s) => s.session?.currentState.phase);
  const selected = useSelectedUnit();
  if (!selected || phase !== GamePhase.PhysicalAttack) return null;
  return (
    <BattleSection
      className={className}
      aria-label="Physical attack planning"
      data-testid="combat-planning-panel-physical"
    >
      <PhysicalAttackPanel onIntentChange={onPhysicalAttackIntentChange} />
    </BattleSection>
  );
}
