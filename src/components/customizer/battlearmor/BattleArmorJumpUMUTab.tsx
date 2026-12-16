/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React from 'react';

import { BattleArmorMovementSection } from './BattleArmorStructureTab.parts';

export interface BattleArmorJumpUMUTabProps {
  readOnly?: boolean;
  className?: string;
}

export function BattleArmorJumpUMUTab({
  readOnly = false,
  className = '',
}: BattleArmorJumpUMUTabProps): React.ReactElement {
  return (
    <div className={className} data-testid="ba-jump-umu-tab">
      <BattleArmorMovementSection readOnly={readOnly} />
    </div>
  );
}

export default BattleArmorJumpUMUTab;
