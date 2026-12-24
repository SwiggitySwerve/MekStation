/** What a force does on contracts, how often it meets the enemy, and whose. */
import { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';

import { Notice, Select } from '@/components/ui';
import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { BASE_BATTLE_CHANCE } from '@/lib/campaign/scenario/battleChance';
import {
  assignForceContract,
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
    <div
      className="flex flex-wrap items-start gap-3 px-3 pb-3"
      style={{ paddingLeft: `${indent + 40}px` }}
    >
      <div className="w-60 max-w-full">
        <Select
          variant="compact"
          label="Contract Role"
          description={`${BASE_BATTLE_CHANCE[role]}% chance of a battle each week`}
          value={role}
          disabled={guest}
          data-testid={`force-role-${force.id}`}
          options={FORCE_ROLES}
          onChange={(event) => {
            const picked = FORCE_ROLES.find(
              ({ value }) => value === event.target.value,
            );
            if (picked) show(assignForceRole(force.id, picked.value));
          }}
        />
      </div>
      {contracts.length > 1 && (
        <div className="w-60 max-w-full">
          <Select
            variant="compact"
            label="Assigned To"
            description={
              sentTo
                ? 'Meets only the enemy of this contract'
                : 'Can meet the enemy of every contract'
            }
            value={sentTo}
            disabled={guest}
            data-testid={`force-contract-${force.id}`}
            placeholder="All Contracts"
            options={contracts.map(({ id, name }) => ({
              value: id,
              label: name,
            }))}
            onChange={(event) =>
              show(
                assignForceContract(force.id, event.target.value || undefined),
              )
            }
          />
        </div>
      )}
      <Notice className="w-full">{error}</Notice>
    </div>
  );
}
