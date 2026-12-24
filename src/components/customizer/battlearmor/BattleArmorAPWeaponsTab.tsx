import React from 'react';

import { TechBaseBadge } from '@/components/ui/Badge';
import { battleArmorInventory } from '@/services/printing/recordsheet/battleArmorInventory';
import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { smallUnitEquipmentName } from '@/utils/construction/smallUnitEquipmentName';

import { mountedTechTwin } from '../equipment/mountedTechTwin';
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
  const unitType = useBattleArmorStore((s) => s.unitType);
  const rows = battleArmorInventory(equipment.filter((item) => item.isAPMount));
  return (
    <div className={className} data-testid="ba-ap-weapons-tab">
      <div className={cs.panel.main}>
        <BattleArmorMountChoice kind="ap" readOnly={readOnly} />
        <h3 className={`${cs.text.sectionTitle} mt-4`}>Assignments</h3>
        {rows.length ? (
          <ul className="divide-border-theme-subtle divide-y">
            {rows.map((row) => {
              const name = smallUnitEquipmentName(row.name, row.equipmentId);
              const twin =
                row.equipmentId &&
                mountedTechTwin(unitType, row.equipmentId, name);
              return (
                <li
                  key={row.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-sm"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    {name}
                    {twin && (
                      <TechBaseBadge
                        techBase={twin.techBase}
                        sharedTechBase={twin.sharedTechBase}
                      />
                    )}
                  </span>
                  <span className="text-text-theme-secondary">
                    {row.location}
                  </span>
                </li>
              );
            })}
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
