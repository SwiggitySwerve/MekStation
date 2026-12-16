/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React from 'react';

import { customizerStyles as cs } from '../styles';
import { BattleArmorMountChoice } from './BattleArmorMountChoice';

export interface BattleArmorModularWeaponsTabProps {
  readOnly?: boolean;
  className?: string;
}

export function BattleArmorModularWeaponsTab({
  readOnly = false,
  className = '',
}: BattleArmorModularWeaponsTabProps): React.ReactElement {
  return (
    <div className={className} data-testid="ba-modular-weapons-tab">
      <div className={cs.panel.main}>
        <BattleArmorMountChoice kind="modular" readOnly={readOnly} />
        <p className="text-text-theme-secondary mt-2 text-sm">
          This setting applies to the squad. Individual modular assignments are
          not supported.
        </p>
      </div>
    </div>
  );
}

export default BattleArmorModularWeaponsTab;
