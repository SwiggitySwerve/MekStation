/**
 * What a force is for: a combat force, whose contract role sets how often it
 * meets the enemy and whose, or a security force that guards prisoners.
 */
import { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';
import type { IContract } from '@/types/campaign/Mission';
import type { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

import { Notice, Select } from '@/components/ui';
import { selectSignedContracts } from '@/lib/campaign/campaignCommandSelectors';
import { BASE_BATTLE_CHANCE } from '@/lib/campaign/scenario/battleChance';
import { assignForceType } from '@/stores/campaign/campaignForceActions';
import {
  assignForceContract,
  assignForceRole,
  DEFAULT_FORCE_ROLE,
} from '@/stores/campaign/contractBattleActions';
import { ForceRole } from '@/types/campaign/enums';

import { FORCE_ROLES } from './missionContractDisplay';

const FORCE_TYPES = [ForceRole.STANDARD, ForceRole.SECURITY] as const;

/** What a force without a contract of its own is assigned to. */
export const ALL_CONTRACTS = 'All Contracts';

interface IForceDuty {
  readonly fights: boolean;
  readonly typed: boolean;
  readonly role: CombatRole;
  /** The contracts to choose from; none when there is no choice. */
  readonly contracts: readonly IContract[];
  /** The one contract the force is assigned to, else it serves all. */
  readonly sentTo?: IContract;
}

/** What can be set for a force, and the contract role it has. */
export function forceDuty(campaign: ICampaign, force: IForce): IForceDuty {
  // Only a combat force with units can be met by the enemy.
  const combat =
    force.forceType === ForceRole.STANDARD && force.unitIds.length > 0;
  const team = campaign.combatTeams?.find(
    ({ forceId }) => forceId === force.id,
  );
  const fights = campaign.options.useAtBScenarios === true && combat;
  const signed = fights ? selectSignedContracts(campaign) : [];
  const contracts = signed.length > 1 ? signed : [];
  return {
    fights,
    // A security force stays listed, so that it can be turned back.
    typed:
      force.forceType === ForceRole.SECURITY ||
      (combat && campaign.options.usePrisonerEvents !== false),
    role: team?.role ?? DEFAULT_FORCE_ROLE,
    contracts,
    sentTo: contracts.find(({ id }) => id === team?.contractId),
  };
}

export function ForceRolePicker({
  campaign,
  force,
}: {
  readonly campaign: ICampaign;
  readonly force: IForce;
}): React.ReactElement | null {
  const [error, setError] = useState<string | null>(null);
  const security = force.forceType === ForceRole.SECURITY;
  const { fights, typed, role, contracts, sentTo } = forceDuty(campaign, force);
  if (!fights && !typed) return null;
  const guest = campaign.coopSession?.mode === 'guest';
  const show = ({ applied, reason }: ICommandActionResult): void =>
    setError(applied ? null : (reason ?? null));

  return (
    <>
      {typed && (
        <div className="w-60 max-w-full">
          <Select
            variant="compact"
            label="Force Type"
            description={
              security
                ? 'Guards prisoners and is not met by the enemy'
                : 'A security force guards prisoners instead of fighting'
            }
            value={force.forceType}
            disabled={guest}
            data-testid={`force-type-${force.id}`}
            options={FORCE_TYPES.map((value) => ({ value, label: value }))}
            onChange={(event) => {
              const picked = FORCE_TYPES.find(
                (value) => value === event.target.value,
              );
              if (picked) void assignForceType(force.id, picked).then(setError);
            }}
          />
        </div>
      )}
      {fights && (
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
      )}
      {contracts.length > 0 && (
        <div className="w-60 max-w-full">
          <Select
            variant="compact"
            label="Assigned To"
            description={
              sentTo
                ? 'Meets only the enemy of this contract'
                : 'Can meet the enemy of every contract'
            }
            value={sentTo?.id ?? ''}
            disabled={guest}
            data-testid={`force-contract-${force.id}`}
            placeholder={ALL_CONTRACTS}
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
    </>
  );
}
