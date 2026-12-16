/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React from 'react';

import { BattleArmorManipulatorSection } from './BattleArmorManipulatorSection';

export interface BattleArmorManipulatorsTabProps {
  readOnly?: boolean;
  className?: string;
}

export function BattleArmorManipulatorsTab({
  readOnly = false,
  className = '',
}: BattleArmorManipulatorsTabProps): React.ReactElement {
  return (
    <div className={className} data-testid="ba-manipulators-tab">
      <BattleArmorManipulatorSection readOnly={readOnly} />
    </div>
  );
}

export default BattleArmorManipulatorsTab;
