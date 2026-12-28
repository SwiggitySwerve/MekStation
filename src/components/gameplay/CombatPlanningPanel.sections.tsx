import React, { useMemo } from 'react';

import type { IAttackPlan } from '@/lib/battle-session/planning/plannedOrders';
import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { AppIcon } from '@/components/ui/AppIcon';
import { Disclosure } from '@/components/ui/Disclosure';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { ammoFromWeapons } from '@/utils/gameplay/ammoTracking/weapons';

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
    <section
      className={`bg-surface-base border-border-theme-subtle flex flex-col gap-3 border-t p-3 ${className}`}
      aria-label="Physical attack planning"
      data-testid="combat-planning-panel-physical"
    >
      {/* Usable physical actions (targets, Declare, Skip) come first; the
          locked weapon list stays available below for reference. */}
      <PhysicalAttackPanel onIntentChange={onIntentChange} />
      {weapons.length > 0 && (
        <Disclosure
          title={
            <span className="flex items-center gap-2" title="Weapons (Locked)">
              <AppIcon name="lock" size="inline" />
              <AppIcon name="weapon" size="inline" />
              <span className="sr-only">Weapons (Locked)</span>
            </span>
          }
          className="border-border-theme-subtle border-t"
        >
          <div aria-disabled="true" inert data-testid="weapon-list-locked">
            <WeaponSelector
              weapons={weapons}
              selectedWeaponIds={attackPlan.selectedWeapons}
              ammo={ammoMap}
              onToggle={() => undefined}
            />
          </div>
        </Disclosure>
      )}
    </section>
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
