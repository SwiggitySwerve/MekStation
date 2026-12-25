/**
 * WeaponSelector
 *
 * Per `add-combat-phase-ui-flows`: list of the attacker's weapons in
 * the Attack-phase action panel. Each row exposes a checkbox so the
 * player can multi-select which weapons to fire this round, plus
 * status badges for "Destroyed", "No ammo", and "Out of range".
 *
 * Selection is propagated up via `onToggle` so the parent (the action
 * panel wrapper) can call `useGameplayStore.togglePlannedWeapon`.
 *
 * Heat impact: the footer sums the heat cost of the currently
 * selected weapons so the player can sanity-check before opening the
 * forecast modal.
 */
import React, { useMemo, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { RangeBracket } from '@/types/gameplay';
import {
  getWeaponRangeBracket,
  weaponRangeProfile,
} from '@/utils/gameplay/range';

import type { WeaponSelectorProps } from './WeaponSelector.types';

import { unaimedMount } from './unaimedMount';
import { bracketLabel } from './WeaponSelector.range';
import { WeaponRow } from './WeaponSelector.row';

export function WeaponSelector({
  weapons,
  rangeToTarget,
  selectedWeaponIds,
  ammo,
  onToggle,
}: WeaponSelectorProps): React.ReactElement {
  const totalHeat = useMemo(() => {
    return weapons
      .filter((w) => selectedWeaponIds.includes(w.id))
      .reduce((sum, w) => sum + w.heat, 0);
  }, [weapons, selectedWeaponIds]);

  // Per `add-attack-phase-ui` task 3.1: the Weapons list is collapsible
  // so the action panel stays compact when the player has already
  // finalized their selection. Default is open — critical target info
  // must not hide itself on first render.
  const [expanded, setExpanded] = useState(true);

  if (weapons.length === 0) {
    return (
      <div
        className="text-text-theme-muted text-sm"
        data-testid="weapon-selector-empty"
      >
        No weapons available.
      </div>
    );
  }

  const selectedCount = selectedWeaponIds.length;

  return (
    <div
      className="flex flex-col gap-2"
      data-testid="weapon-selector"
      data-expanded={expanded}
    >
      <header
        className="flex items-center justify-between gap-2"
        data-testid="weapon-selector-header"
      >
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls="weapon-selector-list"
          onClick={() => setExpanded((v) => !v)}
          data-testid="weapon-selector-toggle"
          className="text-text-theme-secondary inline-flex items-center gap-1.5 rounded text-xs font-semibold uppercase hover:text-blue-600 focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 focus:outline-none"
        >
          <span
            aria-hidden="true"
            className={`inline-block transition-transform ${expanded ? 'rotate-90' : ''}`}
          >
            <AppIcon name="chevron-right" size="inline" aria-hidden="true" />
          </span>
          <span>Weapons</span>
          <span
            className="text-text-theme-muted ml-1 font-normal normal-case"
            data-testid="weapon-selector-count"
          >
            ({selectedCount}/
            {weapons.filter((w) => !unaimedMount(w.id, w.name)).length}{' '}
            selected)
          </span>
        </button>
      </header>
      {expanded && (
        <ul
          id="weapon-selector-list"
          className="flex flex-col gap-2"
          data-testid="weapon-list"
        >
          {weapons.map((weapon) => {
            // Default to -1 (energy / unlimited) when the unit has no
            // ammo entry — matches how `IAIUnitState.ammo` is shaped.
            const ammoRemaining = ammo[weapon.id] ?? -1;
            const bracket =
              rangeToTarget === undefined
                ? undefined
                : getWeaponRangeBracket(
                    rangeToTarget,
                    weaponRangeProfile(weapon),
                  );
            return (
              <WeaponRow
                key={weapon.id}
                weapon={weapon}
                rangeToTarget={rangeToTarget}
                selected={selectedWeaponIds.includes(weapon.id)}
                ammoRemaining={ammoRemaining}
                onToggle={() => onToggle(weapon.id)}
                outOfRange={bracket === RangeBracket.OutOfRange}
                activeRangeBracket={
                  bracket === undefined ? null : bracketLabel(bracket)
                }
              />
            );
          })}
        </ul>
      )}
      <div
        className="text-text-theme-secondary border-border-theme-subtle border-t pt-2 text-xs"
        data-testid="weapon-selector-total-heat"
      >
        Total heat if fired: <span className="font-semibold">+{totalHeat}</span>
      </div>
    </div>
  );
}
