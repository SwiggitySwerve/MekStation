/** What a force does on contracts, how often it meets the enemy, and whose. */
import { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';

import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { BASE_BATTLE_CHANCE } from '@/lib/campaign/scenario/battleChance';
import {
  assignForceContract,
  assignForceRole,
  DEFAULT_FORCE_ROLE,
} from '@/stores/campaign/contractBattleActions';
import { ForceRole } from '@/types/campaign/enums';

import { FORCE_ROLES } from './missionContractDisplay';

const SELECT_CLASS =
  'border-border-theme bg-surface-deep text-text-theme-primary rounded border py-2 pr-9 pl-3 text-sm';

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
  const team = campaign.combatTeams?.find(
    ({ forceId }) => forceId === force.id,
  );
  const role = team?.role ?? DEFAULT_FORCE_ROLE;
  const contracts = selectActiveContracts(campaign);
  const sentTo = contracts.find(({ id }) => id === team?.contractId)?.id ?? '';
  const guest = campaign.coopSession?.mode === 'guest';
  const show = ({ applied, reason }: ICommandActionResult): void =>
    setError(applied ? null : (reason ?? null));

  return (
    <div className="px-3 pb-3" style={{ paddingLeft: `${indent + 40}px` }}>
      <label className="text-text-theme-secondary flex flex-wrap items-center gap-2 text-sm">
        Contract Role
        <select
          className={SELECT_CLASS}
          value={role}
          disabled={guest}
          data-testid={`force-role-${force.id}`}
          onChange={(event) => {
            const picked = FORCE_ROLES.find(
              ({ value }) => value === event.target.value,
            );
            if (picked) show(assignForceRole(force.id, picked.value));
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
      {contracts.length > 1 && (
        <label className="text-text-theme-secondary mt-2 flex flex-wrap items-center gap-2 text-sm">
          Assigned To
          <select
            className={`${SELECT_CLASS} max-w-full`}
            value={sentTo}
            disabled={guest}
            data-testid={`force-contract-${force.id}`}
            onChange={(event) =>
              show(
                assignForceContract(force.id, event.target.value || undefined),
              )
            }
          >
            <option value="">All Contracts</option>
            {contracts.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <span>
            {sentTo
              ? 'Meets only the enemy of this contract'
              : 'Can meet the enemy of every contract'}
          </span>
        </label>
      )}
      {error && (
        <p role="alert" className="mt-1 text-sm text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}
