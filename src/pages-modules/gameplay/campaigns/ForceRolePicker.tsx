/** What a force does on contracts, which sets how often it meets the enemy. */
import { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';

import { BASE_BATTLE_CHANCE } from '@/lib/campaign/scenario/battleChance';
import {
  assignForceRole,
  DEFAULT_FORCE_ROLE,
} from '@/stores/campaign/contractBattleActions';
import { ForceRole } from '@/types/campaign/enums';

import { FORCE_ROLES } from './missionContractDisplay';

export function ForceRolePicker({
  campaign,
  force,
  indent,
}: {
  readonly campaign: ICampaign;
  readonly force: IForce;
  readonly indent: number;
}): React.ReactElement | null {
  const [error, setError] = useState<string | null>(null);
  // Only a combat force with units can be met by the enemy.
  if (
    !campaign.options.useAtBScenarios ||
    force.forceType !== ForceRole.STANDARD ||
    force.unitIds.length === 0
  )
    return null;
  const role =
    campaign.combatTeams?.find(({ forceId }) => forceId === force.id)?.role ??
    DEFAULT_FORCE_ROLE;

  return (
    <div className="px-3 pb-3" style={{ paddingLeft: `${indent + 40}px` }}>
      <label className="text-text-theme-secondary flex flex-wrap items-center gap-2 text-sm">
        Contract Role
        <select
          className="border-border-theme bg-surface-deep text-text-theme-primary rounded border py-2 pr-9 pl-3 text-sm"
          value={role}
          disabled={campaign.coopSession?.mode === 'guest'}
          data-testid={`force-role-${force.id}`}
          onChange={(event) => {
            const picked = FORCE_ROLES.find(
              ({ value }) => value === event.target.value,
            );
            if (!picked) return;
            const result = assignForceRole(force.id, picked.value);
            setError(result.applied ? null : (result.reason ?? null));
          }}
        >
          {FORCE_ROLES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span>{BASE_BATTLE_CHANCE[role]}% chance of a battle each week</span>
      </label>
      {error && (
        <p role="alert" className="mt-1 text-sm text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}
