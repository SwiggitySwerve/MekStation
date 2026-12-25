/** Who commands a force and, for a lance, which company it is part of. */
import { useEffect, useMemo, useState } from 'react';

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
import {
  getRankName,
  namedRankIndexes,
} from '@/lib/campaign/ranks/rankService';
import { campaignRankSystem } from '@/lib/campaign/ranks/rankSystems';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import {
  moveLanceUnder,
  setForceCommander,
} from '@/stores/campaign/campaignForceActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { FormationLevel } from '@/types/campaign/enums';

/**
 * The roster this page reads commanders from. It loads the vault for their
 * skills unless the page has no use for them.
 */
export function useCommandRoster(needsSkills = true): ICommandRoster {
  const units = useCampaignRosterStore((state) => state.units);
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const vaultPilots = usePilotStore((state) => state.pilots);
  useEffect(() => {
    const vault = usePilotStore.getState();
    // Every force on the page asks; only the first request goes out.
    if (
      needsSkills &&
      pilots.length > 0 &&
      !vault.vaultLoaded &&
      !vault.isLoading
    )
      void vault.loadPilots();
  }, [needsSkills, pilots.length]);
  return useMemo(() => {
    const vault = buildPilotLookup(vaultPilots);
    return { units, pilots, vaultPilot: (id) => vault.get(id) ?? null };
  }, [units, pilots, vaultPilots]);
}

export function ForceCommand({
  campaign,
  force,
  indent,
}: {
  readonly campaign: ICampaign;
  readonly force: IForce;
  readonly indent: number;
}): React.ReactElement | null {
  const roster = useCommandRoster();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const guest = campaign.coopSession?.mode === 'guest';
  const { eligible, commander } = forceCommand(campaign.forces, force, roster);
  const companies =
    force.formationLevel === FormationLevel.LANCE &&
    force.parentForceId !== undefined
      ? Array.from(campaign.forces.values()).filter(isCompany)
      : [];
  const picks = !guest && eligible.length > 1;
  const moves = !guest && companies.length > 0;
  if (!commander && !moves) return null;

  const rankSystem = campaignRankSystem(campaign.options.rankSystemCode);
  const nameOf = (entry: ICampaignRosterEntry): string =>
    entry.rankIndex > 0 &&
    namedRankIndexes(entry.primaryRole, rankSystem).includes(entry.rankIndex)
      ? `${getRankName(entry, rankSystem)} ${entry.pilotName}`
      : entry.pilotName;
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
    <div
      className="flex flex-wrap items-end gap-3 px-3 pb-3"
      style={{ paddingLeft: `${indent + 40}px` }}
    >
      {commander && !picks && (
        <p className="text-text-theme-secondary w-full text-sm">
          Commander: {nameOf(commander)}
        </p>
      )}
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
    </div>
  );
}
