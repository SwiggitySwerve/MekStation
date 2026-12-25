/** The squad's armor in the overview panel. The Squad tab is where to edit it. */

import React from 'react';

import { useBattleArmorStore } from '@/stores/useBattleArmorStore';

export function BattleArmorDiagram(): React.ReactElement {
  const squadSize = useBattleArmorStore((s) => s.squadSize);
  const armorPerTrooper = useBattleArmorStore((s) => s.armorPerTrooper);
  const chassisType = useBattleArmorStore((s) => s.chassisType);

  return (
    <div
      className="bg-surface-base border-border-theme-subtle flex flex-col gap-2 rounded-lg border p-4 text-xs"
      data-testid="battlearmor-armor"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h4 className="text-text-theme-primary text-sm font-semibold">
          Squad Armor
        </h4>
        <span className="text-text-theme-secondary">
          {chassisType} • {squadSize} troopers
        </span>
      </div>
      <dl className="text-text-theme-secondary flex flex-col gap-1">
        <div className="flex justify-between">
          <dt>Armor per Trooper</dt>
          <dd className="font-mono text-cyan-400">{armorPerTrooper}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Total</dt>
          <dd className="font-mono text-cyan-400">
            {armorPerTrooper * squadSize}
          </dd>
        </div>
      </dl>
    </div>
  );
}
