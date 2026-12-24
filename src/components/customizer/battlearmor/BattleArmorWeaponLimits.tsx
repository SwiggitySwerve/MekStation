/** How many weapons each place of the suit carries, and how many it may. */
import React, { useMemo } from 'react';

import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { battleArmorWeaponLimits } from '@/utils/construction/battlearmor/sourceCritical';

import { customizerStyles as cs } from '../styles';

function LimitCell({
  used,
  max,
  known,
}: {
  used: number;
  max: number;
  /** False until the catalog can tell what the mounts are. */
  known: boolean;
}): React.ReactElement {
  const over = known && used > max;
  return (
    <td
      className={`py-1.5 pl-3 text-right tabular-nums ${over ? 'text-danger font-semibold' : 'text-text-theme-primary'}`}
    >
      {over && 'Over: '}
      {known ? used : '–'} / {max}
    </td>
  );
}

export function BattleArmorWeaponLimits(): React.ReactElement {
  const state = useBattleArmorStore((s) => s);
  const { isReady } = useEquipmentRegistry();
  const rows = useMemo(
    // The names of the mounts are looked up in the catalog, so a load counts anew.
    () => ({ isReady, limits: battleArmorWeaponLimits(state) }),
    [state, isReady],
  );
  const known = rows.isReady || state.equipment.length === 0;
  const onSquad = state.equipment.some(
    (item) => item.location === BattleArmorLocation.SQUAD,
  );
  const hasTurret = rows.limits.some(
    (row) => row.location === BattleArmorLocation.TURRET,
  );
  return (
    <div className="mt-4" data-testid="ba-weapon-limits">
      <table className="w-full max-w-xl text-sm">
        <caption className={`${cs.text.label} pb-1 text-left`}>
          Weapon Limits per Trooper
        </caption>
        <thead>
          <tr className={cs.text.secondary}>
            <th scope="col" className="py-1 text-left font-medium">
              Location
            </th>
            <th scope="col" className="py-1 pl-3 text-right font-medium">
              {"Anti-'Mech"}
            </th>
            <th scope="col" className="py-1 pl-3 text-right font-medium">
              Anti-Personnel
            </th>
          </tr>
        </thead>
        <tbody className="divide-border-theme-subtle divide-y">
          {rows.limits.map((row) => (
            <tr key={row.location}>
              <th
                scope="row"
                className="text-text-theme-secondary py-1.5 text-left font-normal"
              >
                {row.location}
              </th>
              <LimitCell {...row.antiMek} known={known} />
              <LimitCell {...row.antiPersonnel} known={known} />
            </tr>
          ))}
        </tbody>
      </table>
      {hasTurret && (
        <p className={`${cs.text.secondary} mt-2`}>
          Body includes the turret; both share one limit.
        </p>
      )}
      {onSquad && (
        <p
          className={`${cs.text.secondary} mt-2`}
          data-testid="ba-weapon-limits-squad-note"
        >
          Equipment set to Squad is not counted. Choose a location for each
          weapon above.
        </p>
      )}
    </div>
  );
}
