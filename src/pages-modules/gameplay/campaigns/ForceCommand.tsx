/** Who commands a force and, for a lance, which company it is part of. */
import { useMemo, useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IForce } from '@/types/campaign/Force';

import { Notice, Select } from '@/components/ui';
import {
  companyTitle,
  forceCommand,
  type ICommandRoster,
  isCompany,
} from '@/lib/campaign/campaignForces';
import { useVaultPilots } from '@/lib/campaign/hooks/useVaultPilots';
import {
  getRankName,
  namedRankIndexes,
} from '@/lib/campaign/ranks/rankService';
import { campaignRankSystem } from '@/lib/campaign/ranks/rankSystems';
import {
  moveLanceUnder,
  setForceCommander,
} from '@/stores/campaign/campaignForceActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { FormationLevel } from '@/types/campaign/enums';

/**
 * The roster this page reads commanders from. It loads the vault for their
 * skills unless the page has no use for them.
 */
export function useCommandRoster(needsSkills = true): ICommandRoster {
  const units = useCampaignRosterStore((state) => state.units);
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const vault = useVaultPilots(needsSkills);
  return useMemo(
    () => ({ units, pilots, vaultPilot: (id) => vault.get(id) ?? null }),
    [units, pilots, vault],
  );
}

interface IForceCommandView {
  readonly roster: ICommandRoster;
  readonly eligible: readonly ICampaignRosterEntry[];
  readonly companies: readonly IForce[];
  readonly nameOf: (entry: ICampaignRosterEntry) => string;
  /** By rank and name. */
  readonly commander?: string;
  readonly picks: boolean;
  readonly moves: boolean;
}

/** Who commands a force, and what of it the player here can change. */
export function useForceCommand(
  campaign: ICampaign,
  force: IForce,
): IForceCommandView {
  const roster = useCommandRoster();
  const guest = campaign.coopSession?.mode === 'guest';
  const { eligible, commander } = forceCommand(campaign.forces, force, roster);
  const companies =
    force.formationLevel === FormationLevel.LANCE &&
    force.parentForceId !== undefined
      ? Array.from(campaign.forces.values()).filter(isCompany)
      : [];
  const rankSystem = campaignRankSystem(campaign.options.rankSystemCode);
  const nameOf = (entry: ICampaignRosterEntry): string =>
    entry.rankIndex > 0 &&
    namedRankIndexes(entry.primaryRole, rankSystem).includes(entry.rankIndex)
      ? `${getRankName(entry, rankSystem)} ${entry.pilotName}`
      : entry.pilotName;
  return {
    roster,
    eligible,
    companies,
    nameOf,
    commander: commander && nameOf(commander),
    picks: !guest && eligible.length > 1,
    moves: !guest && companies.length > 0,
  };
}

export function ForceCommand({
  campaign,
  force,
  view,
}: {
  readonly campaign: ICampaign;
  readonly force: IForce;
  /** `useForceCommand` of this force. */
  readonly view: IForceCommandView;
}): React.ReactElement | null {
  const { roster, eligible, companies, nameOf, picks, moves } = view;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!picks && !moves) return null;

  const run = async (change: Promise<string | null>): Promise<void> => {
    setBusy(true);
    setError(await change);
    setBusy(false);
  };
  // A choice that no longer stands shows as automatic.
  const chosen = eligible.some((entry) => entry.pilotId === force.commanderId)
    ? force.commanderId
    : undefined;
  const root = campaign.forces.get(campaign.rootForceId);
  const automatic = forceCommand(
    campaign.forces,
    { ...force, commanderId: undefined },
    roster,
  ).commander;

  return (
    <>
      {picks && automatic && (
        <div className="w-60 max-w-full">
          <Select
            variant="compact"
            label="Commander"
            value={chosen ?? ''}
            disabled={busy}
            data-testid={`force-commander-${force.id}`}
            options={[
              { value: '', label: `Automatic: ${nameOf(automatic)}` },
              ...eligible.map((entry) => ({
                value: entry.pilotId,
                label: nameOf(entry),
              })),
            ]}
            onChange={({ target: { value } }) =>
              void run(setForceCommander(force.id, value || undefined))
            }
          />
        </div>
      )}
      {moves && root && (
        <div className="w-60 max-w-full">
          <Select
            variant="compact"
            label={`Part of ${companyTitle(campaign.campaignType)}`}
            value={force.parentForceId}
            disabled={busy}
            data-testid={`force-parent-${force.id}`}
            options={[
              { value: root.id, label: 'None' },
              ...companies.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            onChange={({ target: { value } }) =>
              void run(moveLanceUnder(force.id, value))
            }
          />
        </div>
      )}
      <Notice className="w-full">{error}</Notice>
    </>
  );
}
