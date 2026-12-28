import React, { useMemo } from 'react';

import type { IAttackPlan } from '@/lib/battle-session/planning/plannedOrders';
import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { AppIcon } from '@/components/ui/AppIcon';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { ammoFromWeapons } from '@/utils/gameplay/ammoTracking/weapons';

import { BattleSection } from './compactBattle/BattleWindow';
import {
  PhysicalAttackPanel,
  type PhysicalAttackIntent,
} from './PhysicalAttackPanel';
import { WeaponSelector } from './WeaponSelector';

interface PhysicalAttackPlanningSectionProps {
  readonly attackPlan: IAttackPlan;
  readonly className: string;
  readonly onIntentChange?: (intent: PhysicalAttackIntent | null) => void;
  readonly selected: ISelectedUnitProjection;
  readonly weapons: readonly IWeapon[];
}

export function PhysicalAttackPlanningSection({
  attackPlan,
  className,
  onIntentChange,
  selected,
  weapons,
}: PhysicalAttackPlanningSectionProps): React.ReactElement {
  const ammoMap = useAmmoMap(weapons, selected);

  return (
    <BattleSection
      className={className}
      aria-label="Physical attack planning"
      data-testid="combat-planning-panel-physical"
    >
      {/* Usable physical actions (targets, Declare, Skip) come first; the
          locked weapon list stays available below for reference. */}
      <PhysicalAttackPanel onIntentChange={onIntentChange} />
      {weapons.length > 0 && (
        <details>
          <summary className="border-edge-box flex min-h-11 cursor-pointer list-none items-center border-t px-2 text-sm">
            <span className="flex items-center gap-2" title="Weapons (Locked)">
              <AppIcon name="lock" size="inline" />
              <AppIcon name="weapon" size="inline" />
              <span>Weapons (Locked)</span>
            </span>
          </summary>
          <div aria-disabled="true" inert data-testid="weapon-list-locked">
            <WeaponSelector
              weapons={weapons}
              selectedWeaponIds={attackPlan.selectedWeapons}
              ammo={ammoMap}
              onToggle={() => undefined}
            />
          </div>
        </details>
      )}
    </BattleSection>
  );
}

function useAmmoMap(
  weapons: readonly IWeapon[],
  selected: ISelectedUnitProjection,
): Record<string, number> {
  const { ammo } = selected.state;
  const ammoState = usableAmmo(selected.state);
  return useMemo(
    () =>
      ammoState === undefined ? ammo : ammoFromWeapons(weapons, ammoState),
    [weapons, ammo, ammoState],
  );
}
