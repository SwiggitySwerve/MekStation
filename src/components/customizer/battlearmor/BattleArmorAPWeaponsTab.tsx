/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React from 'react';

import { battleArmorInventory } from '@/services/printing/recordsheet/battleArmorInventory';
import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { smallUnitEquipmentName } from '@/utils/construction/smallUnitEquipmentName';

import { customizerStyles as cs } from '../styles';
import { BattleArmorMountChoice } from './BattleArmorMountChoice';

export interface BattleArmorAPWeaponsTabProps {
  readOnly?: boolean;
  className?: string;
}

export function BattleArmorAPWeaponsTab({
  readOnly = false,
  className = '',
}: BattleArmorAPWeaponsTabProps): React.ReactElement {
  const equipment = useBattleArmorStore((s) => s.equipment);
  const rows = battleArmorInventory(equipment.filter((item) => item.isAPMount));
  return (
    <div className={className} data-testid="ba-ap-weapons-tab">
      <div className={cs.panel.main}>
        <BattleArmorMountChoice kind="ap" readOnly={readOnly} />
        <h3 className={cs.text.sectionTitle}>Assignments</h3>
        {rows.length ? (
          <ul className="divide-border-theme-subtle divide-y">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-sm"
              >
                <span>{smallUnitEquipmentName(row.name, row.equipmentId)}</span>
                <span className="text-text-theme-secondary">
                  {row.location}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-theme-secondary text-sm">
            No items assigned. This setting applies to the squad. Individual
            assignments are read-only.
          </p>
        )}
      </div>
    </div>
  );
}

export default BattleArmorAPWeaponsTab;
