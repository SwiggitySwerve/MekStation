/**
 * The last copy of a campaign on a friend's computer, to read while that
 * computer is off. Nothing here can be changed or played on.
 */
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import type { IAwayCampaign } from '@/lib/multiplayer/awayCampaign';
import type { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import { pilotStatusDisplayLabel } from '@/components/campaign/campaignStatusLabels';
import { factionName } from '@/components/campaign/factionName';
import {
  Card,
  DataTable,
  LoadingState,
  PageError,
  PageLayout,
  type DataColumn,
} from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { formatCBills } from '@/types/campaign/Money';

type Unit = IAwayCampaign['units'][number];
type Person = IAwayCampaign['people'][number];
type Mission = IAwayCampaign['missions'][number];

const UNITS: readonly DataColumn<Unit>[] = [
  { key: 'name', header: 'Unit', cell: (unit) => unit.name },
  { key: 'pilot', header: 'Pilot', cell: (unit) => unit.pilot ?? 'None' },
  { key: 'condition', header: 'Condition', cell: (unit) => unit.condition },
];
const PEOPLE: readonly DataColumn<Person>[] = [
  { key: 'name', header: 'Name', cell: (person) => person.name },
  {
    key: 'status',
    header: 'Status',
    cell: ({ status }) =>
      pilotStatusDisplayLabel(status as CampaignPilotStatus),
  },
  { key: 'kills', header: 'Kills', numeric: true, cell: (one) => one.kills },
  {
    key: 'missions',
    header: 'Missions',
    numeric: true,
    cell: (one) => one.missions,
  },
  { key: 'xp', header: 'XP', numeric: true, cell: (one) => one.xp },
];
const MISSIONS: readonly DataColumn<Mission>[] = [
  { key: 'name', header: 'Mission', cell: (mission) => mission.name },
  { key: 'status', header: 'Status', cell: (mission) => mission.status },
];

function Facts({
  campaign,
}: {
  readonly campaign: IAwayCampaign;
}): React.ReactElement {
  const facts = [
    ['Campaign Date', formatCampaignDate(new Date(campaign.currentDate))],
    ['Balance', formatCBills(campaign.balance)],
    ['Units', campaign.units.length],
    ['People', campaign.people.length],
  ] as const;
  return (
    <dl className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt className="text-text-theme-secondary text-sm">{label}</dt>
          <dd className="text-text-theme-primary text-lg">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function CampaignCopy({
  campaign,
}: {
  readonly campaign: IAwayCampaign;
}): React.ReactElement {
  const kept = new Date(campaign.keptAt).toLocaleString();
  return (
    <PageLayout
      title={campaign.name}
      subtitle={`${factionName(campaign.factionId)}. Copied from your friend’s computer on ${kept}. You can read it here; changes are made in the game itself.`}
      backLink="/multiplayer"
      backLabel="Back to Multiplayer"
    >
      <Facts campaign={campaign} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="text-text-theme-primary mb-3 font-semibold">Units</h2>
          <DataTable
            label="Units"
            columns={UNITS}
            rows={campaign.units}
            rowKey={({ id }) => id}
            empty="No units"
          />
        </Card>
        <Card>
          <h2 className="text-text-theme-primary mb-3 font-semibold">People</h2>
          <DataTable
            label="People"
            columns={PEOPLE}
            rows={campaign.people}
            rowKey={({ id }) => id}
            empty="Nobody"
          />
        </Card>
        <Card>
          <h2 className="text-text-theme-primary mb-3 font-semibold">
            Missions
          </h2>
          <DataTable
            label="Missions"
            columns={MISSIONS}
            rows={campaign.missions}
            rowKey={({ id }) => id}
            empty="No missions"
          />
        </Card>
      </div>
    </PageLayout>
  );
}

export default function JoinedCampaignPage(): React.ReactElement {
  const { query, isReady } = useRouter();
  const matchId = typeof query.matchId === 'string' ? query.matchId : '';
  const [campaign, setCampaign] = useState<IAwayCampaign | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady) return undefined;
    let current = true;
    void fetch(
      `/api/multiplayer/away-games?campaign=${encodeURIComponent(matchId)}`,
      { cache: 'no-store' },
    )
      .then(async (res) => {
        const data = (await res.json()) as {
          campaign?: IAwayCampaign;
          error?: string;
        };
        if (!current) return;
        if (data.campaign) setCampaign(data.campaign);
        else setError(data.error ?? 'The copy could not be read.');
      })
      .catch(() => {
        if (current) setError('The server did not answer.');
      });
    return () => {
      current = false;
    };
  }, [isReady, matchId]);

  if (error)
    return (
      <PageError
        title="Campaign Copy Not Found"
        message={error}
        backLink="/multiplayer"
        backLabel="Back to Multiplayer"
      />
    );
  if (!campaign) return <LoadingState message="Reading the campaign..." />;
  return <CampaignCopy campaign={campaign} />;
}
